# Spec 28 · rtk: menos tokens en la salida de comandos

## Objetivo

Usar siempre [rtk](https://github.com/rtk-ai/rtk) en Claude Code y en Codex. rtk resume la salida de los comandos (git, tests, ls, builds) antes de que la lea el agente, y ahorra entre un 60 y un 90 % de tokens en esas salidas.

Petición del usuario: «Quiero que integres esta herramienta en el sistema del cerebro que la use siempre, para ahorrar muchos tokens. Que a la hora de instalar la herramienta, cuando one install, pues que la automatice directamente en Cloud y en Codex.»

Riesgo: item 5 (instalador).

## Cómo funciona

rtk añade un hook `PreToolUse` sobre Bash que reescribe el comando (`git status` → `rtk git status`). No hace falta que el agente se acuerde: el hook actúa en cada llamada, también en los subagentes. Las herramientas `Read`, `Grep` y `Glob` no pasan por rtk.

## Requisitos

- **S1 · Instalar el programa.** `install` instala rtk si falta:
  - Windows: `winget install --id rtk-ai.rtk --exact --silent`.
  - macOS y Linux: `brew install rtk` o, sin brew, el `install.sh` oficial de rtk-ai/rtk.
  - Comprueba que es el rtk correcto (`rtk init --help` admite `--codex`): existe otro programa con el mismo nombre.
- **S2 · Activarlo en Claude Code.** `rtk init -g --agent claude --auto-patch`: hook en `~/.claude/settings.json`, `~/.claude/RTK.md` y la línea `@RTK.md` en `~/.claude/CLAUDE.md`.
- **S3 · Activarlo en Codex.** Si Codex está instalado: `rtk init -g --codex`: hook en `~/.codex/hooks.json`, `~/.codex/RTK.md` y la referencia en `AGENTS.md`. Codex no admite `--auto-patch`; se lanza sin entrada para que no pregunte.
- **S4 · Orden.** El paso va después de `settings.json` (5b) y de Codex (6b). `settings-merge.mjs` e `instalar-codex.mjs` conservan los hooks ajenos, así que repetir `install` no borra el de rtk.
- **S5 · Desinstalar.** `uninstall` ejecuta `rtk init -g --uninstall` y `rtk init -g --codex --uninstall`. El programa se queda (`winget uninstall rtk-ai.rtk` o `brew uninstall rtk`).
- **S6 · Saltarlo.** Con `SIN_RTK=1`, `install` no instala ni activa rtk.

## Notas

- La telemetría de rtk está apagada por defecto y no se activa.
- rtk escribe en el perfil real del usuario aunque cambies `HOME`. No lo pruebes con el rtk de verdad: usa un `rtk` falso en el `PATH` o `--dry-run`.
- En Windows, `install` enlaza (enlace duro) el rtk de winget en `~/.local/bin`, que ya está en el PATH de todas las sesiones. Sin eso, una sesión lanzada desde una terminal o un VS Code abiertos antes de instalar falla con «rtk: command not found». Tras un `winget upgrade rtk-ai.rtk`, repite `install`.
- rtk respeta las reglas `ask` de Claude: para `git push` no devuelve `allow`, y no reescribe `rm`.
- Tras instalarlo, reinicia Claude Code y Codex. En Codex, confía en el hook nuevo con `/hooks`.
- Para ver el ahorro: `rtk gain`. Para saltarlo en un comando: `rtk bypass <comando>`.
