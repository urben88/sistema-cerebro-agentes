---
name: delegar-a-codex
description: Delega a Codex diseño de UI, frontend y texto, solo cuando el usuario lo pide ("usa Codex", "con Codex", "que lo diseñe Codex", "disenador", "maquetador", "escritor"). Sin esa petición, lo hacen los agentes de Claude. Backend nunca.
---

# Delegar a Codex (puente Claude → Codex)

Regla de oro: **tú piensas y revisas; Codex diseña o escribe solo si el usuario lo ha pedido en esta tarea**. Si no lo pidió, lo hacen `retocador`, `resolutor` o `redactor`. **Backend nunca va a Codex.** Ninguna delegación sin spec escrita o petición literal del usuario.

## El equipo de Codex

| Agente | Modelo · esfuerzo | Para qué |
|---|---|---|
| `disenador` | `gpt-6.3-astra` · medium | Diseño de UI, layout, sistema visual |
| `maquetador` | `gpt-6.3-astra` · low | Pasar a componentes un diseño ya decidido |
| `escritor` | `gpt-6.3-astra` · low | Textos de interfaz, copy, microcopy |
| `revisor-visual` | `gpt-6.1-terra` · medium | Revisar capturas: contraste, alineado, accesibilidad |
| `explorador-cx` | `gpt-6-luna` · low | Leer el repo barato antes de diseñar |

Los agentes viven en `~/.codex/agents/` (se instalan con el componente `codex`).

## Cómo lanzar

Usa `codex exec` (no interactivo). Opciones reales de `codex exec --help`:

- `-C, --cd <DIR>`: directorio de trabajo (ruta absoluta del proyecto).
- `-s, --sandbox <MODO>`: `read-only` para `explorador-cx`, `revisor-visual` y todo modo PLAN; `workspace-write` solo en EJECUTAR.
- `-o, --output-last-message <FICHERO>`: guarda el mensaje final; léelo en vez de volcar la salida.
- `--ephemeral`: no guarda sesión en disco (opcional).
- El prompt va como argumento o por stdin (`-`).

El encargo pide el subagente por su nombre y lleva:

1. «Lanza el subagente `disenador` para…»
2. **Modo: PLAN** o **Modo: EJECUTAR** (sin orden de ejecutar, todo es solo lectura).
3. La spec o la petición literal del usuario.
4. Un criterio de terminado comprobable.

### Ejemplo (PLAN, solo lectura)

PowerShell:

```powershell
$f = "$env:TEMP\codex-out.md"
codex exec -C "C:\ruta\proyecto" -s read-only -o $f "Lanza el subagente ``disenador`` para proponer el layout de la página de precios. Modo: PLAN. Petición: <texto literal del usuario>. Terminado cuando propongas estructura, componentes y estilos visuales, sin editar nada."
Get-Content $f
```

Bash:

```bash
f=$(mktemp)
codex exec -C "/ruta/proyecto" -s read-only -o "$f" "Lanza el subagente \`disenador\` para proponer el layout de la página de precios. Modo: PLAN. Petición: <texto literal del usuario>. Terminado cuando propongas estructura, componentes y estilos visuales, sin editar nada."
cat "$f"
```

Para EJECUTAR cambia a `-s workspace-write` y `Modo: EJECUTAR`.

## Después

- **Revisa tú** el resultado contra la spec o la petición antes de dárselo al usuario (`git diff`, tests, capturas si hay). Para lo visual, `revisor-visual` en `read-only`.
- Si falta algo, relanza con la corrección concreta; no des por bueno lo no comprobado.
- Resume al usuario: agente y modelo usados, archivos tocados y qué queda.

## Reglas

- Solo diseño de UI, frontend y texto. Backend, datos y seguridad los hacen los agentes de Claude.
- Si `codex` no está en el PATH o falla 2 veces, **avisa al usuario** y lo hacen los agentes de Claude.
- Un proyecto = un `-C` absoluto. Una sola cadena por tarea, sin fanout.
- Cambios de modelo o agente: edita `config/codex/agents/` en el repo `sistema-cerebro-agentes` y reinstala; no toques `~/.codex` a mano.
