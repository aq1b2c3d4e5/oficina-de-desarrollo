# Plan: Chat de tareas en la oficina 3D

## Objetivo
Un chat dentro de la oficina 3D donde el usuario escribe tareas (por ejemplo, "quiero crear una app web que transforme Word/Excel de preguntas a XML"). Un coordinador de Claude Code las recibe y las reparte entre explorer, arquitecto, programador y vigilador según CLAUDE.md y las skills. Mientras tanto, la oficina 3D muestra a cada agente trabajando, porque los hooks ya registran todo.

## Decisiones clave
- **El servidor lanza Claude Code en modo headless** con `claude -p`. Así se usan la cuenta del usuario, CLAUDE.md, los agentes, las skills y los hooks existentes, sin API key.
  - Ejecutable: `process.env.CLAUDE_BIN` → `%USERPROFILE%\.local\bin\claude.exe` (si existe) → `claude`. Ya verificado: versión 2.1.322.
- **El coordinador corre en Sonnet** (`--model sonnet`, configurable con `OFICINA_MODELO`). Lo difícil se lo pasa al `arquitecto` (Opus), así se ahorran tokens.
- **Conversación continua** con `--resume <session_id>`: el usuario puede responder "aprobado" o "dale" a un plan y el coordinador sigue con el mismo contexto.
- **Permisos:** `--permission-mode acceptEdits` (configurable con `OFICINA_PERMISOS`). Los comandos Bash permitidos están en `.claude/settings.json`. `AskUserQuestion` se desactiva porque en headless no hay quién responda: las preguntas van como texto en el chat.
- **Seguridad:** este servidor puede ejecutar a Claude con permisos de escritura, así que:
  - escucha **solo en `127.0.0.1`**;
  - todo POST exige el header `X-Oficina: 1` (bloquea pedidos desde otras webs, porque fuerza un preflight CORS que no se responde);
  - el body tiene un límite de 20 KB.
- **Formato del stream** (verificado con `--output-format stream-json --verbose`), una línea JSON por evento:
  - `{"type":"system","subtype":"init","session_id":...}`
  - `{"type":"assistant","message":{"content":[{type:"text",text}|{type:"tool_use",name,input}]},"parent_tool_use_id":null|"..."}`
  - `{"type":"user",...}` (resultados de herramientas, se ignoran)
  - `{"type":"result","subtype":"success"|...,"is_error":bool,"result":"...","total_cost_usd":n,"usage":{...},"session_id":...}`
  - Otras líneas (por ejemplo `rate_limit_event`) se ignoran.

## Estructura
```
oficina-3d/chat.js              lógica del chat (nuevo)
oficina-3d/server.js            agregar rutas /api/chat* y bind a 127.0.0.1
oficina-3d/public/index.html    panel de chat
```
El historial se guarda en `.claude/vigilancia/chat.json`.

## Tareas para el programador

### 1. `oficina-3d/chat.js` (módulo CommonJS)
Exporta `crearChat({ raiz })` y devuelve `{ obtener(desde), enviar(texto), detener(), nueva() }`.
- **Estado** `{ sesionId, mensajes: [] }` cargado y guardado (con escritura atómica: tmp + rename) en `<raiz>/.claude/vigilancia/chat.json`; `ocupado` solo en memoria.
- **Mensaje:** `{ id (incremental), rol: "usuario"|"coordinador"|"evento"|"sistema", texto, fecha, agente? }`.
- **`enviar(texto)`:** si `ocupado`, devuelve `{ error: "ocupado" }`. Si no, agrega el mensaje del usuario y lanza `spawn(BIN, args, { cwd: raiz, windowsHide: true, stdio: ["ignore","pipe","pipe"] })` con:
  ```
  -p <texto> --output-format stream-json --verbose --model <OFICINA_MODELO||sonnet>
  --permission-mode <OFICINA_PERMISOS||acceptEdits> --disallowedTools AskUserQuestion
  --append-system-prompt <PROMPT_CHAT>  [--resume <sesionId> si existe]
  ```
- **`PROMPT_CHAT`:**
  > Estás recibiendo tareas desde el chat de la oficina de desarrollo 3D. Sos el coordinador: seguí CLAUDE.md y usá las skills de la oficina (planificar, implementar, flujo-completo, depurar, explorar, revisar) para repartir el trabajo entre los agentes. Los proyectos nuevos van en `proyectos/<nombre-en-kebab-case>/`. Respondé en español, breve y claro. No podés hacer preguntas interactivas: si necesitás datos o aprobación, escribí las preguntas al final de tu respuesta y terminá el turno; el usuario contestará en el chat. Cuando un plan esté listo, mostralo resumido y pedí aprobación antes de implementar.
- **Parseo de stdout** (con buffer de líneas, porque un chunk puede cortar una línea a la mitad):
  - `system/init` → guardar `sesionId`.
  - `assistant` **con `parent_tool_use_id` null** (solo el coordinador; los subagentes ya se ven en 3D):
    - bloque `text` no vacío → mensaje `coordinador`;
    - `tool_use` con `name` `Task` o `Agent` → `evento` "🧭 Delega en **{subagent_type}**: {description}" con `agente: subagent_type`;
    - `tool_use` `Skill` → `evento` "📘 Usa la skill /{input.skill}";
    - `Write`/`Edit` → `evento` "✏️ {nombre de archivo}";
    - `Bash` → `evento` "⚙️ {command recortado a 80}";
    - el resto se ignora.
  - `result` → `sistema` "✓ Listo · {segundos}s · ${total_cost_usd con 3 decimales}" o, si `is_error`, "⚠ Error: {result o subtype}".
- **Al cerrar el proceso:**
  - `ocupado = false`;
  - si no hubo `result` y no fue detenido, agregar `sistema` "⚠ El proceso terminó con código N" + las últimas 5 líneas de stderr;
  - si el stderr indica que no se encontró la sesión (`/no conversation found|session.*not found/i`) y se había usado `--resume`, limpiar `sesionId` y reintentar **una vez** sin resume (sin duplicar el mensaje del usuario).
  - Error de spawn (`ENOENT`) → `sistema` "No se encontró el ejecutable de Claude Code. Definí CLAUDE_BIN."
- **`detener()`:** en Windows `taskkill /pid <pid> /T /F` (para matar el árbol de procesos); en otros, `child.kill()`. Agregar `sistema` "⏹ Detenido por el usuario".
- **`nueva()`:** si está ocupado, devuelve el error. Si no, archiva el chat actual en `chat-<fecha ISO sin ':'>.json` (si tiene mensajes) y lo resetea.
- **`obtener(desde=0)`** → `{ sesionId, ocupado, total, mensajes: mensajes.filter(m => m.id > desde) }`.
- Guardar el estado después de cada mensaje (con debounce de 300 ms) y siempre al cerrar el proceso.

### 2. `oficina-3d/server.js`
- `listen(PORT, "127.0.0.1")`.
- Rutas:
  - `GET /api/chat?desde=N`
  - `POST /api/chat` con `{texto}` (string de 1 a 8000 caracteres; si no, 400; si está ocupado, 409)
  - `POST /api/chat/detener`
  - `POST /api/chat/nueva`
- Todo POST sin `X-Oficina: 1` → 403. Body JSON > 20 KB → 413.
- Al hacer Ctrl+C (SIGINT), detener el proceso hijo si hay uno.
- Reemplazar `url.parse` por `new URL(req.url, "http://localhost")`.
- Mantener el export de `construirEstado` y `extraerInconvenientes`, y que el server arranque solo si `require.main === module`.

### 3. `oficina-3d/public/index.html`: panel de chat
- Botón **💬 Tareas** en la barra superior (antes de Pizarra), con un punto/badge si hay mensajes nuevos sin leer.
- **Panel izquierdo** (420px, 100% en celular, mismo estilo oscuro translúcido que Entregas, que está a la derecha; los dos pueden estar abiertos a la vez):
  - Cabecera: "💬 Chat de tareas", estado ("● Coordinador trabajando…" animado / "Listo"), botones **⏹ Detener** (solo si está ocupado) y **🆕 Nueva**.
  - Lista de mensajes:
    - usuario: burbuja a la derecha (color de acento);
    - coordinador: burbuja a la izquierda con markdown simple: escapar primero y después aplicar `#`/`##`/`###`, `**negrita**`, `` `código` ``, bloques de código con triple backtick, listas `-`/`1.` y tablas markdown simples (o dejarlas en `pre`);
    - evento: píldora chica centrada con borde del color del agente si `agente` es de la oficina;
    - sistema: texto chico atenuado.
  - Autoscroll al fondo solo si el usuario ya estaba abajo.
  - Mientras está ocupado, mostrar un indicador de "escribiendo…" (tres puntitos) al final.
  - Si no hay mensajes, mostrar una bienvenida y 3 chips de ejemplo que llenan el input:
    - "Quiero crear una aplicación web que transforme archivos Word o Excel de preguntas a XML"
    - "Explicame qué hay en este proyecto"
    - "Revisá la calidad del último cambio"
  - Input: textarea autoexpandible (máximo 6 líneas). Enter envía y Shift+Enter hace salto de línea. Botón ➤. Se deshabilita mientras está ocupado, con el placeholder "Esperá a que el coordinador termine…".
- **Datos:**
  - `fetch` con header `X-Oficina: 1` en los POST.
  - Polling incremental `GET /api/chat?desde=<últimoId>` cada 1 s si está ocupado o el panel está abierto, y cada 4 s si no.
  - Si `total` < últimoId (hubo "nueva"), recargar desde 0.
  - Si el POST da 409, mostrar un toast "El coordinador sigue trabajando".
  - En modo demo o sin conexión, el panel muestra "El chat necesita el servidor real (abrí la oficina con abrir-oficina.cmd)" y el input queda deshabilitado.
  - "Nueva" pide confirmación con `confirm()`.

**Terminado cuando:**
- `node --check` pasa en los 3 archivos (el módulo del HTML extraído a un .mjs temporal).
- Con un `CLAUDE_BIN` falso (un script node en el scratchpad que imprime líneas stream-json de ejemplo, incluida una con `parent_tool_use_id` no nulo, un `Task`, texto y un `result`), el flujo enviar → mensajes → listo funciona por curl.
- Los POST sin header dan 403.
- `detener` mata el proceso falso.
- **No** ejecutar el claude real en las pruebas.

## Riesgos
- Que los permisos en headless bloqueen comandos necesarios: el coordinador lo informa en el chat y se amplía la lista en `.claude/settings.json`.
- Tareas largas: el proceso puede durar muchos minutos. No se pone timeout; está el botón Detener.
