# Plan: Oficina virtual 3D de los agentes

## Objetivo
Una página local que muestra en 3D a los 4 agentes (explorer, arquitecto, programador, vigilador) en sus escritorios, en vivo, con:
- un indicador de estado sobre cada agente (trabajando / libre),
- una pizarra 3D con las tareas en tres columnas: **En proceso → Ejecutando → Finalizada**,
- un botón **Entregas** que abre un panel con las tareas terminadas: descripción, resultado, inconvenientes, tokens y duración.

## Decisiones clave
- **App local, sin dependencias npm.** Node `http` sirve el HTML y una API; el cliente usa Three.js desde CDN con importmap (`three@0.160.0`, jsdelivr). Motivo: el navegador no puede leer `.claude/vigilancia/registro.jsonl` directamente.
- **La fuente de verdad es el registro de eventos** (`registro.jsonl`). El hook solo agrega eventos crudos y el servidor los reproduce para armar el estado. Así el hook queda simple y nunca falla.
- **Correlación de eventos:**
  - `PreToolUse` (Agent/Task) → tarea nueva en **En proceso** (`id = tool_use_id`, o `fecha+agente` si falta).
  - `SubagentStart` (agent_type, agent_id) → la tarea más vieja en "En proceso" del mismo agent_type pasa a **Ejecutando** y guarda `agent_id`.
  - `SubagentStop` (agent_id, agent_type) → la tarea con ese agent_id (o si no, la más vieja abierta del mismo agent_type, esté en proceso o ejecutando) pasa a **Finalizada**, con tokens y resultado.
- **Inconvenientes** se extraen del texto final del agente en el servidor (ver tarea 2).
- **Modo demo** en el cliente (simula eventos) para que la oficina se vea viva aunque el registro esté vacío.

## Estructura
```
.claude/hooks/vigilancia.js     (modificar)
oficina-3d/
  server.js                     servidor HTTP + API /api/estado
  public/index.html             escena 3D + UI (un solo archivo: HTML+CSS+JS module)
abrir-oficina.cmd               doble clic en Windows: arranca el server y abre el navegador
.claude/skills/oficina/SKILL.md skill /oficina para levantarla desde Claude Code
```

## Tareas para el programador

### 1. Ampliar `.claude/hooks/vigilancia.js`
Mantené todo lo actual (incluido "nunca bloquea, siempre exit 0"). Agregá:
- En `PreToolUse`: `ev.tool_use_id = d.tool_use_id || null` y `ev.prompt = (i.prompt || "").slice(0, 600)`.
- En `SubagentStop`: `ev.resultado = (d.last_assistant_message || ultimoTextoAsistente(d.agent_transcript_path) || "").slice(0, 6000)`.
- La función `ultimoTextoAsistente(ruta)` recorre el JSONL del transcript y devuelve el texto del último mensaje con `message.role === "assistant"` que tenga contenido de texto (`message.content` puede ser un string o un array de bloques `{type:"text", text}`; concatená los bloques de texto). Si algo falla, devuelve `null`.
- Para no leer dos veces el archivo, se puede hacer una sola pasada que sume tokens y guarde el último texto.

**Terminado cuando:** con un transcript de prueba, `SubagentStop` registra `tokens` y `resultado`, y con stdin basura sale 0.

### 2. `oficina-3d/server.js`
- Node puro (`http`, `fs`, `path`, `url`). Puerto `process.env.PORT || 4321`. Sirve `public/index.html` en `/`.
- Raíz del proyecto = `path.resolve(__dirname, "..")`; registro = `<raíz>/.claude/vigilancia/registro.jsonl` (si no existe → estado vacío).
- `GET /api/estado` → JSON:
  ```js
  {
    generado: ISOString,
    agentes: { explorer:{estado:"trabajando"|"libre", tareaActual:string|null}, arquitecto:{...}, programador:{...}, vigilador:{...} },
    tareas: [ { id, agente, titulo, descripcion, estado:"en_proceso"|"ejecutando"|"finalizada",
                creada, iniciada, finalizada, duracionSeg, tokens:{input,output,cache_read,cache_write}|null,
                resultado, inconvenientes:[string], conInconvenientes:boolean } ]
  }
  ```
  - `titulo` = `description` del PreToolUse; `descripcion` = `prompt` (600 caracteres).
  - Los agentes que no son de la oficina (general-purpose, Explore, Plan, etc.) se incluyen en `tareas`, pero no en `agentes`.
  - Un agente está "trabajando" si tiene una tarea en `ejecutando` o `en_proceso`; `tareaActual` es el título de la más reciente.
  - Tareas abiertas hace más de 2 horas sin cierre → se marcan finalizada con el inconveniente "Sin cierre registrado (posible interrupción)".
- **`extraerInconvenientes(texto)`**:
  1. Buscar secciones cuyo encabezado (línea con `#`, `**...**` o `N.`) contenga `pendiente|problema|inconveniente|error|duda|riesgo|observaci` (sin distinguir mayúsculas) y tomar sus líneas de contenido hasta el próximo encabezado. Descartar las vacías o que digan "ninguno/ninguna/no hay/n/a/-".
  2. Además, sumar líneas sueltas que contengan `❌`, `⚠️`, `falló`, `fallo`, `failed`, `error:` o `rechazado` (sin duplicar).
  3. Máximo 8 ítems de 300 caracteres cada uno.
- Cabeceras `Cache-Control: no-store`. 404 para el resto. Loguear en consola `Oficina 3D en http://localhost:PUERTO`.
- Exportar `construirEstado(lineas)` y `extraerInconvenientes` (`module.exports`) y arrancar el server solo si `require.main === module`, para poder probarlo.

**Terminado cuando:** `node oficina-3d/server.js` responde `/api/estado` con un registro vacío y con uno de ejemplo.

### 3. `oficina-3d/public/index.html` (escena + UI)
Un solo archivo. `<script type="importmap">` con `three` → `https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js` y `three/addons/` → `https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/`. Usá `OrbitControls` y `CSS2DRenderer`.

**Escena:**
- Habitación: piso (madera clara), 2 paredes (fondo e izquierda), luz ambiente + direccional con sombras suaves, `scene.background` gris azulado oscuro. Ventana decorativa opcional.
- 4 puestos en semicírculo frente a la pizarra: escritorio (caja), monitor (pantalla con material emisivo), silla simple y un **personaje low-poly** por agente: cuerpo cápsula/cilindro + cabeza esfera + dos brazos (cajas finas), con estos colores: explorer `#4FC3F7` (Haiku), arquitecto `#AB47BC` (Opus), programador `#66BB6A` (Sonnet), vigilador `#FFA726` (Sonnet).
- El vigilador tiene un puesto, pero **cuando trabaja camina despacio** en un circuito entre los otros escritorios (interpolación sobre waypoints) y mira hacia el escritorio más cercano.
- **Indicador de estado** sobre la cabeza: esfera chica emisiva, verde pulsante (`#2ECC71`) si trabaja y gris (`#7F8C8D`) si está libre. Además una etiqueta CSS2D con el nombre, el modelo y el estado ("● Trabajando: <tareaActual recortada a 40>" / "○ Libre").
- **Animación al trabajar:** el monitor brilla (emissiveIntensity alta, color del agente), los brazos "tipean" (oscilación rápida), el cuerpo se mueve levemente y aparecen partículas o "líneas de código" subiendo desde el monitor. **Libre:** monitor tenue, el personaje respira lento.
- **Pizarra 3D** en la pared del fondo: marco + plano con `CanvasTexture` de 2048×1024, que se redibuja cuando cambian los datos. Dibujar el título "Tablero de tareas" y tres columnas con encabezados de color: **En proceso** (amarillo), **Ejecutando** (azul), **Finalizada** (verde). Cada tarea es una tarjeta (post-it) con el color del agente como franja, el nombre del agente, el título recortado y, si `conInconvenientes`, un "⚠". Cada columna muestra las más recientes primero; en Finalizada, las últimas 6 y un "+N más". Hacé `texture.needsUpdate = true` después de dibujar.
- Clic en la pizarra (raycaster) → la cámara se acerca a la pizarra con una animación (lerp). El botón "Vista general" la devuelve.

**UI (overlay HTML, estilo moderno oscuro, translúcido):**
- Barra superior: título "Oficina de desarrollo", un chip por agente con punto de estado, un contador "X en proceso · Y ejecutando · Z finalizadas", los botones **📋 Pizarra** (acercar la cámara), **🏠 Vista general** y **📦 Entregas** (destacado), y un indicador "en vivo" / "demo" / "sin conexión".
- **Panel Entregas** (modal lateral derecho, ancho 460px, 100% en celular):
  - Filtros: Todas / Con inconvenientes / por agente (select) y una búsqueda de texto.
  - Lista de tareas finalizadas, de la más nueva a la más vieja: agente (color), título, fecha/hora, duración, tokens totales y la insignia "⚠ Con inconvenientes" o "✓ Sin inconvenientes".
  - Al hacer clic se expande: **Descripción de la tarea** (prompt), **Resultado** (texto con `white-space: pre-wrap`, máximo 400px de alto con scroll), **Inconvenientes** (lista o "Ninguno registrado") y el **detalle de tokens**.
  - Botón para cerrar y tecla Esc.
- Si `/api/estado` falla o está vacío: banner "Todavía no hay actividad registrada" con el botón **"Ver demo"**.

**Datos:**
- Polling de `/api/estado` cada 2 segundos. Solo se redibuja la pizarra y el panel si cambió el JSON (comparar el string).
- **Modo demo** (`?demo=1` o el botón): un generador local crea tareas de ejemplo realistas en español para los 4 agentes ("Mapear estructura del proyecto", "Diseñar API de usuarios", "Implementar endpoints CRUD", "Revisar cumplimiento del plan"…) que avanzan En proceso → Ejecutando → Finalizada cada pocos segundos. Algunas con inconvenientes y resultados en markdown simple. Usa la misma forma de datos que la API.
- Responsive: `resize` del renderer y del CSS2DRenderer; `devicePixelRatio` con tope de 2.

**Terminado cuando:** abre sin errores de consola, se ven los 4 personajes y la pizarra con sus columnas, el demo mueve tareas entre columnas y prende y apaga los indicadores, y Entregas lista y expande las tareas.

### 4. `abrir-oficina.cmd` (raíz del proyecto)
```bat
@echo off
cd /d "%~dp0"
start "" http://localhost:4321
node oficina-3d\server.js
```

### 5. `.claude/skills/oficina/SKILL.md`
Skill `oficina`: "Abrir la oficina virtual 3D de los agentes". Pasos: levantar `node oficina-3d/server.js` en segundo plano (si el puerto 4321 ya responde, no hacer nada) y darle al usuario el enlace http://localhost:4321 (o `?demo=1` para la demo).

## Riesgos y pruebas
- Que no existan `SubagentStart` o `tool_use_id` en esta versión de Claude Code → la correlación por agent_type cubre ese caso (las tareas pasan directo de En proceso a Finalizada).
- Probar `construirEstado` con un registro de ejemplo que tenga: una tarea completa (pre/start/stop), una sin start, una abierta y una con resultado con sección "Pendientes o problemas".
- Que el texto del canvas desborde → recortar con elipsis según el ancho medido (`measureText`).
