// Server kantor virtual: API JSON + file statis di public/.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STAFF, PIPELINE, JENIS, getStaff, modelOf } from "./agents.js";
import {
  listTasks, getTask, createTask, setStatus, retryTask, deleteTask,
  busyStaff, askStaff, describeError,
  getStrategi, setPengaturan, tambahAngka, runStrategi, antrikanRencana, statusBudget, taksiranBulanan,
} from "./office.js";
import { KURS, catat } from "./biaya.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, "public");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1"; // default cuma bisa dibuka dari komputer sendiri

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

function send(res, code, body) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200_000) throw new Error("Body kegedean");
  }
  return raw ? JSON.parse(raw) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  try {
    if (p === "/api/office" && req.method === "GET") {
      const busy = busyStaff();
      return send(res, 200, {
        staff: STAFF.map((s) => ({
          id: s.id, name: s.name, role: s.role, emoji: s.emoji, model: modelOf(s), busy: busy[s.id] || null,
        })),
        pipeline: PIPELINE,
        jenis: JENIS,
        kurs: KURS,
        budget: statusBudget(),
        taksiran: taksiranBulanan(),
        strategi: (({ pengaturan, angka, laporan, errorTerakhir }) => ({
          pengaturan, angka, laporan: laporan.slice(-6), errorTerakhir, jalan: Boolean(busy.strategi),
        }))(getStrategi()),
        tasks: listTasks(),
      });
    }
    if (p === "/api/strategi/pengaturan" && req.method === "POST") {
      return send(res, 200, setPengaturan(await readJson(req)));
    }
    if (p === "/api/strategi/angka" && req.method === "POST") {
      return send(res, 201, tambahAngka(await readJson(req)));
    }
    if (p === "/api/strategi/jalan" && req.method === "POST") {
      // Maya bisa makan 1-3 menit; dijalankan di belakang, hasil muncul di dashboard
      runStrategi().catch((err) => console.error("Maya gagal:", describeError(err)));
      return send(res, 202, { ok: true });
    }
    const ma = p.match(/^\/api\/strategi\/antrikan\/([\w-]+)$/);
    if (ma && req.method === "POST") {
      const lap = antrikanRencana(ma[1]);
      return lap ? send(res, 200, lap) : send(res, 409, { error: "Rencana nggak ada atau udah masuk antrian" });
    }
    if (p === "/api/tasks" && req.method === "POST") {
      const { topik, jenis, catatan } = await readJson(req);
      if (!topik?.trim()) return send(res, 400, { error: "Topik wajib diisi" });
      return send(res, 201, createTask({ topik: topik.trim(), jenis, catatan }));
    }
    const m = p.match(/^\/api\/tasks\/([\w-]+)(?:\/(approve|reject|retry))?$/);
    if (m) {
      const [, id, action] = m;
      if (!getTask(id)) return send(res, 404, { error: "Tugas tidak ada" });
      if (req.method === "DELETE" && !action) {
        return deleteTask(id) ? send(res, 200, { ok: true }) : send(res, 409, { error: "Lagi dikerjain" });
      }
      if (req.method === "POST" && action === "approve") return send(res, 200, setStatus(id, "disetujui"));
      if (req.method === "POST" && action === "reject") return send(res, 200, setStatus(id, "review"));
      if (req.method === "POST" && action === "retry") return send(res, 200, retryTask(id));
    }
    if (p === "/api/chat" && req.method === "POST") {
      const { staffId, messages } = await readJson(req);
      const staff = getStaff(staffId);
      if (!staff || !Array.isArray(messages) || !messages.length) return send(res, 400, { error: "Data chat tidak valid" });
      const clean = messages
        .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .slice(-20);
      try {
        const { text: reply, biaya } = await askStaff(staff, clean, { json: false });
        catat({ jenis: "chat", staffId, biaya });
        return send(res, 200, { reply, biayaUsd: biaya.usd });
      } catch (err) {
        if (err.biaya) catat({ jenis: "chat", staffId, biaya: err.biaya });
        return send(res, 502, { error: describeError(err) });
      }
    }

    // file statis
    if (req.method === "GET") {
      const file = path.normalize(path.join(PUBLIC, p === "/" ? "index.html" : p));
      if (file.startsWith(PUBLIC) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
        return fs.createReadStream(file).pipe(res);
      }
    }
    send(res, 404, { error: "Nggak ketemu" });
  } catch (err) {
    send(res, 500, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Kantor virtual buka di http://${HOST}:${PORT}`);
});
