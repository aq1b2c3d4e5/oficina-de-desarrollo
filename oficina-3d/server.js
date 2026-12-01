// Servidor local de la oficina 3D: sirve public/index.html y /api/estado
// (estado reconstruido reproduciendo .claude/vigilancia/registro.jsonl).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { crearChat } = require("./chat");

const PORT = process.env.PORT || 4321;
const RAIZ = path.resolve(__dirname, "..");
const REGISTRO = path.join(RAIZ, ".claude", "vigilancia", "registro.jsonl");
const INDEX = path.join(__dirname, "public", "index.html");
const AGENTES = ["explorer", "arquitecto", "programador", "vigilador"];
const LIMITE_ABIERTA_MS = 2 * 60 * 60 * 1000;

const RE_ENCABEZADO_TEMA = /pendiente|problema|inconveniente|error|duda|riesgo|observaci/i;
const RE_VACIO = /^(ning[uú]n[oa]s?|no hay|n\/a|-+|—|ninguno registrado)\.?$/i;
const RE_SUELTA = /❌|⚠️|falló|fallo|failed|error:|rechazado/i;

function esEncabezado(l) {
  const t = l.trim();
  return /^#{1,6}\s+\S/.test(t) || /^\*\*[^*]+\*\*:?$/.test(t) || /^\d+[.)]\s+\S/.test(t) && t.length < 80 && !/[.;]$/.test(t);
}

function limpiar(l) {
  return l.trim().replace(/^[-*•]\s+/, "").replace(/^\d+[.)]\s+/, "").trim();
}

function extraerInconvenientes(texto) {
  const items = [];
  const add = (s) => {
    s = (s || "").trim();
    if (!s || RE_VACIO.test(s)) return;
    s = s.slice(0, 300);
    if (!items.includes(s)) items.push(s);
  };
  if (!texto || typeof texto !== "string") return [];
  const lineas = texto.split(/\r?\n/);
  let enSeccion = false;
  for (const l of lineas) {
    if (esEncabezado(l)) {
      enSeccion = RE_ENCABEZADO_TEMA.test(l);
      continue;
    }
    if (enSeccion && l.trim()) add(limpiar(l));
  }
  for (const l of lineas) {
    if (l.trim() && !esEncabezado(l) && RE_SUELTA.test(l)) add(limpiar(l));
  }
  return items.slice(0, 8);
}

function construirEstado(lineas, ahora) {
  const ahoraMs = ahora ? new Date(ahora).getTime() : Date.now();
  const tareas = [];
  for (const l of lineas) {
    if (!l || !l.trim()) continue;
    let ev;
    try { ev = JSON.parse(l); } catch { continue; }
    if (!ev || !ev.evento) continue;
    if (ev.evento === "PreToolUse") {
      tareas.push({
        id: ev.tool_use_id || `${ev.fecha}+${ev.agente}`,
        agente: ev.agente || "general-purpose",
        titulo: ev.tarea || "(sin descripción)",
        descripcion: ev.prompt || "",
        estado: "en_proceso",
        creada: ev.fecha, iniciada: null, finalizada: null, duracionSeg: null,
        tokens: null, resultado: "", inconvenientes: [], conInconvenientes: false,
        _agentId: null,
      });
    } else if (ev.evento === "SubagentStart") {
      const t = tareas.find((x) => x.estado === "en_proceso" && x.agente === ev.agente);
      if (t) { t.estado = "ejecutando"; t.iniciada = ev.fecha; t._agentId = ev.agente_id || null; }
    } else if (ev.evento === "SubagentStop") {
      let t = ev.agente_id ? tareas.find((x) => x.estado !== "finalizada" && x._agentId === ev.agente_id) : null;
      if (!t) t = tareas.find((x) => x.estado !== "finalizada" && x.agente === ev.agente);
      if (t) {
        t.estado = "finalizada";
        t.finalizada = ev.fecha;
        t.tokens = ev.tokens || null;
        t.resultado = ev.resultado || "";
        t.inconvenientes = extraerInconvenientes(t.resultado);
        const ini = new Date(t.iniciada || t.creada).getTime();
        const fin = new Date(ev.fecha).getTime();
        if (!isNaN(ini) && !isNaN(fin)) t.duracionSeg = Math.max(0, Math.round((fin - ini) / 1000));
      }
    }
  }
  for (const t of tareas) {
    if (t.estado !== "finalizada") {
      const c = new Date(t.creada).getTime();
      if (!isNaN(c) && ahoraMs - c > LIMITE_ABIERTA_MS) {
        t.estado = "finalizada";
        t.finalizada = new Date(c + LIMITE_ABIERTA_MS).toISOString();
        t.duracionSeg = null;
        t.inconvenientes = [...t.inconvenientes, "Sin cierre registrado (posible interrupción)"];
      }
    }
    t.conInconvenientes = t.inconvenientes.length > 0;
    delete t._agentId;
  }
  const agentes = {};
  for (const a of AGENTES) {
    const abiertas = tareas.filter((t) => t.agente === a && t.estado !== "finalizada");
    const ultima = abiertas[abiertas.length - 1];
    agentes[a] = { estado: abiertas.length ? "trabajando" : "libre", tareaActual: ultima ? ultima.titulo : null };
  }
  return { generado: new Date(ahoraMs).toISOString(), agentes, tareas };
}

function leerRegistro() {
  try { return fs.readFileSync(REGISTRO, "utf8").split("\n"); } catch { return []; }
}

const MAX_BODY = 20 * 1024;

function json(res, codigo, obj) {
  res.writeHead(codigo, { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

function leerBody(req, cb) {
  let tam = 0, partes = [], excedido = false;
  req.on("data", (c) => {
    tam += c.length;
    if (tam > MAX_BODY) { excedido = true; partes = []; return; }
    if (!excedido) partes.push(c);
  });
  req.on("end", () => {
    if (excedido) return cb({ codigo: 413 });
    try { cb(null, JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); }
    catch { cb({ codigo: 400 }); }
  });
}

let chat = null;
function getChat() {
  if (!chat) chat = crearChat({ raiz: process.env.CLAUDE_PROJECT_DIR ? path.resolve(process.env.CLAUDE_PROJECT_DIR) : RAIZ });
  return chat;
}

function manejarChat(req, res, u) {
  const ruta = u.pathname;
  if (req.method === "GET" && ruta === "/api/chat") {
    return json(res, 200, getChat().obtener(u.searchParams.get("desde") || 0));
  }
  if (req.method !== "POST") return json(res, 405, { error: "metodo" });
  if (req.headers["x-oficina"] !== "1") return json(res, 403, { error: "falta X-Oficina" });
  if (ruta === "/api/chat/detener") return json(res, 200, getChat().detener());
  if (ruta === "/api/chat/nueva") {
    const r = getChat().nueva();
    return json(res, r.error ? 409 : 200, r);
  }
  if (ruta === "/api/chat") {
    return leerBody(req, (err, body) => {
      if (err) return json(res, err.codigo, { error: err.codigo === 413 ? "demasiado grande" : "json invalido" });
      const t = body && body.texto;
      if (typeof t !== "string" || !t.trim() || t.length > 8000) return json(res, 400, { error: "texto de 1 a 8000 caracteres" });
      const r = getChat().enviar(t.trim());
      json(res, r.error ? 409 : 200, r);
    });
  }
  json(res, 404, { error: "no encontrado" });
}

function servidor() {
  return http.createServer((req, res) => {
    const u = new URL(req.url, "http://localhost");
    const ruta = u.pathname;
    const base = { "Cache-Control": "no-store" };
    if (ruta === "/api/chat" || ruta.startsWith("/api/chat/")) {
      manejarChat(req, res, u);
    } else if (req.method === "GET" && ruta === "/api/estado") {
      res.writeHead(200, { ...base, "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(construirEstado(leerRegistro())));
    } else if (req.method === "GET" && (ruta === "/" || ruta === "/index.html")) {
      fs.readFile(INDEX, (err, buf) => {
        if (err) { res.writeHead(404, base); return res.end("No encontrado"); }
        res.writeHead(200, { ...base, "Content-Type": "text/html; charset=utf-8" });
        res.end(buf);
      });
    } else {
      res.writeHead(404, base);
      res.end("No encontrado");
    }
  });
}

module.exports = { construirEstado, extraerInconvenientes };

if (require.main === module) {
  servidor().listen(PORT, "127.0.0.1", () => console.log(`Oficina 3D en http://localhost:${PORT}`));
  process.on("SIGINT", () => {
    try { if (chat) chat.detener(); } catch { /* nada */ }
    setTimeout(() => process.exit(0), 300);
  });
}
