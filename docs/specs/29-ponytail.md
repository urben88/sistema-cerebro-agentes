# Spec 29 · Ponytail: el cambio más pequeño, también en los subagentes

## Objetivo

Instalar [ponytail](https://github.com/DietrichGebert/ponytail) como plugin global de Claude Code y Codex, activo por defecto y usado también por los subagentes. Ponytail hace que el agente escriba solo el código que la tarea necesita: primero reutilizar, luego la librería estándar, luego una línea y, si no, el mínimo. Nunca recorta validación, errores, seguridad ni lo que pidió el usuario.

Petición del usuario: «Además quiero que integres también esta skill de forma global y que la utilice por dentro el agente. […] quiero también instalarla como un skill global y poder usarla de manera por defecto.» Decisión: «el plugin entero».

Riesgo: item 5 (instalador).

## Requisitos

- **S1 · Claude Code.** `install` añade el marketplace fijado a la versión (`DietrichGebert/ponytail#v5.4.0`) e instala `ponytail@ponytail --config ledger=false`. Va en el paso 5b, junto a claude-hud.
- **S2 · Codex.** Si Codex está instalado: `codex plugin marketplace add DietrichGebert/ponytail@v5.4.0` y `codex plugin add ponytail@ponytail`. Hay que confiar sus hooks con `/hooks`.
- **S3 · Subagentes.** En Claude, el hook `SubagentStart` del plugin pone las reglas en cada subagente (los nuestros incluidos). En Codex, `config/codex/AGENTS.md` pide pasarlas en cada encargo.
- **S4 · Convivencia con ODD.** El bloque de `config/claude/CLAUDE.md` dice que, si chocan, manda ODD (el test va primero) y que la línea final de ponytail y el `Risk:` van juntos en una.
- **S5 · Ruido.** El tablero de tareas (`ledger`) se apaga. El mapa del repo se queda: son unos 2000 caracteres y sirve para reutilizar antes de escribir (`PONYTAIL_MAP=0` lo quita).
- **S6 · Desinstalar y saltar.** `uninstall` quita el plugin y el marketplace de los dos, antes de limpiar Codex: Codex guarda su marketplace dentro de nuestro bloque de `config.toml`. `SIN_PONYTAIL=1` hace que `install` lo salte.

## Uso

- Por defecto está en `full`. Cambia de nivel con `/ponytail lite|full|ultra`, o apágalo con «stop ponytail».
- Otros comandos: `/ponytail-review`, `/ponytail-audit`, `/ponytail-debt` (atajos pendientes), `/ponytail-gain` y `/ponytail-help`.
- Para subir de versión: cambia `VersionPonytail` / `VERSION_PONYTAIL`, ejecuta `uninstall` y luego `install`. Un marketplace ya añadido no cambia de versión solo.
