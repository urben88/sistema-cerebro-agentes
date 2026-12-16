#!/usr/bin/env node
/**
 * Prueba del aviso de contexto al % de ventana usada (spec codex · S1):
 *   · avisa una vez por sesión al llegar a CONTEXTO_AVISO_PCT (40 por defecto), sin bloquear;
 *   · el % sale del fichero que escribe la barra de estado o, sin él, de transcript ÷ ventana;
 *   · la barra guarda el % por sesión sin cambiar su salida.
 * Sin dependencias ni red: datos en una carpeta temporal fuera del repo.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-aviso-'))
const temporal = path.join(tmp, 'temporal')
fs.mkdirSync(temporal, { recursive: true })
const ficheroPct = path.join(temporal, 'contexto-pct.json')
const transcript = path.join(tmp, 't.jsonl')

const entorno = (extra = {}) => {
  const e = { ...process.env, HUB_DATA_DIR: tmp, ...extra }
  delete e.CONTEXTO_AVISO_PCT; delete e.CONTEXTO_VENTANA
  return { ...e, ...extra }
}
const ponerPct = (sesion, pct) => {
  let m = {}
  try { m = JSON.parse(fs.readFileSync(ficheroPct, 'utf8')) } catch { /* nuevo */ }
  m[sesion] = { pct, ts: Date.now() }
  fs.writeFileSync(ficheroPct, JSON.stringify(m))
}
const hook = (sesion, extra = {}, payload = {}) => {
  const r = spawnSync(process.execPath, [path.join(raiz, 'config/hooks/aviso-contexto.mjs')], {
    input: JSON.stringify({ transcript_path: transcript, session_id: sesion, ...payload }),
    encoding: 'utf8',
    env: entorno(extra),
  })
  assert.equal(r.status, 0, 'el hook siempre sale con 0')
  return r.stdout.trim()
}
fs.writeFileSync(transcript, '{"type":"user"}\n')

// (a) 39 % no avisa
ponerPct('a', 39)
assert.equal(hook('a'), '', '39 %: no avisa')

// (b) 40 % avisa con systemMessage y additionalContext, sin bloquear
ponerPct('b', 40)
const aviso = JSON.parse(hook('b'))
assert.match(aviso.systemMessage, /40 %/)
assert.match(aviso.hookSpecificOutput.additionalContext, /ESTADO\.md/)
assert.equal(aviso.hookSpecificOutput.hookEventName, 'UserPromptSubmit')
assert.equal(aviso.decision, undefined, 'nunca decision: block')

// (c) segunda vez a 45 % en la misma sesión: no repite
ponerPct('b', 45)
assert.equal(hook('b'), '', 'misma sesión: una sola vez')

// (d) sin fichero de %: transcript ÷ ventana (200000 por defecto, 1M con [1m])
const respuesta = (input, modelo = 'claude-opus') => JSON.stringify({ type: 'assistant', message: { model: modelo, usage: { input_tokens: input } } })
fs.writeFileSync(transcript, `${respuesta(100000)}\n{"type":"user"}\n`) // 50 % de 200k
assert.match(JSON.parse(hook('d')).systemMessage, /50 %/, 'sin fichero: usa el transcript')
fs.writeFileSync(transcript, `${respuesta(100000, 'claude-opus[1m]')}\n{"type":"user"}\n`) // 10 % de 1M
assert.equal(hook('d1m'), '', 'modelo [1m]: ventana de 1M')
fs.writeFileSync(transcript, `${respuesta(100000)}\n{"type":"user"}\n`)
assert.equal(hook('d2', { CONTEXTO_VENTANA: '1000000' }), '', 'CONTEXTO_VENTANA cambia la ventana')

// (e) CONTEXTO_AVISO_PCT mueve el umbral
ponerPct('e', 50)
assert.equal(hook('e', { CONTEXTO_AVISO_PCT: '60' }), '', '50 % con umbral 60: no avisa')
ponerPct('e2', 60)
assert.match(JSON.parse(hook('e2', { CONTEXTO_AVISO_PCT: '60' })).systemMessage, /60 %/)

// (f) la barra guarda el % por sesión y su salida no cambia
const estadoLinea = path.join(raiz, 'config/hub/estado-linea.mjs')
const barra = (payload) => spawnSync(process.execPath, [estadoLinea], {
  input: JSON.stringify(payload), encoding: 'utf8',
  env: entorno({ HUB_URL: 'http://127.0.0.1:1', CEREBRO_SERVIDOR_IP: '' }),
}).stdout.trim()
const dirProy = path.join(tmp, 'proy')
fs.rmSync(ficheroPct, { force: true })
const salida = barra({ session_id: 'f', model: { display_name: 'Opus' }, workspace: { current_dir: dirProy }, context_window: { used_percentage: 42.7 } })
assert.match(salida, /^💬 normal · Opus 42% · 📁 proy · /, `salida de la barra intacta: ${salida}`)
const guardado = JSON.parse(fs.readFileSync(ficheroPct, 'utf8'))
assert.equal(guardado.f.pct, 42.7)
assert.ok(Date.now() - guardado.f.ts < 60000)
barra({ session_id: 'g', context_window: { used_percentage: 10 } })
const dos = JSON.parse(fs.readFileSync(ficheroPct, 'utf8'))
assert.ok(dos.f && dos.g, 'read-merge-write: conserva otras sesiones')
fs.writeFileSync(ficheroPct, JSON.stringify({ vieja: { pct: 5, ts: Date.now() - 8 * 24 * 3600 * 1000 } }))
barra({ session_id: 'h', context_window: { used_percentage: 20 } })
const podado = JSON.parse(fs.readFileSync(ficheroPct, 'utf8'))
assert.ok(!podado.vieja && podado.h, 'poda entradas de más de 7 días')

fs.rmSync(tmp, { recursive: true, force: true })
console.log('OK  aviso de contexto al % de ventana (a-f)')
