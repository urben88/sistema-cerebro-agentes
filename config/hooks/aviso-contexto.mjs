#!/usr/bin/env node
/**
 * Hook `UserPromptSubmit` — guardián de contexto (spec 15 · O4, spec codex · S1).
 *
 * Avisa UNA sola vez por sesión cuando el contexto usado llega al CONTEXTO_AVISO_PCT % de la
 * ventana (40 por defecto). Nunca bloquea: sale con 0 y avisa por dos vías:
 *   · al usuario, en la consola (`systemMessage`), en una línea;
 *   · al modelo (`additionalContext`), con qué hacer: ESTADO.md y `/clear`.
 * Fuente del %: el que guarda la barra de estado por sesión (`temporal/contexto-pct.json`);
 * sin dato, tokens reales de la última respuesta del transcript ÷ tamaño de la ventana.
 *
 * Con `--codex` (hooks.json de Codex): el % sale del rollout de Codex (`token_count`:
 * `last_token_usage.input_tokens` ÷ `model_context_window`; respaldo: `context_window` del
 * `model` del payload en `$CODEX_HOME/models_cache.json`), no de la barra de Claude.
 *
 * Variables:
 *   CONTEXTO_AVISO_PCT  % de ventana que dispara el aviso (por defecto 40)
 *   CONTEXTO_VENTANA    tamaño de la ventana en tokens (por defecto 200000; 1000000 si el modelo es `[1m]`)
 *
 * Nunca falla: cualquier error se silencia y se sale con código 0.
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const SYSTEM_DIR = process.env.SISTEMA_CEREBRO_DIR || path.join(os.homedir(), '.sistema-cerebro-agentes')
const DATA_DIR = process.env.HUB_DATA_DIR || path.join(SYSTEM_DIR, 'hub-data')
const ESTADO_AVISOS = path.join(DATA_DIR, 'temporal', 'avisos-contexto.json')
const FICHERO_PCT = path.join(DATA_DIR, 'temporal', 'contexto-pct.json')
const SIETE_DIAS = 7 * 24 * 60 * 60 * 1000

function leerStdin() {
  return new Promise((res) => {
    let d = ''
    process.stdin.on('data', (c) => { d += c })
    process.stdin.on('end', () => res(d))
    setTimeout(() => res(d), 500)
  })
}

/** Lee solo el final del transcript (puede pesar mucho). */
function trozo(ruta, bytes = 2 * 1024 * 1024) {
  const fd = fs.openSync(ruta, 'r')
  try {
    const tam = fs.fstatSync(fd).size
    const ini = Math.max(0, tam - bytes)
    const buf = Buffer.alloc(tam - ini)
    fs.readSync(fd, buf, 0, buf.length, ini)
    return buf.toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

/** Última respuesta del hilo principal con `usage`: { tokens, modelo } (tokens de entrada: input + caché leída + creada). */
export function ultimaRespuesta(textoTranscript) {
  const lineas = String(textoTranscript || '').split('\n')
  for (let k = lineas.length - 1; k >= 0; k--) {
    let e
    try { e = JSON.parse(lineas[k]) } catch { continue }
    const u = e && e.type === 'assistant' && !e.isSidechain && e.message && e.message.usage
    if (!u) continue
    return {
      tokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
      modelo: String(e.message.model || ''),
    }
  }
  return { tokens: 0, modelo: '' }
}

/** Tamaño de la ventana: CONTEXTO_VENTANA, 1M si el modelo es `[1m]`, 200k por defecto. */
export function tamVentana(modelo = '', env = process.env) {
  const v = Number(env.CONTEXTO_VENTANA)
  if (v > 0) return v
  return /\[1m\]/i.test(String(modelo)) ? 1000000 : 200000
}

/** Codex: último `token_count` del rollout → { tokens, ventana } (input_tokens ya incluye los cacheados). */
export function ultimaRespuestaCodex(textoTranscript) {
  const lineas = String(textoTranscript || '').split('\n')
  for (let k = lineas.length - 1; k >= 0; k--) {
    if (!lineas[k].includes('token_count')) continue
    let e
    try { e = JSON.parse(lineas[k]) } catch { continue }
    const info = e?.payload?.type === 'token_count' && e.payload.info
    const tokens = info && info.last_token_usage && info.last_token_usage.input_tokens
    if (!tokens) continue
    return { tokens, ventana: Number(info.model_context_window) || 0 }
  }
  return { tokens: 0, ventana: 0 }
}

/** Ventana de un modelo de Codex según `$CODEX_HOME/models_cache.json` (0 si no consta). */
export function ventanaCodex(modelo, env = process.env) {
  try {
    const casa = env.CODEX_HOME || path.join(os.homedir(), '.codex')
    const m = JSON.parse(fs.readFileSync(path.join(casa, 'models_cache.json'), 'utf8')).models
    return Number(m.find((x) => x.slug === modelo)?.context_window) || 0
  } catch { return 0 }
}

/** % de ventana usada: el de la barra para la sesión o, sin él, tokens del transcript ÷ ventana. */
export function calcularPct({ sesion, transcript, modeloPayload = '', fichero = FICHERO_PCT, env = process.env, codex = false }) {
  if (codex) {
    if (!transcript || !fs.existsSync(transcript)) return null
    const { tokens, ventana } = ultimaRespuestaCodex(trozo(transcript))
    if (!tokens) return null
    return { pct: (tokens / (ventana || ventanaCodex(modeloPayload, env) || tamVentana('', env))) * 100, tokens }
  }
  try {
    const dato = JSON.parse(fs.readFileSync(fichero, 'utf8'))[sesion]
    if (dato && typeof dato.pct === 'number') return { pct: dato.pct, tokens: null }
  } catch { /* sin dato de la barra */ }
  if (!transcript || !fs.existsSync(transcript)) return null
  const { tokens, modelo } = ultimaRespuesta(trozo(transcript))
  if (!tokens) return null
  return { pct: (tokens / tamVentana(`${modelo} ${modeloPayload}`, env)) * 100, tokens }
}

/** ¿Hay que avisar? Solo si el % llega al umbral (CONTEXTO_AVISO_PCT, 40 por defecto). */
export const debeAvisar = (pct, env = process.env) => pct >= (Number(env.CONTEXTO_AVISO_PCT) || 40)

function salir(res) {
  if (res) {
    const pct = Math.floor(res.pct)
    const k = res.tokens ? ` (~${Math.round(res.tokens / 1000)}k tokens)` : ''
    console.log(JSON.stringify({
      systemMessage: `🧠 Contexto al ${pct} %${k}. Si has cerrado una tarea o cambias de tema, haz /clear: la nota de última sesión se guarda y se carga sola. Si necesitas este contexto, sigue.`,
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: `⚠️ Contexto largo: este hilo va por el ${pct} % de la ventana. Antes de seguir con algo nuevo: 1) actualiza el ESTADO.md del proyecto (\`estado.mjs --escribir --archivo …\`) y la bitácora; 2) sugiere al usuario hacer \`/clear\` — el briefing y la nota de última sesión se reinyectan solos; 3) no arrastres conversaciones frías.`,
      },
    }))
  }
  process.exit(0)
}

async function principal() {
  if (process.env.ULTIMA_SESION_RESUMIENDO) process.exit(0) // sesión interna del resumidor (spec 15)
  try {
    const bruto = await leerStdin()
    let datos = {}
    try { datos = JSON.parse(bruto || '{}') } catch { /* sin payload */ }
    const sesion = String(datos.session_id || 'sin-sesion').slice(0, 80)
    const modeloPayload = typeof datos.model === 'string' ? datos.model : (datos.model?.id || '')
    const res = calcularPct({ sesion, transcript: datos.transcript_path, modeloPayload, codex: process.argv.includes('--codex') })
    if (!res || !debeAvisar(res.pct)) salir(null)

    // Un solo aviso por sesión; las marcas de más de 7 días se podan.
    let avisos = {}
    try { avisos = JSON.parse(fs.readFileSync(ESTADO_AVISOS, 'utf8')) } catch { avisos = {} }
    if (avisos[sesion]) salir(null)
    avisos[sesion] = { ts: Date.now() }
    for (const [s, v] of Object.entries(avisos)) {
      const ts = typeof v === 'object' ? v.ts : Number(v)
      if (!ts || Date.now() - ts > SIETE_DIAS) delete avisos[s]
    }
    try {
      fs.mkdirSync(path.dirname(ESTADO_AVISOS), { recursive: true })
      fs.writeFileSync(ESTADO_AVISOS, JSON.stringify(avisos))
    } catch { /* sin persistencia */ }

    salir(res)
  } catch {
    process.exit(0)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal()
