#!/usr/bin/env node
/**
 * Pruebas del instalador de Codex (spec codex · S6): config/codex/instalar-codex.mjs.
 *  a) config.toml del usuario se conserva byte a byte y se añade el bloque gestionado;
 *  b) idempotente: dos ejecuciones dejan los mismos bytes;
 *  c) una tabla del usuario fuera del bloque no se duplica y se avisa;
 *  d) en win32 npx/uvx pasan a cmd + /c;
 *  e) hooks.json: se conserva lo ajeno y lo propio no se duplica;
 *  f) AGENTS.md del usuario se conserva;
 *  g) desinstalar devuelve el contenido original exacto y quita los 5 agentes propios;
 *  h) TOML con tabla duplicada: error y ningún fichero cambia.
 * Todo en carpetas temporales de os.tmpdir(): nunca toca el ~/.codex real. Sin dependencias (Node >= 22).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const script = path.join(raiz, 'config', 'codex', 'instalar-codex.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-codex-'))
let n = 0
let fallos = 0
const prueba = (nombre, fn) => { try { fn(); console.log(`PASA  ${nombre}`) } catch (e) { fallos++; console.log(`FALLA ${nombre}\n      ${String(e.message).split('\n')[0]}`) } }

const AGENTES = ['disenador', 'maquetador', 'escritor', 'revisor-visual', 'explorador-cx']
const BEGIN_T = '# >>> sistema-cerebro-agentes >>>'
const END_T = '# <<< sistema-cerebro-agentes <<<'
const BEGIN_M = '<!-- BEGIN sistema-cerebro-agentes -->'
const END_M = '<!-- END sistema-cerebro-agentes -->'

// config.toml como el real del usuario.
const CONFIG_USUARIO = [
  'model = "gpt-6.3-astra"',
  'model_reasoning_effort = "low"',
  '',
  '[tui]',
  'theme = "dark"',
  '',
  '[tui.model_availability_nux]',
  '"gpt-6.3-astra" = 2',
  '',
  '[windows]',
  'sandbox = "elevated"',
  '',
  "[projects.'c:\\Users\\tirol\\Desktop\\Proyectos\\demo']",
  'trust_level = "trusted"',
  '',
].join('\n')

const HOOKS_USUARIO = {
  hooks: {
    PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'echo ajeno', timeout: 5 }] }],
    SessionStart: [{ hooks: [{ type: 'command', command: 'echo mi-inicio' }] }],
  },
}
const json = (o) => JSON.stringify(o, null, 2) + '\n'
const AGENTS_USUARIO = '# Mis reglas\n\n- Responde corto.\n'

const sha = (p) => (fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : 'NO EXISTE')
const leer = (p) => fs.readFileSync(p, 'utf8')
const escribir = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t) }
const cuenta = (t, s) => t.split(s).length - 1

/** Una casa de Codex nueva por escenario. */
const nueva = (nombre) => {
  const base = path.join(tmp, `${++n}-${nombre}`)
  const codexHome = path.join(base, 'codex')
  const hooksDir = path.join(base, 'sistema', 'hooks')
  fs.mkdirSync(codexHome, { recursive: true })
  return {
    codexHome, hooksDir, backupDir: path.join(base, 'backups'),
    cfg: path.join(codexHome, 'config.toml'), hooks: path.join(codexHome, 'hooks.json'), agentsMd: path.join(codexHome, 'AGENTS.md'), agentes: path.join(codexHome, 'agents'),
  }
}
const correr = (cmd, c, extra = []) => {
  const r = spawnSync(process.execPath, [script, cmd, '--codex-home', c.codexHome, '--hooks-dir', c.hooksDir, '--backup-dir', c.backupDir, ...extra], {
    encoding: 'utf8', env: { ...process.env, CODEX_HOME: c.codexHome, HOME: path.dirname(c.codexHome), USERPROFILE: path.dirname(c.codexHome) },
  })
  return { out: r.stdout || '', err: r.stderr || '', code: r.status }
}
const instalar = (c, extra) => correr('instalar', c, extra)
const desinstalar = (c, extra) => correr('desinstalar', c, extra)
const huellas = (c) => [c.cfg, c.hooks, c.agentsMd, ...AGENTES.map((a) => path.join(c.agentes, `${a}.toml`))].map(sha).join('|')

try {
  // (a) config.toml del usuario intacto + bloque
  const a = nueva('a')
  escribir(a.cfg, CONFIG_USUARIO)
  prueba('(a) instala y deja el config.toml del usuario byte a byte', () => {
    const r = instalar(a); assert.equal(r.code, 0, r.err)
    const t = leer(a.cfg)
    assert.ok(t.startsWith(CONFIG_USUARIO), 'lo del usuario queda como estaba, al principio')
    assert.equal(cuenta(t, BEGIN_T), 1); assert.equal(cuenta(t, END_T), 1)
    assert.ok(t.indexOf(BEGIN_T) >= CONFIG_USUARIO.length, 'el bloque va al final')
    for (const tabla of ['[agents]', '[mcp_servers.engram]', '[mcp_servers.context7]', '[mcp_servers.playwright]', '[mcp_servers.git]']) assert.equal(cuenta(t, tabla), 1, tabla)
    assert.doesNotMatch(t, /\{\{/)
    assert.ok(fs.existsSync(a.backupDir) === false || fs.readdirSync(a.backupDir).length >= 1)
    assert.ok(fs.readdirSync(a.backupDir).some((f) => /config\.toml$/.test(f)), 'copia de seguridad del config.toml previo')
  })
  prueba('(a) copia los 5 agentes y crea AGENTS.md y hooks.json', () => {
    for (const ag of AGENTES) assert.ok(fs.existsSync(path.join(a.agentes, `${ag}.toml`)), ag)
    assert.ok(fs.existsSync(a.agentsMd)); assert.ok(fs.existsSync(a.hooks))
  })

  // (b) idempotente
  prueba('(b) dos ejecuciones dejan los mismos bytes', () => {
    const antes = huellas(a)
    const r = instalar(a); assert.equal(r.code, 0, r.err)
    assert.equal(huellas(a), antes)
    assert.match(r.out, /sin cambios/i)
  })
  prueba('(b) sin fichero previo: lo crea y repetir no cambia nada', () => {
    const b = nueva('b'); assert.equal(instalar(b).code, 0)
    const antes = huellas(b); assert.notEqual(sha(b.cfg), 'NO EXISTE')
    assert.equal(instalar(b).code, 0); assert.equal(huellas(b), antes)
    assert.ok(leer(b.cfg).startsWith(BEGIN_T))
  })

  // (c) tabla del usuario fuera del bloque
  prueba('(c) [mcp_servers.git] del usuario: no se duplica y se avisa', () => {
    const c = nueva('c')
    const propio = CONFIG_USUARIO + '\n[mcp_servers.git]\ncommand = "mi-git"\nargs = ["--x"]\n'
    escribir(c.cfg, propio)
    const r = instalar(c); assert.equal(r.code, 0, r.err)
    const t = leer(c.cfg)
    assert.ok(t.startsWith(propio))
    assert.equal(cuenta(t, '[mcp_servers.git]'), 1, 'una sola tabla git')
    assert.equal(cuenta(t, '[mcp_servers.engram]'), 1)
    assert.match(r.out, /aviso.*mcp_servers\.git/i)
    assert.equal(instalar(c).code, 0); assert.equal(leer(c.cfg), t, 'idempotente también con el aviso')
  })
  prueba('(c) clave con puntos del usuario (mcp_servers.git.command) también cuenta como ya definida', () => {
    const c = nueva('c2')
    const propio = '[mcp_servers]\ngit.command = "mi-git"\n'
    escribir(c.cfg, propio)
    const r = instalar(c); assert.equal(r.code, 0, r.err)
    assert.equal(cuenta(leer(c.cfg), '[mcp_servers.git]'), 0)
    assert.match(r.out, /aviso.*mcp_servers\.git/i)
  })

  // (d) win32
  prueba('(d) win32: npx y uvx pasan a cmd + /c; engram se queda', () => {
    const d = nueva('d'); escribir(d.cfg, CONFIG_USUARIO)
    const r = instalar(d, ['--platform', 'win32']); assert.equal(r.code, 0, r.err)
    const t = leer(d.cfg)
    assert.match(t, /\[mcp_servers\.context7\]\ncommand = "cmd"\nargs = \["\/c", "npx", "-y", "--package=@upstash\/context7-mcp@2\.2\.5", "--", "context7-mcp"\]/)
    assert.match(t, /\[mcp_servers\.playwright\]\ncommand = "cmd"\nargs = \["\/c", "npx", "-y", "@playwright\/mcp@/)
    assert.match(t, /\[mcp_servers\.git\]\ncommand = "cmd"\nargs = \["\/c", "uvx", "mcp-server-git==/)
    assert.match(t, /\[mcp_servers\.engram\]\ncommand = "engram"/)
    assert.equal(instalar(d, ['--platform', 'win32']).code, 0); assert.equal(leer(d.cfg), t)
  })
  prueba('(d) linux: npx y uvx tal cual', () => {
    const d = nueva('d2'); assert.equal(instalar(d, ['--platform', 'linux']).code, 0)
    const t = leer(d.cfg)
    assert.match(t, /command = "npx"/); assert.match(t, /command = "uvx"/); assert.doesNotMatch(t, /command = "cmd"/)
  })

  // (e) hooks.json
  const e = nueva('e')
  escribir(e.hooks, json(HOOKS_USUARIO))
  prueba('(e) hooks.json: conserva el hook ajeno, añade los propios y sustituye {{HOOKS_DIR}}', () => {
    const r = instalar(e); assert.equal(r.code, 0, r.err)
    const t = leer(e.hooks); const o = JSON.parse(t)
    assert.equal(t, json(o), 'JSON con 2 espacios y salto final')
    assert.doesNotMatch(t, /\{\{HOOKS_DIR\}\}/)
    assert.deepEqual(o.hooks.PostToolUse, HOOKS_USUARIO.hooks.PostToolUse)
    const cmds = (ev) => o.hooks[ev].flatMap((g) => g.hooks.map((h) => h.command))
    assert.ok(cmds('SessionStart').includes('echo mi-inicio'), 'el inicio del usuario sigue')
    const dir = e.hooksDir.replace(/\\/g, '/')
    assert.ok(cmds('SessionStart').some((c) => c.includes(`${dir}/session-start.mjs`) && c.includes('--codex')))
    assert.equal(cmds('UserPromptSubmit').length, 2); assert.equal(cmds('Stop').length, 1); assert.equal(cmds('SessionEnd').length, 1)
  })
  prueba('(e) repetir no duplica los hooks propios y no cambia bytes', () => {
    const antes = leer(e.hooks)
    assert.equal(instalar(e).code, 0); assert.equal(leer(e.hooks), antes)
    const o = JSON.parse(antes)
    assert.equal(o.hooks.SessionStart.flatMap((g) => g.hooks).length, 2)
  })
  prueba('(e) un hooks.json que no es JSON es error y no se escribe nada', () => {
    const x = nueva('e2'); escribir(x.hooks, '{roto'); escribir(x.cfg, CONFIG_USUARIO)
    const antes = huellas(x); const r = instalar(x)
    assert.equal(r.code, 1); assert.match(r.err, /hooks\.json/); assert.equal(huellas(x), antes)
  })

  // (f) AGENTS.md
  prueba('(f) AGENTS.md del usuario se conserva y el bloque usa los mismos marcadores que CLAUDE.md', () => {
    const f = nueva('f'); escribir(f.agentsMd, AGENTS_USUARIO)
    const r = instalar(f); assert.equal(r.code, 0, r.err)
    const t = leer(f.agentsMd)
    assert.ok(t.startsWith(AGENTS_USUARIO))
    assert.equal(cuenta(t, BEGIN_M), 1); assert.equal(cuenta(t, END_M), 1)
    assert.ok(t.includes(leer(path.join(raiz, 'config', 'codex', 'AGENTS.md')).trim()), 'contenido del bloque')
    const antes = t; assert.equal(instalar(f).code, 0); assert.equal(leer(f.agentsMd), antes)
  })

  // (g) desinstalar
  prueba('(g) desinstalar devuelve config.toml, hooks.json y AGENTS.md al contenido original y quita los 5 agentes', () => {
    const g = nueva('g')
    escribir(g.cfg, CONFIG_USUARIO); escribir(g.hooks, json(HOOKS_USUARIO)); escribir(g.agentsMd, AGENTS_USUARIO)
    escribir(path.join(g.agentes, 'mio.toml'), 'name = "mio"\n')
    assert.equal(instalar(g).code, 0)
    const r = desinstalar(g); assert.equal(r.code, 0, r.err)
    assert.equal(leer(g.cfg), CONFIG_USUARIO); assert.equal(leer(g.hooks), json(HOOKS_USUARIO)); assert.equal(leer(g.agentsMd), AGENTS_USUARIO)
    for (const ag of AGENTES) assert.equal(fs.existsSync(path.join(g.agentes, `${ag}.toml`)), false, ag)
    assert.equal(leer(path.join(g.agentes, 'mio.toml')), 'name = "mio"\n', 'el agente del usuario sigue')
    assert.equal(desinstalar(g).code, 0, 'repetir no falla')
  })
  prueba('(g) desinstalar quita los ficheros que creó la instalación', () => {
    const g = nueva('g2'); assert.equal(instalar(g).code, 0); assert.equal(desinstalar(g).code, 0)
    for (const p of [g.cfg, g.hooks, g.agentsMd, g.agentes]) assert.equal(fs.existsSync(p), false, p)
  })

  // (h) TOML inválido
  prueba('(h) TOML con tabla duplicada: error y ningún fichero cambia', () => {
    const h = nueva('h')
    escribir(h.cfg, CONFIG_USUARIO + '\n[tui]\ntheme = "otra"\n')
    escribir(h.hooks, json(HOOKS_USUARIO)); escribir(h.agentsMd, AGENTS_USUARIO)
    const antes = huellas(h)
    const r = instalar(h)
    assert.equal(r.code, 1); assert.match(r.err, /duplicad/i); assert.match(r.err, /tui/)
    assert.equal(huellas(h), antes, 'mismos bytes')
    assert.equal(fs.existsSync(h.agentes), false, 'tampoco se copian los agentes')
  })
  prueba('(h) un valor con corchetes o comillas triples no engaña al parseo', () => {
    const h = nueva('h2')
    const t = 'nota = """\n[tui]\n[tui]\n"""\nlista = [\n  "a",\n  "[b]",\n]\n\n[tui]\nx = 1\n'
    escribir(h.cfg, t)
    const r = instalar(h); assert.equal(r.code, 0, r.err); assert.ok(leer(h.cfg).startsWith(t))
  })
  prueba('(i) config.toml con CRLF y sin salto final: bloque con CRLF, idempotente y desinstalar deja el original salvo el salto final', () => {
    const i = nueva('i')
    const crlf = CONFIG_USUARIO.replace(/\n/g, '\r\n')
    escribir(i.cfg, crlf)
    assert.equal(instalar(i).code, 0)
    const t = leer(i.cfg)
    assert.ok(t.startsWith(crlf)); assert.ok(!/[^\r]\n/.test(t.slice(crlf.length)), 'el bloque usa CRLF como el resto')
    assert.equal(instalar(i).code, 0); assert.equal(leer(i.cfg), t)
    assert.equal(desinstalar(i).code, 0); assert.equal(leer(i.cfg), crlf)
    const sin = nueva('i2'); escribir(sin.cfg, 'model = "x"')
    assert.equal(instalar(sin).code, 0); assert.ok(leer(sin.cfg).startsWith('model = "x"\n'))
  })
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log(`\nResultado: ${fallos === 0 ? 'PASA' : `FALLA (${fallos})`}`)
process.exit(fallos === 0 ? 0 : 1)
