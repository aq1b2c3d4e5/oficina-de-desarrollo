#!/usr/bin/env node
// Vigilancia de agentes: registra cada delegación y cada fin de subagente
// en .claude/vigilancia/registro.jsonl (una línea JSON por evento).
// Nunca bloquea: ante cualquier error sale con código 0.

const fs = require("fs");
const path = require("path");

// Una sola pasada: suma tokens y guarda el texto del ultimo mensaje del asistente.
function leerTranscript(transcriptPath) {
  const t = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
  let ultimo = null;
  try {
    if (!transcriptPath || !fs.existsSync(transcriptPath)) return { tokens: null, texto: null };
    const lineas = fs.readFileSync(transcriptPath, "utf8").split("\n");
    for (const l of lineas) {
      if (!l.trim()) continue;
      let o;
      try { o = JSON.parse(l); } catch { continue; }
      const m = o && o.message;
      if (!m) continue;
      const u = m.usage;
      if (u) {
        t.input += u.input_tokens || 0;
        t.output += u.output_tokens || 0;
        t.cache_read += u.cache_read_input_tokens || 0;
        t.cache_write += u.cache_creation_input_tokens || 0;
      }
      if (m.role === "assistant") {
        let txt = null;
        if (typeof m.content === "string") txt = m.content;
        else if (Array.isArray(m.content)) {
          txt = m.content.filter((b) => b && b.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
        }
        if (txt && txt.trim()) ultimo = txt;
      }
    }
    return { tokens: t, texto: ultimo };
  } catch {
    return { tokens: null, texto: null };
  }
}

function sumarTokens(ruta) { return leerTranscript(ruta).tokens; }
function ultimoTextoAsistente(ruta) { return leerTranscript(ruta).texto; }

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  try {
    const d = JSON.parse(raw || "{}");
    // Ruta fija relativa a este script: funciona aunque CLAUDE_PROJECT_DIR venga vacío
    // o el agente esté trabajando en otra carpeta (p. ej. un proyecto fuera de la oficina).
    const dir = path.join(__dirname, "..", "vigilancia");
    fs.mkdirSync(dir, { recursive: true });

    const ev = { fecha: new Date().toISOString(), evento: d.hook_event_name, sesion: d.session_id };

    if (d.hook_event_name === "PreToolUse") {
      const i = d.tool_input || {};
      ev.agente = i.subagent_type || "general-purpose";
      ev.tarea = i.description || "";
      ev.modelo_forzado = i.model || null;
      ev.largo_prompt = (i.prompt || "").length;
      ev.tool_use_id = d.tool_use_id || null;
      ev.prompt = (i.prompt || "").slice(0, 600);
    } else if (d.hook_event_name === "SubagentStart") {
      ev.agente = d.agent_type || null;
      ev.agente_id = d.agent_id || null;
    } else if (d.hook_event_name === "SubagentStop") {
      ev.agente = d.agent_type || null;
      ev.agente_id = d.agent_id || null;
      const tr = leerTranscript(d.agent_transcript_path);
      ev.tokens = tr.tokens;
      ev.resultado = (d.last_assistant_message || tr.texto || "").slice(0, 6000);
    }

    fs.appendFileSync(path.join(dir, "registro.jsonl"), JSON.stringify(ev) + "\n");
  } catch {
    // silencioso a propósito
  }
  process.exit(0);
});
