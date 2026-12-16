#!/usr/bin/env bash
# sistema-cerebro-agentes — desinstalador para macOS y Linux
# Uso: bash uninstall.sh
set -euo pipefail

MARKER_BEGIN='<!-- BEGIN sistema-cerebro-agentes -->'
MARKER_END='<!-- END sistema-cerebro-agentes -->'
BACKUP_ROOT="$HOME/.sistema-cerebro-agentes/backups"
BACKUP_DIR="$BACKUP_ROOT/$(date +%Y%m%d-%H%M%S)-uninstall"

C_OK=""; C_WARN=""; C_NOTE=""; C_OFF=""
if [ -t 1 ]; then
  C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_NOTE=$'\033[90m'; C_OFF=$'\033[0m'
fi
step(){ printf '\n=== %s ===\n' "$1"; }
ok(){   printf '  %s[OK]%s   %s\n' "$C_OK" "$C_OFF" "$1"; }
warn(){ printf '  %s[!]%s    %s\n' "$C_WARN" "$C_OFF" "$1"; }
note(){ printf '  %s[info] %s%s\n' "$C_NOTE" "$1" "$C_OFF"; }

backup_item(){
  local path="$1"
  [ -e "$path" ] || return 0
  mkdir -p "$BACKUP_DIR"
  local name
  name="$(printf '%s' "$path" | sed 's|[/:\\ ]|_|g')"
  cp -R "$path" "$BACKUP_DIR/$name"
  note "backup: $path"
}

step 'Desinstalando sistema-cerebro-agentes'

# 1. MCP en Claude Code
if claude mcp remove opencode --scope user >/dev/null 2>&1; then
  ok 'MCP opencode eliminado de Claude Code'
else
  warn 'El MCP opencode no estaba registrado (o no se pudo eliminar)'
fi

# 1b. Servidor y lanzador
SYSTEM_DIR="$HOME/.sistema-cerebro-agentes"
if [ -f "$SYSTEM_DIR/servidor.sh" ]; then
  bash "$SYSTEM_DIR/servidor.sh" --stop >/dev/null 2>&1 || true
  ok 'Servidor V1 detenido'
fi
for f in launcher.sh servidor.sh; do
  p="$SYSTEM_DIR/$f"
  if [ -e "$p" ]; then backup_item "$p"; rm -f "$p"; ok "Eliminado: $p"; fi
done

# 2. Bloque gestionado en CLAUDE.md
CLAUDE_MD="$HOME/.claude/CLAUDE.md"
if [ -f "$CLAUDE_MD" ] && grep -qF "$MARKER_BEGIN" "$CLAUDE_MD"; then
  backup_item "$CLAUDE_MD"
  tmp="$(mktemp)"
  awk -v begin="$MARKER_BEGIN" -v end="$MARKER_END" '
    $0 == begin { skip = 1; next }
    $0 == end { skip = 0; next }
    !skip { print }
  ' "$CLAUDE_MD" > "$tmp"
  mv "$tmp" "$CLAUDE_MD"
  ok 'Bloque gestionado quitado de CLAUDE.md'
else
  warn 'No había bloque gestionado en CLAUDE.md'
fi

# 3. Skills
for skill in delegar-a-opencode delegar-a-codex; do
  SKILL_DST="$HOME/.claude/skills/$skill"
  if [ -e "$SKILL_DST" ]; then
    backup_item "$SKILL_DST"
    rm -rf "$SKILL_DST"
    ok "Skill eliminada: $SKILL_DST"
  else
    warn "La skill $skill no estaba instalada"
  fi
done

# 3-ponytail. Plugin ponytail (spec 29) y su marketplace, en Claude Code y Codex.
# Va antes de 3-codex: Codex guarda su marketplace dentro de nuestro bloque de config.toml.
if command -v claude >/dev/null 2>&1; then
  if claude plugin uninstall ponytail@ponytail >/dev/null 2>&1; then ok 'Plugin ponytail retirado de Claude Code'; fi
  claude plugin marketplace remove ponytail >/dev/null 2>&1 || true
fi
if command -v codex >/dev/null 2>&1; then
  if codex plugin remove ponytail@ponytail </dev/null >/dev/null 2>&1; then ok 'Plugin ponytail retirado de Codex'; fi
  codex plugin marketplace remove ponytail </dev/null >/dev/null 2>&1 || true
fi

# 3-codex. Codex: bloques gestionados de config.toml y AGENTS.md, hooks propios de hooks.json y los 5 agentes
# (lo tuyo se conserva). Usa el mismo script que install, con copia de seguridad.
CODEX_HOME_DIR="${CODEX_HOME:-$HOME/.codex}"
CODEX_SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/config/codex/instalar-codex.mjs"
if [ -d "$CODEX_HOME_DIR" ]; then
  if CX_OUT="$(node "$CODEX_SCRIPT" desinstalar --codex-home "$CODEX_HOME_DIR" --hooks-dir "$HOME/.sistema-cerebro-agentes/hooks" --backup-dir "$BACKUP_DIR" 2>&1)"; then
    while IFS= read -r l; do
      case "$l" in aviso:\ *) warn "${l#aviso: }" ;; ok:\ *) ok "${l#ok: }" ;; ?*) note "$l" ;; esac
    done <<< "$CX_OUT"
  else
    warn "No se pudo limpiar Codex en $CODEX_HOME_DIR (revisa ~/.codex a mano): $(printf '%s' "$CX_OUT" | tail -n 1)"
  fi
fi

# 3-rtk. rtk (spec 28): quita su hook, RTK.md y el @RTK.md de Claude Code y Codex; el programa se queda.
if command -v rtk >/dev/null 2>&1; then
  if rtk init -g --uninstall </dev/null >/dev/null 2>&1; then ok 'rtk retirado de Claude Code'; else warn 'No se pudo retirar rtk de Claude Code (rtk init -g --uninstall)'; fi
  if [ -d "$CODEX_HOME_DIR" ]; then
    if rtk init -g --codex --uninstall </dev/null >/dev/null 2>&1; then ok 'rtk retirado de Codex'; else warn 'No se pudo retirar rtk de Codex (rtk init -g --codex --uninstall)'; fi
  fi
  note 'El programa rtk se conserva: "brew uninstall rtk" (o borra ~/.local/bin/rtk) si quieres quitarlo.'
fi

# 3a. Comandos /odd:* (solo la carpeta odd; los comandos del usuario se conservan)
ODD_CMD="$HOME/.claude/commands/odd"
if [ -e "$ODD_CMD" ]; then backup_item "$ODD_CMD"; rm -rf "$ODD_CMD"; ok "Eliminado: $ODD_CMD"; fi

# 3b. Agente cerebro
AGENT_DST="$HOME/.claude/agents/cerebro.md"
if [ -e "$AGENT_DST" ]; then
  backup_item "$AGENT_DST"
  rm -f "$AGENT_DST"
  ok "Eliminado: $AGENT_DST"
else
  warn 'El agente cerebro no estaba instalado'
fi

# 3c. Subagentes de Claude
for name in subdirector.md explorador.md redactor.md analista.md arquitecto.md adaptador-mcps.md planificador.md resolutor.md ayudante.md retocador.md consultor.md; do
  p="$HOME/.claude/agents/$name"
  if [ -e "$p" ]; then backup_item "$p"; rm -f "$p"; ok "Eliminado: $p"; fi
done

# 3d. Hub, hooks y MCP de triaje
if [ -f "$SYSTEM_DIR/hub.sh" ]; then
  bash "$SYSTEM_DIR/hub.sh" --stop >/dev/null 2>&1 || true
fi
for f in hub.ps1 hub.sh hub hooks mcp mods codex; do
  p="$SYSTEM_DIR/$f"
  if [ -e "$p" ]; then backup_item "$p"; rm -rf "$p"; ok "Eliminado: $p"; fi
done

# 3e. Docker y autoarranque
COMPOSE="$SYSTEM_DIR/docker/docker-compose.yml"
if [ -f "$COMPOSE" ] && command -v docker >/dev/null 2>&1; then
  docker compose -f "$COMPOSE" down >/dev/null 2>&1 || true
  ok 'Contenedores del hub detenidos (la memoria de hub-data se conserva)'
fi
if [ -d "$SYSTEM_DIR/docker" ]; then
  backup_item "$SYSTEM_DIR/docker"
  rm -rf "$SYSTEM_DIR/docker"
  ok "Eliminado: $SYSTEM_DIR/docker"
fi
rm -f "$HOME/.config/autostart/cerebro-hub.desktop" 2>/dev/null || true

# 3f. Hooks y statusLine del sistema en settings.json (el resto se conserva)
SETTINGS="$HOME/.claude/settings.json"
if [ -f "$SETTINGS" ]; then
  backup_item "$SETTINGS"
  node -e '
    const fs = require("fs"); const p = process.argv[1];
    let s = {}; try { s = JSON.parse(fs.readFileSync(p, "utf8")) } catch {}
    if (s.hooks) {
      for (const ev of Object.keys(s.hooks)) {
        const arr = s.hooks[ev];
        if (Array.isArray(arr)) {
          s.hooks[ev] = arr.filter(g => !(g && Array.isArray(g.hooks) && g.hooks.some(h => String(h.command || "").includes("sistema-cerebro-agentes"))));
          if (!s.hooks[ev].length) delete s.hooks[ev];
        }
      }
      if (!Object.keys(s.hooks).length) delete s.hooks;
    }
    if (s.statusLine && typeof s.statusLine.command === "string" && (/estado-linea.mjs|hud.(mjs|cmd)/.test(s.statusLine.command)||(s.statusLine.command.trim()==="ccstatusline"&&(()=>{try{return fs.readFileSync(require("path").join(require("os").homedir(),".config","ccstatusline","settings.json"),"utf8").includes("sistema-cerebro")}catch{return false}})()))) delete s.statusLine;
    if (s.env && typeof s.env.CLAUDE_CODE_PLUGIN_DIRS === "string") {
      const pt = require("path");
      const ps = s.env.CLAUDE_CODE_PLUGIN_DIRS.split(pt.delimiter).filter(x => x && !x.toLowerCase().includes("mesa-de-trabajo"));
      if (ps.length) s.env.CLAUDE_CODE_PLUGIN_DIRS = ps.join(pt.delimiter);
      else delete s.env.CLAUDE_CODE_PLUGIN_DIRS;
      if (s.env && !Object.keys(s.env).length) delete s.env;
    }
    fs.writeFileSync(p, JSON.stringify(s, null, 2) + "\n");
  ' "$SETTINGS" || warn 'No se pudo limpiar settings.json'
  ok 'Hooks y barra de estado del sistema retirados de settings.json'
fi

for f in cerebro cerebro-parar; do
  p="$HOME/.local/bin/$f"
  if [ -e "$p" ]; then
    backup_item "$p"
    rm -f "$p"
    ok "Eliminado: $p"
  fi
done

# 4. Agentes de OpenCode
AGENTS_DST="$HOME/.config/opencode/agents"
for name in implementador.md revisor.md testeador.md constructor.md cerebro-oc.md debugger.md explorador-ds.md redactor-ds.md planificador.md local.md; do
  p="$AGENTS_DST/$name"
  if [ -f "$p" ]; then
    backup_item "$p"
    rm -f "$p"
    ok "Eliminado: $p"
  fi
done

printf '\nDesinstalación completada. Copias en: %s\n' "$BACKUP_DIR"
note 'Gentle AI es una herramienta externa y no se desinstala aquí: usa "gentle-ai uninstall" si quieres quitarlo.'
note 'Los permisos prudentes de ~/.claude/settings.json se conservan (quítalos a mano si no los quieres).'
