# Spec 27 · Codex como equipo creativo

## Objetivo

Añadir Codex como tercera herramienta del sistema, pensada para diseño de UI, frontend y texto. Se instala junto a la configuración de Claude, reutiliza los mismos hooks, la memoria (Engram) y el instalador. El backend no es de Codex.

Peticiones del usuario (L1 y L2 de `odd/tasks/codex.md`): que el aviso de contexto salga al 40 % sin bloquear; que Codex tenga agentes creativos (diseño, maquetación, texto y revisión visual); que tenga MCPs básicos (Engram, Context7, Playwright y Git); que reutilice el mismo sistema; y que se instale a la vez que Claude.

Rama: `feat/codex` · Pruebas: `node scripts/test-codex.mjs` (sin dependencias, Node >= 22). Riesgo: item 5 (instalador) e item 3 (formato de configuración de Codex del usuario).

## Requisitos

- **S1 · Aviso al 40 %.** `config/hooks/aviso-contexto.mjs` avisa una vez por sesión, sin bloquear, cuando el contexto llega al 40 % de la ventana (`CONTEXTO_AVISO_PCT`). Sustituye el aviso anterior por crecimiento (100k y +50k).
- **S2 · Equipo creativo.** Cinco agentes en `config/codex/agents/`, cada uno con su modelo y esfuerzo:

  | Agente | Modelo · esfuerzo | Para qué |
  |---|---|---|
  | `explorador-cx` | `gpt-6-luna` · low | Leer el repo antes de diseñar (solo lectura) |
  | `disenador` | `gpt-6.3-astra` · medium | Diseño de UI, layout, sistema visual |
  | `maquetador` | `gpt-6.3-astra` · low | Pasar a componentes un diseño ya decidido |
  | `escritor` | `gpt-6.3-astra` · low | Textos de interfaz, copy, microcopy |
  | `revisor-visual` | `gpt-6.1-terra` · medium | Revisar capturas: contraste, alineado, accesibilidad (solo lectura) |

  `config/codex/AGENTS.md` pone las reglas comunes: reparto, PLAN o EJECUTAR (sin orden de ejecutar, todo es solo lectura), español de España sin voseo y esfuerzo no superior a `medium` salvo petición. El backend lo dice cada agente y el AGENTS.md: se devuelve a Claude sin tocarlo.
- **S3 · MCPs.** En `config/codex/config.toml`: `engram` (`engram mcp --tools=agent`, igual que en Claude), `context7` (`@upstash/context7-mcp@2.2.5`), `playwright` (`@playwright/mcp@0.0.87`) y `git` (`mcp-server-git==2026.12.11` con `uvx`). En Windows, `npx` y `uvx` se lanzan como `cmd /c`, porque Codex no usa shell.
- **S4 · Mismo sistema.** `config/codex/hooks.json` llama a los hooks de `~/.sistema-cerebro-agentes/hooks/` con la opción `--codex`: arranque de sesión (`session-start`), latido, aviso de contexto y cierre (`session-end`). Los scripts no se duplican. En Codex la ventana sale del rollout (`token_count`) y, de respaldo, de `models_cache.json`.
- **S5 · Puente Claude → Codex.** Skill `config/claude/skills/delegar-a-codex/SKILL.md`: lanza `codex exec` con el agente pedido y recoge el resultado.
  - Decisión: Codex solo entra cuando el usuario lo pide, con la misma regla que DeepSeek. Claude no lo usa por iniciativa propia.
  - Fuera de alcance: skills propias de Codex (en `~/.agents/skills`, sin documentación confirmada).
- **S6 · Instalación conjunta.** Componente `codex` en `install.ps1` e `install.sh`. Si no hay `codex` en el PATH, avisa y sigue sin instalarlo.
  - `config/codex/instalar-codex.mjs` copia los agentes a `~/.codex/agents/`, pone el bloque gestionado en `~/.codex/AGENTS.md` y en `~/.codex/config.toml` (con copia de seguridad; no toca `model`, `projects`, `windows`, `tui` ni claves del usuario; no duplica tablas) y fusiona `~/.codex/hooks.json` conservando los hooks ajenos.
  - Los hooks nuevos no son de confianza automática: Codex pide confirmarlos con `/hooks`, y el instalador lo avisa.
  - `scripts/actualizar` lo despliega igual.
- **S7 · Docs y pruebas.** Esta spec, la sección de Codex en `docs/arquitectura.md`, `scripts/test-codex.mjs`, y una línea en el README.

## Supuestos

- Los nombres y versiones de modelos y MCPs son los que fija `config/codex/`; no se han verificado contra una cuenta real en esta spec.
- El formato de agentes, hooks y MCPs sigue la documentación oficial de Codex consultada al redactar la spec. Si Codex cambia el formato, se revisa el instalador primero.

## Tareas

| ID | Specs | Ruta | Estado | Commit |
|---|---|---|---|---|
| T1 | S1 | delegada · `retocador` (Sonnet · low) | hecho | `95b7fbd` |
| T2 | S2, S3 | delegada · `resolutor` (Sonnet · medium) | hecho | `a769316` |
| T3 | S4 | delegada · `resolutor` (Sonnet · medium) | hecho | `9df2d33` |
| T4 | S5 | delegada · `retocador` (Sonnet · low) | hecho | `abfcf09` |
| T5 | S6 | delegada · `resolutor` (Sonnet · high, instalador) | hecho | ver commit `feat(install)` |
| T6 | S7 | delegada · `redactor` (Haiku · low) | hecho (esta spec, docs) | sin commit |
| V | S1–S7 | `analista` (Haiku · medium), riesgo item 5 | pendiente | — |

## Log

- **L1 (2026-12-16, usuario):** petición original (ver `odd/tasks/codex.md`).
- **L2 (2026-12-16, usuario):** MCPs básicos en Codex (Playwright, Engram, Context7 y Git).
- **L3 (2026-12-16):** evidencia de la documentación oficial de Codex: agentes en `~/.codex/agents/*.toml`, hooks en `~/.codex/hooks.json` con confianza vía `/hooks`, MCPs en `[mcp_servers.<id>]`, y AGENTS.md global en `~/.codex/AGENTS.md`.
- **L4 (2026-12-16):** T6 documentación: esta spec, `docs/arquitectura.md`, `docs/uso-diario.md` y `README.md`. Pendiente: verificación independiente (V).
