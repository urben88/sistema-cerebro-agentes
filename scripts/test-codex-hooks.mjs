#!/usr/bin/env node
/**
 * Prueba de los hooks de Codex (spec codex · S4 y S1 aplicado a Codex):
 *   a) config/codex/hooks.json es válido y todos sus comandos apuntan a hooks de config/hooks/;
 *   b) aviso-contexto --codex: % desde el rollout de Codex (39 % no avisa, 41 % sí, una vez, sin bloquear);
 *   c) ventana de respaldo desde models_cache.json ($CODEX_HOME);
 *   d) session-start --codex devuelve contexto sin error y sin el reparto de Claude;
 *   e) session-end --codex no lanza el resumen de Claude; sin --codex sí (regresión).
 * Sin dependencias ni red: datos en carpetas temporales fuera del repo.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-codex-hooks-'))
const codexHome = path.join(tmp, 'codex')
fs.mkdirSync(codexHome, { recursive: true })

// (a) hooks.json
const cfg = JSON.parse(fs.readFileSync(path.join(raiz, 'config/codex/hooks.json'), 'utf8'))
const esperados = { SessionStart: ['session-start.mjs'], UserPromptSubmit: ['latido.mjs', 'aviso-contexto.mjs'], Stop: ['latido.mjs'], SessionEnd: ['session-end.mjs'] }
assert.deepEqual(Object.keys(cfg.hooks).sort(), Object.keys(esperados).sort(), 'eventos elegidos')
for (const [evento, scripts] of Object.entries(esperados)) {
  const cmds = cfg.hooks[evento].flatMap((g) => g.hooks)
  assert.deepEqual(cmds.map((h) => h.command.match(/([\w-]+\.mjs)/)[1]), scripts, `${evento}: scripts`)
  for (const h of cmds) {
    assert.equal(h.type, 'command')
    assert.match(h.command, /\{\{HOOKS_DIR\}\}.*--codex/, 'marcador de ruta y --codex')
    assert.ok(fs.existsSync(path.join(raiz, 'config/hooks', h.command.match(/([\w-]+\.mjs)/)[1])), `existe ${h.command}`)
  }
}
const fin = cfg.hooks.SessionEnd[0].hooks[0]
assert.ok(fin.timeout >= 1 && fin.timeout <= 3, 'SessionEnd: máximo 3 s en Codex')

const entorno = (extra = {}) => {
  const e = { ...process.env, HUB_DATA_DIR: tmp, CODEX_HOME: codexHome, HUB_URL: 'http://127.0.0.1:1', ENGRAM_DESACTIVADO: '1', ...extra }
  delete e.CONTEXTO_AVISO_PCT; delete e.CONTEXTO_VENTANA
  return { ...e, ...extra }
}
const correr = (script, args, payload, extra = {}) => {
  const r = spawnSync(process.execPath, [path.join(raiz, 'config/hooks', script), ...args], {
    input: JSON.stringify(payload), encoding: 'utf8', env: entorno(extra),
  })
  assert.equal(r.status, 0, `${script}: sale con 0 (${r.stderr})`)
  return r.stdout.trim()
}

// Rollout sintético de Codex con el formato real: input_tokens ya incluye los cacheados.
const rollout = path.join(tmp, 'rollout.jsonl')
const tokenCount = (input, ventana) => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 999999 }, last_token_usage: { input_tokens: input, cached_input_tokens: Math.floor(input / 2) }, ...(ventana ? { model_context_window: ventana } : {}) } } })
const prompt = (sesion, extra = {}) => ({ session_id: sesion, transcript_path: rollout, cwd: tmp, hook_event_name: 'UserPromptSubmit', model: 'gpt-6.3-astra', prompt: 'hola', ...extra })
const cabecera = JSON.stringify({ type: 'session_meta', payload: { cwd: tmp } })

// (b) 39 % no avisa; 41 % avisa una vez, sin bloquear
fs.writeFileSync(rollout, `${cabecera}\n${tokenCount(39000, 100000)}\n{"type":"response_item"}\n`)
assert.equal(correr('aviso-contexto.mjs', ['--codex'], prompt('b1')), '', '39 %: no avisa')
fs.writeFileSync(rollout, `${cabecera}\n${tokenCount(30000, 100000)}\n${tokenCount(41000, 100000)}\n`)
const aviso = JSON.parse(correr('aviso-contexto.mjs', ['--codex'], prompt('b2')))
assert.match(aviso.systemMessage, /41 %/)
assert.match(aviso.hookSpecificOutput.additionalContext, /ESTADO\.md/)
assert.equal(aviso.hookSpecificOutput.hookEventName, 'UserPromptSubmit')
assert.equal(aviso.decision, undefined, 'nunca decision: block')
assert.equal(correr('aviso-contexto.mjs', ['--codex'], prompt('b2')), '', 'segunda vez: no repite')
fs.writeFileSync(rollout, `${cabecera}\n${tokenCount(99000, 100000)}\n`)
assert.equal(correr('aviso-contexto.mjs', ['--codex'], prompt('b3'), { CONTEXTO_AVISO_PCT: '50' }).includes('99 %'), true, 'CONTEXTO_AVISO_PCT sigue valiendo')
// con --codex ignora la barra de Claude
fs.mkdirSync(path.join(tmp, 'temporal'), { recursive: true })
fs.writeFileSync(path.join(tmp, 'temporal', 'contexto-pct.json'), JSON.stringify({ b4: { pct: 90, ts: Date.now() } }))
fs.writeFileSync(rollout, `${cabecera}\n${tokenCount(10000, 100000)}\n`)
assert.equal(correr('aviso-contexto.mjs', ['--codex'], prompt('b4')), '', '--codex no lee la barra de Claude')

// (c) sin model_context_window: ventana de models_cache.json según el model del payload
fs.writeFileSync(path.join(codexHome, 'models_cache.json'), JSON.stringify({ models: [{ slug: 'gpt-6.3-astra', context_window: 100000 }, { slug: 'otro', context_window: 1000000 }] }))
fs.writeFileSync(rollout, `${cabecera}\n${tokenCount(45000)}\n`)
assert.match(JSON.parse(correr('aviso-contexto.mjs', ['--codex'], prompt('c1'))).systemMessage, /45 %/, 'ventana del cache')
assert.equal(correr('aviso-contexto.mjs', ['--codex'], prompt('c2', { model: 'otro' })), '', 'otro modelo, otra ventana')

// (d) session-start --codex: contexto sin error
const proy = path.join(tmp, 'proyecto')
fs.mkdirSync(path.join(tmp, 'memoria', 'proyectos', 'demo'), { recursive: true })
fs.writeFileSync(path.join(tmp, 'memoria', 'proyectos.json'), JSON.stringify({ demo: { nombre: 'Demo', ruta: proy } }))
fs.writeFileSync(path.join(tmp, 'memoria', 'proyectos', 'demo', 'ESTADO.md'), 'Tarea activa: probar Codex')
const inicio = { session_id: 's1', transcript_path: rollout, cwd: proy, hook_event_name: 'SessionStart', source: 'startup', model: 'gpt-6.3-astra' }
const sc = JSON.parse(correr('session-start.mjs', ['--codex'], inicio))
assert.equal(sc.hookSpecificOutput.hookEventName, 'SessionStart')
assert.match(sc.hookSpecificOutput.additionalContext, /Tarea activa: probar Codex/)
assert.match(sc.hookSpecificOutput.additionalContext, /Codex/)
assert.doesNotMatch(sc.hookSpecificOutput.additionalContext, /Opus 5\.5|--agent cerebro/, 'sin el reparto de Claude')
assert.match(JSON.parse(correr('session-start.mjs', [], inicio)).hookSpecificOutput.additionalContext, /Opus 5\.5/, 'sin --codex: igual que antes')

// latido con payload de Codex: sale con 0 y sin salida en Stop
assert.equal(correr('latido.mjs', ['--codex'], { ...prompt('l1'), hook_event_name: 'Stop', last_assistant_message: 'hecho', stop_hook_active: false }), '')

// (e) session-end: --codex no lanza el resumen de Claude (transcript de otro formato); sin --codex sí
const marca = path.join(tmp, 'resumen-lanzado')
const falso = path.join(tmp, 'falso-resumir.mjs')
fs.writeFileSync(falso, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marca)}, 'x')\n`)
const fuera = { session_id: 's1', transcript_path: rollout, cwd: proy, hook_event_name: 'SessionEnd', reason: 'other' }
correr('session-end.mjs', ['--codex'], fuera, { RESUMIR_SCRIPT: falso })
await new Promise((r) => setTimeout(r, 800))
assert.ok(!fs.existsSync(marca), '--codex: no lanza el resumen')
correr('session-end.mjs', [], fuera, { RESUMIR_SCRIPT: falso })
await new Promise((r) => setTimeout(r, 800))
assert.ok(fs.existsSync(marca), 'sin --codex: lanza el resumen como antes')

fs.rmSync(tmp, { recursive: true, force: true })
console.log('OK  hooks de Codex (a-e)')
