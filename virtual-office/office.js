// Otak kantor: panggil Claude per karyawan, jalankan pipeline tugas, simpan ke file JSON.
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { PIPELINE, SCHEDULE_SCHEMA, getStaff } from "./agents.js";
import { biayaRespons, gabung, catat } from "./biaya.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(here, "data", "tasks.json");
const MODEL = process.env.OFFICE_MODEL || "claude-opus-5-5";

const client = new Anthropic(); // baca ANTHROPIC_API_KEY atau profil `ant auth login`

// ---------- penyimpanan ----------
let tasks = [];
if (fs.existsSync(DATA_FILE)) {
  tasks = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  // tugas yang kepotong pas server mati dimasukin antrian lagi
  for (const t of tasks) {
    if (t.status === "jalan") t.status = "antrian";
    // karyawan baru di PIPELINE: tugas lama dapet langkah kosong
    for (const id of PIPELINE) t.steps[id] ||= { status: "menunggu", output: "" };
  }
}
function save() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(tasks, null, 2));
}

export const listTasks = () => tasks;
export const getTask = (id) => tasks.find((t) => t.id === id);

export function createTask({ topik, platform, catatan }) {
  const task = {
    id: crypto.randomUUID().slice(0, 8),
    topik,
    platform: platform || "Instagram Reels",
    catatan: catatan || "",
    status: "antrian", // antrian | jalan | review | disetujui | gagal
    steps: Object.fromEntries(PIPELINE.map((id) => [id, { status: "menunggu", output: "" }])),
    jadwal: null,
    biayaUsd: 0,
    error: null,
    createdAt: new Date().toISOString(),
  };
  tasks.unshift(task);
  save();
  kick();
  return task;
}

export function setStatus(id, status) {
  const t = getTask(id);
  if (!t) return null;
  t.status = status;
  save();
  return t;
}

export function retryTask(id) {
  const t = getTask(id);
  if (!t) return null;
  t.status = "antrian";
  t.error = null;
  for (const s of Object.values(t.steps)) if (s.status !== "selesai") s.status = "menunggu";
  save();
  kick();
  return t;
}

export function deleteTask(id) {
  const t = getTask(id);
  if (!t || t.status === "jalan") return false;
  tasks = tasks.filter((x) => x.id !== id);
  save();
  return true;
}

// Siapa yang lagi kerja (buat lampu status di meja)
export function busyStaff() {
  const busy = {};
  for (const t of tasks) {
    if (t.status !== "jalan") continue;
    for (const [sid, s] of Object.entries(t.steps)) if (s.status === "kerja") busy[sid] = t.topik;
  }
  return busy;
}

// ---------- panggilan Claude ----------
function textOf(content) {
  return content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

export async function askStaff(staff, messages) {
  const params = {
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: staff.system,
    output_config: {
      effort: staff.effort || "medium",
      ...(staff.jsonOutput ? { format: { type: "json_schema", schema: SCHEDULE_SCHEMA } } : {}),
    },
    messages: [...messages],
  };
  if (staff.useWebSearch) {
    params.tools = [{ type: "web_search_20260318", name: "web_search", max_uses: 5 }];
  }

  // pause_turn = server tool (web search) belum selesai, lanjutkan dengan kirim ulang.
  // Tiap respons ditagih, jadi biayanya dijumlahin semua.
  let biaya = null;
  const gagal = (msg) => Object.assign(new Error(msg), { biaya });
  for (let i = 0; i < 5; i++) {
    const res = await client.beta.messages.create(params);
    biaya = gabung(biaya, biayaRespons(res));
    if (res.stop_reason === "refusal") {
      throw gagal(`${staff.name} menolak tugas ini (${res.stop_details?.category ?? "tanpa kategori"}).`);
    }
    if (res.stop_reason === "pause_turn") {
      params.messages = [...params.messages, { role: "assistant", content: res.content }];
      continue;
    }
    return { text: textOf(res.content), biaya };
  }
  throw gagal(`${staff.name} kelamaan nyari, coba lagi.`);
}

// ---------- pipeline ----------
function briefFor(task) {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
  return `Tanggal hari ini: ${today} (WIB)
Topik: ${task.topik}
Platform: ${task.platform}
Catatan dari bos: ${task.catatan || "-"}`;
}

function inputFor(task, staffId) {
  const done = PIPELINE.slice(0, PIPELINE.indexOf(staffId))
    .map((id) => `### Hasil ${getStaff(id).name} (${getStaff(id).role})\n${task.steps[id].output}`)
    .join("\n\n");
  return `${briefFor(task)}\n\n${done || "(kamu yang pertama ngerjain tugas ini)"}\n\nSekarang giliranmu.`;
}

// Biaya per langkah & per tugas dijumlah (coba ulang ikut kehitung), plus dicatat di buku kas
function catatBiaya(task, step, staffId, biaya) {
  step.biaya = gabung(step.biaya, biaya);
  task.biayaUsd = (task.biayaUsd || 0) + biaya.usd;
  catat({ jenis: "tugas", staffId, taskId: task.id, biaya });
}

async function runTask(task) {
  task.status = "jalan";
  save();
  for (const staffId of PIPELINE) {
    const step = task.steps[staffId];
    if (step.status === "selesai") continue;
    step.status = "kerja";
    save();
    const staff = getStaff(staffId);
    try {
      const { text: out, biaya } = await askStaff(staff, [{ role: "user", content: inputFor(task, staffId) }]);
      catatBiaya(task, step, staffId, biaya);
      step.output = out;
      step.status = "selesai";
      if (staff.jsonOutput) {
        try {
          task.jadwal = JSON.parse(out);
        } catch {
          task.jadwal = null;
        }
      }
      save();
    } catch (err) {
      if (err.biaya) catatBiaya(task, step, staffId, err.biaya);
      step.status = "gagal";
      task.status = "gagal";
      task.error = describeError(err);
      save();
      return;
    }
  }
  // Selalu berhenti di review: manusia yang menyetujui sebelum diposting.
  task.status = "review";
  save();
}

export function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError) return "API key / login Claude belum diset atau salah.";
  if (err instanceof Anthropic.RateLimitError) return "Kena rate limit, coba lagi sebentar.";
  if (err instanceof Anthropic.BadRequestError) return `Request ditolak API: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Error API ${err.status}: ${err.message}`;
  return err?.message || String(err);
}

// Satu tugas dikerjain satu-satu biar kelihatan siapa lagi kerja apa.
let running = false;
async function kick() {
  if (running) return;
  running = true;
  try {
    let next;
    while ((next = [...tasks].reverse().find((t) => t.status === "antrian"))) {
      await runTask(next);
    }
  } finally {
    running = false;
  }
}

kick();
