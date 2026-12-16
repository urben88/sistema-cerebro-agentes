#!/usr/bin/env node
/**
 * Instalador de Codex (spec codex · S6). Lo usan install.ps1 e install.sh (y los desinstaladores).
 *
 *   node instalar-codex.mjs instalar    [--codex-home <dir>] [--hooks-dir <dir>] [--backup-dir <dir>] [--platform <p>]
 *   node instalar-codex.mjs desinstalar [--codex-home <dir>] [--hooks-dir <dir>] [--backup-dir <dir>]
 *
 * Qué hace `instalar` (todo o nada: se calcula todo en memoria, se valida y solo entonces se escribe):
 *  - config.toml: bloque gestionado entre `# >>> sistema-cerebro-agentes >>>` y `# <<< ... <<<` AL FINAL del
 *    fichero. No toca nada fuera del bloque. Si una tabla del fragmento ya existe fuera del bloque, se omite
 *    del bloque y se avisa (TOML no admite tablas duplicadas). En Windows npx/uvx pasan a `cmd /c`.
 *  - hooks.json: fusiona; conserva los hooks del usuario; reconoce los propios por la ruta del hooks dir.
 *  - AGENTS.md: bloque con los mismos marcadores que CLAUDE.md (`<!-- BEGIN sistema-cerebro-agentes -->`).
 *  - agents/*.toml: copia los agentes propios.
 *  Antes de cambiar un fichero existente deja una copia en --backup-dir (misma regla de nombres que install.ps1).
 *
 * Salida (stdout, una línea por mensaje): `ok: …`, `igual: …`, `aviso: …`, `info: …`. Un error sale con código 1,
 * una línea `error: …` en stdout y el mismo texto en stderr; no se ha escrito nada. Sin dependencias (Node >= 22).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
export const BEGIN_TOML = '# >>> sistema-cerebro-agentes >>>'
export const END_TOML = '# <<< sistema-cerebro-agentes <<<'
export const BEGIN_MD = '<!-- BEGIN sistema-cerebro-agentes -->'
export const END_MD = '<!-- END sistema-cerebro-agentes -->'
const MARCA_HOOKS = '.sistema-cerebro-agentes/hooks/'

// ------------------------------------------------------------------ TOML mínimo

const esEspacio = (c) => c === ' ' || c === '\t'

/** Camino de una clave (`a."b.c".'d'`) como lista de segmentos. */
function caminoClave(s) {
  const segs = []
  let i = 0
  while (i < s.length) {
    while (esEspacio(s[i])) i++
    if (i >= s.length) break
    let seg
    if (s[i] === '"') {
      let j = i + 1; let out = ''
      while (j < s.length && s[j] !== '"') { if (s[j] === '\\' && j + 1 < s.length) { out += s[j + 1]; j += 2 } else out += s[j++] }
      if (s[j] !== '"') throw new Error(`clave sin cerrar: ${s.trim()}`)
      seg = out; i = j + 1
    } else if (s[i] === "'") {
      const j = s.indexOf("'", i + 1)
      if (j < 0) throw new Error(`clave sin cerrar: ${s.trim()}`)
      seg = s.slice(i + 1, j); i = j + 1
    } else {
      let j = i
      while (j < s.length && /[A-Za-z0-9_-]/.test(s[j])) j++
      if (j === i) throw new Error(`clave no válida: ${s.trim()}`)
      seg = s.slice(i, j); i = j
    }
    segs.push(seg)
    while (esEspacio(s[i])) i++
    if (i < s.length) { if (s[i] !== '.') throw new Error(`clave no válida: ${s.trim()}`); i++ }
  }
  if (!segs.length) throw new Error('clave vacía')
  return segs
}

const clave = (camino) => JSON.stringify(camino)
const nombreTabla = (camino) => camino.map((s) => (/^[A-Za-z0-9_-]+$/.test(s) ? s : JSON.stringify(s))).join('.')

/**
 * Recorre un TOML sin interpretar los valores: devuelve las cabeceras `[tabla]` / `[[tabla]]` (con su
 * posición) y las claves (camino completo). Entiende cadenas básicas, literales y multilínea, arrays y
 * comentarios, para que un `[x]` dentro de un valor no cuente como tabla.
 */
export function escanearToml(texto) {
  const t = texto.startsWith('﻿') ? texto.slice(1) : texto
  const cabeceras = []; const claves = []
  let tabla = []; let i = 0; let linea = 1
  const n = t.length
  const fin = (msg) => { throw new Error(`línea ${linea}: ${msg}`) }
  const saltarLinea = () => { while (i < n && t[i] !== '\n') i++ }

  while (i < n) {
    const c = t[i]
    if (c === '\n') { linea++; i++; continue }
    if (c === '\r' || esEspacio(c)) { i++; continue }
    if (c === '#') { saltarLinea(); continue }
    const inicioLinea = (() => { let k = i; while (k > 0 && t[k - 1] !== '\n') k-- ; return k })()
    if (c === '[') {
      const doble = t[i + 1] === '['
      let j = i + (doble ? 2 : 1); const ini = j
      let q = null
      while (j < n && t[j] !== '\n') {
        if (q) { if (q === '"' && t[j] === '\\') { j += 2; continue } if (t[j] === q) q = null } else if (t[j] === '"' || t[j] === "'") q = t[j]; else if (t[j] === ']') break
        j++
      }
      if (t[j] !== ']') fin('cabecera de tabla sin cerrar')
      const texto = t.slice(ini, j)
      j++
      if (doble) { if (t[j] !== ']') fin('cabecera [[…]] sin cerrar'); j++ }
      let resto = j
      while (resto < n && t[resto] !== '\n' && t[resto] !== '#') { if (!(esEspacio(t[resto]) || t[resto] === '\r')) fin('texto tras la cabecera de tabla'); resto++ }
      const camino = caminoClave(texto)
      cabeceras.push({ camino, array: doble, linea, offset: inicioLinea })
      tabla = camino; i = resto; continue
    }
    // clave = valor
    let k = i; let q = null
    while (k < n && t[k] !== '\n') {
      if (q) { if (q === '"' && t[k] === '\\') { k += 2; continue } if (t[k] === q) q = null } else if (t[k] === '"' || t[k] === "'") q = t[k]; else if (t[k] === '=') break
      k++
    }
    if (t[k] !== '=') fin(`se esperaba «clave = valor»: ${t.slice(i, k).trim()}`)
    let rel
    try { rel = caminoClave(t.slice(i, k)) } catch (e) { fin(e.message) }
    claves.push({ camino: [...tabla, ...rel], tabla, rel, linea })
    i = k + 1
    // valor: hasta fin de línea con corchetes cerrados
    let prof = 0
    while (i < n) {
      const v = t[i]
      if (v === '\n') { if (prof <= 0) break; linea++; i++; continue }
      if (v === '#') { saltarLinea(); continue }
      if (v === '"' || v === "'") {
        const triple = t.startsWith(v.repeat(3), i)
        if (triple) {
          let j = i + 3
          for (;;) {
            if (j >= n) fin('cadena multilínea sin cerrar')
            if (v === '"' && t[j] === '\\') { j += 2; continue }
            if (t.startsWith(v.repeat(3), j)) { j += 3; while (t[j] === v) j++; break }
            if (t[j] === '\n') linea++
            j++
          }
          i = j; continue
        }
        let j = i + 1
        while (j < n && t[j] !== v && t[j] !== '\n') { if (v === '"' && t[j] === '\\') j++; j++ }
        if (t[j] !== v) fin('cadena sin cerrar')
        i = j + 1; continue
      }
      if (v === '[' || v === '{') prof++
      else if (v === ']' || v === '}') prof--
      i++
    }
    if (prof > 0) fin('array o tabla en línea sin cerrar')
  }
  return { cabeceras, claves }
}

/** Errores de estructura: tablas duplicadas, claves repetidas, tabla que choca con una clave. Lista vacía = válido. */
export function validarToml(texto) {
  let r
  try { r = escanearToml(texto) } catch (e) { return [e.message] }
  const errores = []
  const vistas = new Map()
  for (const h of r.cabeceras) {
    if (h.array) continue
    const k = clave(h.camino)
    if (vistas.has(k)) errores.push(`tabla duplicada [${nombreTabla(h.camino)}] (líneas ${vistas.get(k)} y ${h.linea})`)
    else vistas.set(k, h.linea)
  }
  const puntos = new Set()
  const valores = new Map()
  for (const c of r.claves) {
    const k = clave(c.camino)
    if (valores.has(k)) errores.push(`clave duplicada ${nombreTabla(c.camino)} (líneas ${valores.get(k)} y ${c.linea})`)
    else valores.set(k, c.linea)
    for (let n = c.tabla.length + 1; n < c.camino.length; n++) puntos.add(clave(c.camino.slice(0, n)))
  }
  for (const h of r.cabeceras) {
    const k = clave(h.camino)
    if (!h.array && (valores.has(k) || puntos.has(k))) errores.push(`la tabla [${nombreTabla(h.camino)}] (línea ${h.linea}) ya está definida con claves`)
  }
  return errores
}

const empieza = (camino, prefijo) => prefijo.every((s, i) => camino[i] === s)

/** ¿Algo del texto escaneado define ya esta tabla (o algo dentro de ella)? */
function tablaOcupada(r, camino) {
  return r.cabeceras.some((h) => empieza(h.camino, camino)) || r.claves.some((c) => empieza(c.camino, camino))
}

/** Parte un fragmento TOML en secciones (cabecera + cuerpo). Lo anterior a la primera cabecera se descarta. */
function seccionesDe(fragmento) {
  const { cabeceras } = escanearToml(fragmento)
  return cabeceras.map((h, i) => {
    const hasta = i + 1 < cabeceras.length ? cabeceras[i + 1].offset : fragmento.length
    return { camino: h.camino, texto: fragmento.slice(h.offset, hasta).replace(/\s+$/, '') }
  })
}

/** En Windows Codex lanza sin shell: npx/uvx pasan a `cmd /c`. */
export function adaptarWindows(seccion) {
  const lineas = seccion.split('\n')
  let envoltorio = null
  for (let i = 0; i < lineas.length; i++) {
    const m = lineas[i].match(/^command = "(npx|uvx)"\s*$/)
    if (m) { envoltorio = m[1]; lineas[i] = 'command = "cmd"' }
  }
  if (!envoltorio) return seccion
  for (let i = 0; i < lineas.length; i++) {
    if (/^args = \[/.test(lineas[i])) {
      lineas[i] = lineas[i].replace(/^args = \[\s*(\])?/, (_m, cierre) => (cierre ? `args = ["/c", "${envoltorio}"]` : `args = ["/c", "${envoltorio}", `))
      break
    }
  }
  return lineas.join('\n')
}

// ------------------------------------------------------------------ bloques gestionados

const eolDe = (texto) => (texto.includes('\r\n') ? '\r\n' : '\n')
const aEol = (texto, eol) => texto.replace(/\r\n/g, '\n').split('\n').join(eol)

/** Posición del bloque (inicio de la línea BEGIN y fin de la línea END con su salto), o null. */
function localizar(texto, begin, end) {
  let pos = 0; let ini = -1
  while (pos <= texto.length) {
    let fin = texto.indexOf('\n', pos)
    const finLinea = fin < 0 ? texto.length : fin
    const linea = texto.slice(pos, finLinea).trim()
    const siguiente = fin < 0 ? texto.length : fin + 1
    if (ini < 0 && linea === begin) ini = pos
    else if (ini >= 0 && linea === end) return { ini, fin: siguiente }
    if (fin < 0) break
    pos = siguiente
  }
  if (ini >= 0) throw new Error(`bloque ${begin} sin su cierre ${end}`)
  return null
}

/** Pone o reemplaza el bloque. `bloque` va sin salto final. */
function ponerBloque(texto, begin, end, cuerpo) {
  const bom = texto.startsWith('﻿') ? '﻿' : ''
  const t = bom ? texto.slice(1) : texto
  const eol = eolDe(t)
  const bloque = aEol(`${begin}\n${cuerpo}\n${end}`, eol)
  const loc = localizar(t, begin, end)
  if (loc) {
    const sigue = t.slice(0, loc.fin).endsWith('\n') ? eol : ''
    return bom + t.slice(0, loc.ini) + bloque + sigue + t.slice(loc.fin)
  }
  if (t === '') return bom + bloque + eol
  const base = t.endsWith('\n') ? t : t + eol
  return bom + base + eol + bloque + eol
}

/** Quita el bloque y la línea en blanco que se añadió antes. Devuelve `{texto, hubo}`. */
function quitarBloque(texto, begin, end) {
  const loc = localizar(texto, begin, end)
  if (!loc) return { texto, hubo: false }
  let antes = texto.slice(0, loc.ini)
  if (antes.endsWith('\r\n\r\n')) antes = antes.slice(0, -2)
  else if (antes.endsWith('\n\n')) antes = antes.slice(0, -1)
  return { texto: antes + texto.slice(loc.fin), hubo: true }
}

// ------------------------------------------------------------------ hooks.json

const norm = (s) => String(s).replace(/\\/g, '/').toLowerCase()
const esGrupoPropio = (grupo, hooksDir) => {
  const dir = norm(hooksDir).replace(/\/+$/, '')
  return !!grupo && Array.isArray(grupo.hooks) && grupo.hooks.some((h) => {
    const c = norm(h && h.command)
    return (dir && c.includes(`${dir}/`)) || c.includes(MARCA_HOOKS)
  })
}

function leerHooks(ruta) {
  if (!fs.existsSync(ruta)) return null
  let o
  try { o = JSON.parse(fs.readFileSync(ruta, 'utf8').replace(/^﻿/, '')) } catch (e) { throw new Error(`${ruta} no es JSON válido (${e.message}); no se toca nada`) }
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error(`${ruta} no es un objeto JSON; no se toca nada`)
  if (o.hooks !== undefined && (!o.hooks || typeof o.hooks !== 'object' || Array.isArray(o.hooks))) throw new Error(`${ruta}: «hooks» no es un objeto; no se toca nada`)
  return o
}

function fusionarHooks(actual, plantilla, hooksDir) {
  const o = actual ? structuredClone(actual) : {}
  if (!o.hooks) o.hooks = {}
  const dir = hooksDir.replace(/\\/g, '/').replace(/\/+$/, '')
  for (const [evento, grupos] of Object.entries(plantilla.hooks || {})) {
    const previos = Array.isArray(o.hooks[evento]) ? o.hooks[evento] : []
    const ajenos = previos.filter((g) => !esGrupoPropio(g, hooksDir))
    const propios = JSON.parse(JSON.stringify(grupos).replaceAll('{{HOOKS_DIR}}', dir.replace(/\\/g, '\\\\').replace(/"/g, '\\"')))
    o.hooks[evento] = [...ajenos, ...propios]
  }
  return o
}

function quitarHooks(actual, hooksDir) {
  const o = structuredClone(actual)
  let quitados = 0
  for (const [evento, grupos] of Object.entries(o.hooks || {})) {
    if (!Array.isArray(grupos)) continue
    const resto = grupos.filter((g) => !esGrupoPropio(g, hooksDir))
    if (resto.length === grupos.length) continue
    quitados += grupos.length - resto.length
    if (resto.length) o.hooks[evento] = resto; else delete o.hooks[evento]
  }
  if (quitados && o.hooks && !Object.keys(o.hooks).length) delete o.hooks
  return { objeto: o, quitados }
}

// ------------------------------------------------------------------ plan y escritura

const nombreBackup = (ruta) => ruta.replace(/[\\/:*?"<>|]/g, '_')

function guardarCopia(backupDir, ruta) {
  if (!backupDir || !fs.existsSync(ruta)) return
  fs.mkdirSync(backupDir, { recursive: true })
  const destino = path.join(backupDir, nombreBackup(ruta))
  if (!fs.existsSync(destino)) fs.copyFileSync(ruta, destino) // solo la primera copia de la ejecución
}

/** Aplica el plan `[{ruta, nuevo}]` (nuevo = null borra). Si algo falla, deja todo como estaba. */
function aplicar(plan, backupDir) {
  const hechos = []
  try {
    for (const p of plan) {
      const antes = fs.existsSync(p.ruta) ? fs.readFileSync(p.ruta) : null
      guardarCopia(backupDir, p.ruta)
      if (p.nuevo === null) { fs.rmSync(p.ruta, { force: true }) } else {
        fs.mkdirSync(path.dirname(p.ruta), { recursive: true })
        const tmp = `${p.ruta}.scb-tmp`
        fs.writeFileSync(tmp, p.nuevo)
        fs.renameSync(tmp, p.ruta)
      }
      hechos.push({ ruta: p.ruta, antes })
    }
  } catch (e) {
    for (const h of hechos.reverse()) {
      try { if (h.antes === null) fs.rmSync(h.ruta, { force: true }); else fs.writeFileSync(h.ruta, h.antes) } catch { /* mejor esfuerzo */ }
    }
    throw new Error(`no se pudo escribir (${e.message}); se ha restaurado lo anterior`)
  }
}

const leerTexto = (ruta) => (fs.existsSync(ruta) ? fs.readFileSync(ruta, 'utf8') : null)
const lf = (t) => t.replace(/\r\n/g, '\n')

function rutas(opts) {
  const home = opts.codexHome
  return { cfg: path.join(home, 'config.toml'), hooks: path.join(home, 'hooks.json'), agentsMd: path.join(home, 'AGENTS.md'), agentes: path.join(home, 'agents') }
}

const agentesPropios = (src) => (fs.existsSync(path.join(src, 'agents')) ? fs.readdirSync(path.join(src, 'agents')).filter((f) => f.endsWith('.toml')).sort() : [])

export function instalar(opts) {
  const msgs = []
  const r = rutas(opts)
  const src = opts.srcDir || AQUI
  const plan = []
  const cambio = (ruta, nuevo, viejo, etiqueta) => {
    const igual = viejo !== null && (nuevo instanceof Buffer ? Buffer.compare(nuevo, Buffer.from(viejo)) === 0 : nuevo === viejo)
    if (igual) msgs.push(['igual', `${etiqueta} sin cambios: ${ruta}`])
    else { plan.push({ ruta, nuevo }); msgs.push(['ok', `${etiqueta} ${viejo === null ? 'creado' : 'actualizado'}: ${ruta}`]) }
  }

  // config.toml
  const viejoCfg = leerTexto(r.cfg)
  const base = viejoCfg === null ? '' : quitarBloque(viejoCfg, BEGIN_TOML, END_TOML).texto
  const errBase = validarToml(base)
  if (errBase.length) throw new Error(`${r.cfg} no es un TOML válido: ${errBase.join('; ')}. No se ha cambiado nada`)
  const propio = escanearToml(base)
  const fragmento = lf(fs.readFileSync(path.join(src, 'config.toml'), 'utf8'))
  const conservadas = []; const omitidas = []
  for (const s of seccionesDe(fragmento)) {
    if (tablaOcupada(propio, s.camino)) {
      omitidas.push(nombreTabla(s.camino))
      msgs.push(['aviso', `config.toml: ya tienes [${nombreTabla(s.camino)}] fuera del bloque; no se duplica y se conserva la tuya`])
    } else conservadas.push(opts.platform === 'win32' ? adaptarWindows(s.texto) : s.texto)
  }
  const cuerpo = [
    '# Gestionado por sistema-cerebro-agentes: no edites dentro del bloque (se reescribe al instalar o actualizar).',
    ...(omitidas.length ? [`# Omitido porque ya lo definiste fuera del bloque: ${omitidas.join(', ')}`] : []),
    ...(conservadas.length ? ['', conservadas.join('\n\n')] : []),
  ].join('\n')
  const nuevoCfg = ponerBloque(viejoCfg === null ? '' : viejoCfg, BEGIN_TOML, END_TOML, cuerpo)
  const errFinal = validarToml(nuevoCfg)
  if (errFinal.length) throw new Error(`el config.toml resultante no sería válido: ${errFinal.join('; ')}. No se ha cambiado nada`)
  cambio(r.cfg, nuevoCfg, viejoCfg, 'config.toml')

  // hooks.json
  const plantilla = JSON.parse(fs.readFileSync(path.join(src, 'hooks.json'), 'utf8').replace(/^﻿/, ''))
  const actual = leerHooks(r.hooks)
  const nuevoHooks = JSON.stringify(fusionarHooks(actual, plantilla, opts.hooksDir), null, 2) + '\n'
  cambio(r.hooks, nuevoHooks, actual === null ? null : leerTexto(r.hooks), 'hooks.json')

  // AGENTS.md
  const bloqueMd = lf(fs.readFileSync(path.join(src, 'AGENTS.md'), 'utf8')).trim()
  const viejoMd = leerTexto(r.agentsMd)
  cambio(r.agentsMd, ponerBloque(viejoMd === null ? '' : viejoMd, BEGIN_MD, END_MD, bloqueMd), viejoMd, 'AGENTS.md')

  // agentes
  for (const f of agentesPropios(src)) {
    const destino = path.join(r.agentes, f)
    const nuevo = fs.readFileSync(path.join(src, 'agents', f))
    const viejo = fs.existsSync(destino) ? fs.readFileSync(destino) : null
    if (viejo && Buffer.compare(viejo, nuevo) === 0) continue
    plan.push({ ruta: destino, nuevo }); msgs.push(['ok', `agente ${viejo ? 'actualizado' : 'copiado'}: ${destino}`])
  }

  if (plan.length) aplicar(plan, opts.backupDir)
  else msgs.push(['igual', 'Codex: sin cambios'])
  return msgs
}

export function desinstalar(opts) {
  const msgs = []
  const r = rutas(opts)
  const src = opts.srcDir || AQUI
  const plan = []
  const hecho = (ruta, nuevo, texto) => { plan.push({ ruta, nuevo }); msgs.push(['ok', texto]) }

  const cfg = leerTexto(r.cfg)
  if (cfg !== null) {
    const q = quitarBloque(cfg, BEGIN_TOML, END_TOML)
    if (q.hubo) hecho(r.cfg, q.texto === '' ? null : q.texto, 'bloque quitado de config.toml')
  }
  if (fs.existsSync(r.hooks)) {
    try {
      const { objeto, quitados } = quitarHooks(leerHooks(r.hooks), opts.hooksDir)
      if (quitados) hecho(r.hooks, Object.keys(objeto).length ? JSON.stringify(objeto, null, 2) + '\n' : null, `${quitados} hook(s) propios quitados de hooks.json`)
    } catch (e) { msgs.push(['aviso', e.message]) }
  }
  const md = leerTexto(r.agentsMd)
  if (md !== null) {
    const q = quitarBloque(md, BEGIN_MD, END_MD)
    if (q.hubo) hecho(r.agentsMd, q.texto === '' ? null : q.texto, 'bloque quitado de AGENTS.md')
  }
  for (const f of agentesPropios(src)) {
    const p = path.join(r.agentes, f)
    if (fs.existsSync(p)) hecho(p, null, `agente quitado: ${p}`)
  }
  if (!plan.length) msgs.push(['igual', 'Codex: no había nada del sistema que quitar'])
  else aplicar(plan, opts.backupDir)
  try { if (fs.existsSync(r.agentes) && !fs.readdirSync(r.agentes).length) fs.rmdirSync(r.agentes) } catch { /* carpeta ocupada */ }
  return msgs
}

// ------------------------------------------------------------------ CLI

function leerArgs(argv) {
  const [cmd, ...resto] = argv
  const o = { cmd, codexHome: process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), hooksDir: path.join(os.homedir(), '.sistema-cerebro-agentes', 'hooks'), backupDir: '', platform: process.platform, srcDir: '' }
  const mapa = { '--codex-home': 'codexHome', '--hooks-dir': 'hooksDir', '--backup-dir': 'backupDir', '--platform': 'platform', '--src-dir': 'srcDir' }
  for (let i = 0; i < resto.length; i += 2) {
    const k = mapa[resto[i]]
    if (!k || resto[i + 1] === undefined) throw new Error(`argumento no válido: ${resto[i]}`)
    o[k] = resto[i + 1]
  }
  o.codexHome = path.resolve(o.codexHome)
  return o
}

function main(argv) {
  const opts = leerArgs(argv)
  if (opts.cmd !== 'instalar' && opts.cmd !== 'desinstalar') {
    console.error('Uso: node instalar-codex.mjs <instalar|desinstalar> [--codex-home <dir>] [--hooks-dir <dir>] [--backup-dir <dir>]')
    return 2
  }
  const msgs = opts.cmd === 'instalar' ? instalar(opts) : desinstalar(opts)
  for (const [tipo, texto] of msgs) console.log(`${tipo}: ${texto}`)
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))) } catch (e) { console.log(`error: ${e.message}`); console.error(`instalar-codex.mjs: ${e.message}`); process.exit(1) }
}
