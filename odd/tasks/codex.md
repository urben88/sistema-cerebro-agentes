# Aviso de contexto al 40 % y equipo creativo en Codex

Objetivo: avisar (sin bloquear) al 40 % de contexto y añadir Codex como tercera herramienta del sistema, con agentes creativos de frontend y texto, instalada junto a la de Claude y reutilizando hooks, memoria e instalador.
Rama: `feat/codex` · Base: `e717ff8` · Entrega: ask-on-risk · Tests: `node scripts/test-*.mjs` (sin dependencias, Node >= 22).

## Specs

- **S1 Aviso al 40 %.** «Quiero que vigile cuánto ha crecido el contexto y que avise cuando tenga un 40%, pero que no bloquee el proceso, simplemente que sea un aviso.»
  - `config/hooks/aviso-contexto.mjs` avisa una sola vez por sesión cuando el contexto usado llega al 40 % de la ventana. El umbral se cambia con `CONTEXTO_AVISO_PCT` (por defecto 40).
  - Fuente del %: el `context_window.used_percentage` que ya calcula `config/hub/estado-linea.mjs`, guardado por sesión en `hub-data/temporal/`. Si no hay dato, calcula tokens del transcript ÷ tamaño de la ventana.
  - Nunca bloquea: sale con 0 y solo devuelve `systemMessage` (usuario) y `additionalContext` (modelo). Sin `decision: block`.
  - Sustituye el aviso por crecimiento de 100k/+50k (`CONTEXTO_AVISO`, `CONTEXTO_PASO`); se actualizan docs y tests que lo citan.
- **S2 Equipo creativo en Codex.** «quiero ampliar esta gestión o orquestación de agentes con Codex […] Quiero usar Astra en Low o Medium […] lo uso para diseñar, no para temas de backend. Me gusta más usarlo para el frontend. […] Usar modelos creativos de Codex […] también me gusta cómo hace el texto»
  - Agentes propios de Codex en `config/codex/agents/<nombre>.toml` (formato oficial: `name`, `description`, `developer_instructions`, `model`, `model_reasoning_effort`):

    | Agente | Modelo · esfuerzo | Para qué |
    |---|---|---|
    | `disenador` | `gpt-6.3-astra` · medium | Diseño de UI, layout, sistema visual |
    | `maquetador` | `gpt-6.3-astra` · low | Pasar a componentes un diseño ya decidido |
    | `escritor` | `gpt-6.3-astra` · low | Textos de interfaz, copy, microcopy |
    | `revisor-visual` | `gpt-6.1-terra` · medium | Revisar capturas: contraste, alineado, accesibilidad |
    | `explorador-cx` | `gpt-6-luna` · low | Leer el repo barato antes de diseñar |

  - Backend fuera de Codex (lo dice cada agente y el AGENTS.md).
  - `config/codex/AGENTS.md`: bloque gestionado para `~/.codex/AGENTS.md` con rol, reparto de la tabla, PLAN/EJECUTAR, estilo del sistema y español de España. Sin pasar de `medium` salvo petición (L1: «Astra en Low o Medium»).
- **S3 MCPs en Codex.** «añadas mcps como Playwright, Ngram, en Codex. […] o Contex 7 alguno básico, pero tres o cuatro básicos que sean útiles, como el de Git, el de Git también debe estar.»
  - En `config.toml` de Codex: `engram` (mismo `engram.exe mcp --tools=agent` que Claude), `context7` (mismo paquete fijado que Claude, `@upstash/context7-mcp@2.2.5`), `playwright` (`@playwright/mcp`, versión fijada) y `git` (`mcp-server-git` con `uvx`, versión fijada).
- **S4 Mismo sistema.** «Pero quiero reutilizar el mismo sistema»
  - `config/codex/hooks.json` para `~/.codex/hooks.json`: llama a los mismos hooks de `~/.sistema-cerebro-agentes/hooks/` (briefing al empezar, aviso de contexto, latido). Lo que difiera del payload de Claude se adapta en el hook, sin duplicar scripts.
  - En Codex la ventana sale del `model` del payload y de `~/.codex/models_cache.json` (`context_window`).
- **S5 Puente Claude → Codex.** Skill `config/claude/skills/delegar-a-codex/SKILL.md`: lanza `codex exec` pidiendo el agente adecuado y recoge el resultado. Supuesto: solo cuando el usuario lo pide (misma regla que DeepSeek), a la espera de que el usuario confirme.
- **S6 Instalación conjunta.** «que se pueda instalar también a la vez A la vez que me instalo la configuración de Cloud Y también la de Codex»
  - Componente `codex` en `install.ps1` e `install.sh` con `Install-Componente`: si no hay `codex` en el PATH, avisa y sigue.
  - Copia agentes a `~/.codex/agents/`, pone el bloque gestionado en `~/.codex/AGENTS.md`, fusiona un bloque gestionado en `~/.codex/config.toml` (copia de seguridad; no toca `model`, `projects`, `windows`, `tui` ni claves del usuario; no duplica tablas) y fusiona `~/.codex/hooks.json`.
  - `scripts/actualizar` lo despliega igual. Hooks no gestionados: Codex pide confiar en ellos con `/hooks`; el instalador lo avisa.
- **S7 Docs y tests.** `docs/specs/27-codex.md`, sección en `docs/arquitectura.md`, `scripts/test-codex.mjs`, README si lista componentes.

## Tasks

| ID | Specs | Ruta | Estado | Commit |
|---|---|---|---|---|
| T1 | S1 | delegada · `retocador` (Sonnet · low) | hecho (RED en (b), GREEN a–f) | `95b7fbd` |
| T2 | S2, S3 | delegada · `resolutor` (Sonnet · medium) | hecho (6 TOML parsean; mcp-server-git==2026.12.11 arranca) | `a769316` |
| T3 | S4 | delegada · `resolutor` (Sonnet · medium) | hecho (RED sin hooks.json, GREEN a–e, diferencial Claude sin cambios) | `9df2d33` |
| T4 | S5 | delegada · `retocador` (Sonnet · low) | hecho (skill-lint ok, test-skills pasa) | `abfcf09` |
| T5 | S6 | delegada · `resolutor` (Sonnet · high, instalador) | hecho (test-codex 18 pruebas, diferencial -Check solo añade codex) | ver commit feat(install) |
| T6 | S7 | delegada · `redactor` (Haiku · low) | hecho | ver commit docs(codex) |
| V | S1–S7 | `analista` (Haiku · medium), riesgo item 5 (instalador) | hecho: S1–S7 cumplen; B1 (docs 100k) corregido | ver commit docs(context) |

Ruta: delegada por coste (regla del CLAUDE.md del usuario), en una sola cadena. Riesgo: item 5 (instalador) y item 3 (formato de configuración de Codex del usuario).

## Log

- **L1 (2026-12-16)** «Quiero que vigile cuánto ha crecido el contexto y que avise cuando tenga un 40%, pero que no bloquee el proceso, simplemente que sea un aviso. Además, quiero ampliar esta gestión o orquestación de agentes con Codex, porque me he creado una cuenta de Codex y quiero hacer algo similar con los modelos que ofrece. Quiero usar Astra en Low o Medium, porque me gusta. Principalmente lo uso para diseñar, no para temas de backend. Me gusta más usarlo para el frontend. Por tanto, quiero hacer una gestión para que sea creativo Usar modelos creativos de Codex Y poder... porque también me gusta cómo hace el texto Por tanto, crear esta gestión de agentes Con sus modelos similar Y que se pueda instalar también a la vez A la vez que me instalo la configuración de Cloud Y también la de Codex Dame un plan Pero quiero reutilizar el mismo sistema»
- **L2 (2026-12-16)** «Me parece bien, actúa con este plan. Además de que añadas mcps como Playwright, Ngram, en Codex. Aquí están estos que son básicos, o Contex 7 alguno básico, pero tres o cuatro básicos que sean útiles, como el de Git, el de Git también debe estar.»
- **L3 Evidencia (docs oficiales, learn.chatgpt.com):** agentes propios en `~/.codex/agents/*.toml` sin flag; hooks en `~/.codex/hooks.json` con `systemMessage` y `hookSpecificOutput.additionalContext`, payload con `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `model`; hooks no gestionados hay que confiarlos con `/hooks`; MCP en `[mcp_servers.<id>]` (`command`, `args`, `env`, `enabled`); AGENTS.md global en `~/.codex/AGENTS.md`. Codex CLI local 0.177.4, `~/.codex/config.toml` con `model = "gpt-6.3-astra"` y sin MCPs. Skills de Codex en `~/.agents/skills` (visto en la máquina, sin doc confirmada): fuera de alcance de esta tarea.
- **Siguiente:** T1.
