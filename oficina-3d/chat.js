// Chat de tareas: lanza Claude Code en modo headless (claude -p) y guarda el historial.
// CLAUDE_BIN puede apuntar a un .js (se ejecuta con node) o a un ejecutable/.cmd.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const PROMPT_CHAT =
  "Estás recibiendo tareas desde el chat de la oficina de desarrollo 3D. Sos el coordinador: seguí CLAUDE.md y usá las skills de la oficina (planificar, implementar, flujo-completo, depurar, explorar, revisar) para repartir el trabajo entre los agentes. Si el usuario indica una ruta (p. ej. C:\Users\...\mi-proyecto), creá el proyecto ahí; si no, en `C:\Users\Emartinez\Desktop\proyectos\<nombre-en-kebab-case>/`. Los agentes pueden instalar programas y dependencias (winget, npm, pip) y ejecutar comandos sin pedir permiso; avisá qué instalaron. Respondé en español, breve y claro. No podés hacer preguntas interactivas: si necesitás datos o aprobación, escribí las preguntas al final de tu respuesta y terminá el turno; el usuario contestará en el chat. Cuando un plan esté listo, mostralo resumido y pedí aprobación antes de implementar.";

function resolverBin() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  if (process.env.USERPROFILE) {
    const p = path.join(process.env.USERPROFILE, ".local", "bin", "claude.exe");
    if (fs.existsSync(p)) return p;
  }
  return "claude";
}

function crearChat({ raiz }) {
  const dir = path.join(raiz, ".claude", "vigilancia");
  const archivo = path.join(dir, "chat.json");
  let estado = { sesionId: null, mensajes: [] };
  let ocupado = false;
  let hijo = null;
  let detenido = false;
  let timerGuardar = null;

  try {
    const e = JSON.parse(fs.readFileSync(archivo, "utf8"));
    if (e && Array.isArray(e.mensajes)) estado = { sesionId: e.sesionId || null, mensajes: e.mensajes };
  } catch { /* sin historial */ }

  let ultimoId = estado.mensajes.reduce((m, x) => Math.max(m, x.id || 0), 0);

  function guardarYa() {
    clearTimeout(timerGuardar);
    timerGuardar = null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = archivo + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(estado));
      fs.renameSync(tmp, archivo);
    } catch (e) { console.error("No se pudo guardar el chat:", e.message); }
  }
  function guardar() {
    if (timerGuardar) return;
    timerGuardar = setTimeout(guardarYa, 300);
  }

  function agregar(rol, texto, agente) {
    const m = { id: ++ultimoId, rol, texto, fecha: new Date().toISOString() };
    if (agente) m.agente = agente;
    estado.mensajes.push(m);
    guardar();
    return m;
  }

  function recortar(s, n) {
    s = String(s || "").replace(/\s+/g, " ").trim();
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  function procesarLinea(linea, ctx) {
    linea = linea.trim();
    if (!linea) return;
    let ev;
    try { ev = JSON.parse(linea); } catch { return; }
    if (!ev || typeof ev !== "object") return;
    if (ev.type === "system" && ev.subtype === "init" && ev.session_id) {
      estado.sesionId = ev.session_id;
      guardar();
    } else if (ev.type === "assistant" && !ev.parent_tool_use_id) {
      const bloques = (ev.message && ev.message.content) || [];
      if (!Array.isArray(bloques)) return;
      for (const b of bloques) {
        if (!b) continue;
        if (b.type === "text" && b.text && b.text.trim()) {
          agregar("coordinador", b.text.trim());
        } else if (b.type === "tool_use") {
          const inp = b.input || {};
          if (b.name === "Task" || b.name === "Agent") {
            const ag = inp.subagent_type || "general-purpose";
            agregar("evento", `🧭 Delega en **${ag}**: ${recortar(inp.description, 120)}`, ag);
          } else if (b.name === "Skill") {
            agregar("evento", `📘 Usa la skill /${inp.skill}`);
          } else if (b.name === "Write" || b.name === "Edit") {
            agregar("evento", `✏️ ${path.basename(String(inp.file_path || ""))}`);
          } else if (b.name === "Bash") {
            agregar("evento", `⚙️ ${recortar(inp.command, 80)}`);
          }
        }
      }
    } else if (ev.type === "result") {
      ctx.hubo_result = true;
      if (ev.session_id) estado.sesionId = ev.session_id;
      if (ev.is_error) {
        agregar("sistema", `⚠ Error: ${ev.result || ev.subtype}`);
      } else {
        const seg = Math.round((Date.now() - ctx.inicio) / 1000);
        const costo = Number(ev.total_cost_usd || 0).toFixed(3);
        agregar("sistema", `✓ Listo · ${seg}s · $${costo}`);
      }
    }
  }

  function lanzar(texto, usarResume) {
    const args = [
      "-p", texto, "--output-format", "stream-json", "--verbose",
      "--model", process.env.OFICINA_MODELO || "sonnet",
      "--permission-mode", process.env.OFICINA_PERMISOS || "acceptEdits",
      "--disallowedTools", "AskUserQuestion",
      "--add-dir", ...(process.env.OFICINA_DIRS || path.join(process.env.USERPROFILE || raiz, "Desktop")).split(";"),
      "--append-system-prompt", PROMPT_CHAT,
    ];
    const resume = usarResume && estado.sesionId;
    if (resume) args.push("--resume", estado.sesionId);

    let cmd = resolverBin();
    let cmdArgs = args;
    if (/\.(js|mjs|cjs)$/i.test(cmd)) { cmdArgs = [cmd, ...args]; cmd = process.execPath; }
    // Nunca se usa shell: el texto del usuario va como argumento literal.
    return arrancar(cmd, cmdArgs, {}, texto, resume);
  }

  function arrancar(cmd, args, extra, texto, resume) {
    const ctx = { inicio: Date.now(), hubo_result: false, stderr: [], buf: "", errorSpawn: false };
    detenido = false;
    let child;
    try {
      child = spawn(cmd, args, { cwd: raiz, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], ...extra });
    } catch (e) {
      agregar("sistema", "No se encontró el ejecutable de Claude Code. Definí CLAUDE_BIN.");
      ocupado = false; guardarYa();
      return;
    }
    hijo = child;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      ctx.buf += d;
      let i;
      while ((i = ctx.buf.indexOf("\n")) >= 0) {
        const l = ctx.buf.slice(0, i);
        ctx.buf = ctx.buf.slice(i + 1);
        procesarLinea(l, ctx);
      }
    });
    child.stderr.on("data", (d) => {
      ctx.stderr.push(...String(d).split(/\r?\n/).filter(Boolean));
      if (ctx.stderr.length > 50) ctx.stderr = ctx.stderr.slice(-50);
    });
    child.on("error", (e) => {
      ctx.errorSpawn = true;
      if (e.code === "ENOENT") agregar("sistema", "No se encontró el ejecutable de Claude Code. Definí CLAUDE_BIN.");
      else agregar("sistema", `⚠ No se pudo iniciar Claude Code: ${e.message}`);
      hijo = null; ocupado = false; guardarYa();
    });
    child.on("close", (codigo) => {
      if (ctx.errorSpawn) return;
      if (ctx.buf.trim()) procesarLinea(ctx.buf, ctx);
      hijo = null;
      const errTxt = ctx.stderr.join("\n");
      if (!ctx.hubo_result && !detenido) {
        if (resume && /no conversation found|session.*not found/i.test(errTxt)) {
          estado.sesionId = null;
          lanzar(texto, false); // reintento único, sin duplicar el mensaje del usuario
          return;
        }
        agregar("sistema", `⚠ El proceso terminó con código ${codigo}` + (ctx.stderr.length ? "\n" + ctx.stderr.slice(-5).join("\n") : ""));
      }
      ocupado = false;
      guardarYa();
    });
  }

  function enviar(texto) {
    if (ocupado) return { error: "ocupado" };
    ocupado = true;
    const m = agregar("usuario", texto);
    guardarYa();
    lanzar(texto, true);
    return { ok: true, id: m.id };
  }

  function detener() {
    if (!hijo) return { ok: true, ocupado: false };
    detenido = true;
    const pid = hijo.pid;
    if (process.platform === "win32") {
      try { spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); }
      catch { try { hijo.kill(); } catch { /* ya terminó */ } }
    } else {
      try { hijo.kill(); } catch { /* ya terminó */ }
    }
    agregar("sistema", "⏹ Detenido por el usuario");
    return { ok: true };
  }

  function nueva() {
    if (ocupado) return { error: "ocupado" };
    if (estado.mensajes.length) {
      const fecha = new Date().toISOString().replace(/:/g, "").replace(/\..*$/, "");
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `chat-${fecha}.json`), JSON.stringify(estado));
      } catch (e) { console.error("No se pudo archivar el chat:", e.message); }
    }
    estado = { sesionId: null, mensajes: [] };
    ultimoId = 0;
    guardarYa();
    return { ok: true };
  }

  function obtener(desde = 0) {
    desde = Number(desde) || 0;
    return {
      sesionId: estado.sesionId,
      ocupado,
      total: ultimoId,
      mensajes: estado.mensajes.filter((m) => m.id > desde),
    };
  }

  return { obtener, enviar, detener, nueva };
}

module.exports = { crearChat };
