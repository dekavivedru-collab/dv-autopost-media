// Otak kantor: panggil Claude per karyawan, jalankan pipeline tugas, strategist mingguan,
// budget bulanan, dan simpan semuanya ke file JSON di data/.
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { STAFF, PIPELINE, JENIS, SCHEMAS, getStaff, modelOf } from "./agents.js";
import {
  KURS, biayaRespons, gabung, catat, ringkasanBulanIni, perkiraanUsd, rataRataPerStaff,
} from "./biaya.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const TASKS_FILE = path.join(here, "data", "tasks.json");
const STRATEGI_FILE = path.join(here, "data", "strategi.json");

const client = new Anthropic(); // baca ANTHROPIC_API_KEY atau profil `ant auth login`

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
const readJson = (f, def) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : def);
function writeJson(f, data) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(data, null, 2));
}

// ---------- data tugas ----------
let tasks = readJson(TASKS_FILE, []);
for (const t of tasks) {
  if (t.status === "jalan") t.status = "antrian"; // kepotong pas server mati
  t.jenis ||= "utama";
  for (const id of PIPELINE) t.steps[id] ||= { status: "menunggu", output: "" };
}
const save = () => writeJson(TASKS_FILE, tasks);

// ---------- data strategi: pengaturan, angka mingguan, laporan ----------
const DEFAULT_PENGATURAN = {
  kontenPerHari: 1,
  budgetBulananRp: 200000,
  targetFollower: 10000,
  targetPemasukanHarianRp: 1000000,
  tangga: [
    "Bulan 1-3: fokus tumbuh, Rp0/hari",
    "Bulan 3-6: Rp50.000/hari (affiliate kecil, aset digital)",
    "Bulan 6-9: Rp200.000/hari (affiliate gadget/tools AI + endorse kecil)",
    "Bulan 9-15: Rp500.000/hari (sponsor rutin + program monetisasi platform)",
    "Bulan 12-24: Rp1.000.000/hari (gabungan semua)",
  ].join("\n"),
  otomatisAntri: true,
  styleRef: "",
};
let strategi = readJson(STRATEGI_FILE, {});
strategi.pengaturan = { ...DEFAULT_PENGATURAN, ...(strategi.pengaturan || {}) };
strategi.angka ||= [];
strategi.laporan ||= [];
const saveStrategi = () => writeJson(STRATEGI_FILE, strategi);

export const getStrategi = () => strategi;

export function setPengaturan(p) {
  const n = (v) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? undefined : Math.max(0, Number(v)));
  const cur = strategi.pengaturan;
  strategi.pengaturan = {
    ...cur,
    kontenPerHari: n(p.kontenPerHari) ?? cur.kontenPerHari,
    budgetBulananRp: n(p.budgetBulananRp) ?? cur.budgetBulananRp,
    targetFollower: n(p.targetFollower) ?? cur.targetFollower,
    targetPemasukanHarianRp: n(p.targetPemasukanHarianRp) ?? cur.targetPemasukanHarianRp,
    tangga: typeof p.tangga === "string" ? p.tangga.slice(0, 2000) : cur.tangga,
    otomatisAntri: typeof p.otomatisAntri === "boolean" ? p.otomatisAntri : cur.otomatisAntri,
    styleRef: typeof p.styleRef === "string" ? p.styleRef.slice(0, 2000) : cur.styleRef,
  };
  saveStrategi();
  kick(); // kalau budget dinaikin, antrian lanjut
  return strategi.pengaturan;
}

export function tambahAngka(a) {
  const num = (v) => Math.max(0, Number(v) || 0);
  const row = {
    tanggal: /^\d{4}-\d{2}-\d{2}$/.test(a.tanggal) ? a.tanggal : today(),
    followerEN: num(a.followerEN),
    followerID: num(a.followerID),
    viewsMingguIni: num(a.viewsMingguIni),
    pemasukanMingguIniRp: num(a.pemasukanMingguIniRp),
    sumberPemasukan: String(a.sumberPemasukan || "").slice(0, 500),
    kontenTerbaik: String(a.kontenTerbaik || "").slice(0, 500),
  };
  strategi.angka.push(row);
  strategi.angka.sort((x, y) => x.tanggal.localeCompare(y.tanggal));
  saveStrategi();
  return row;
}

// ---------- budget ----------
export function statusBudget() {
  const r = ringkasanBulanIni();
  const terpakaiRp = r.totalUsd * KURS;
  const budgetRp = strategi.pengaturan.budgetBulananRp;
  return { ...r, terpakaiRp, budgetRp, habis: budgetRp > 0 && terpakaiRp >= budgetRp };
}

class BudgetHabis extends Error {}
function cekBudget() {
  if (statusBudget().habis) {
    throw new BudgetHabis("Budget AI bulan ini udah habis. Naikin budget di panel Strategi, atau tunggu bulan depan.");
  }
}

// ---------- taksiran biaya bulanan per karyawan ----------
export function taksiranBulanan() {
  const kph = strategi.pengaturan.kontenPerHari;
  const nyata = rataRataPerStaff();
  const rows = STAFF.map((s) => {
    const kali = s.mingguan ? 30 / 7 : kph * 30;
    const real = nyata[s.id];
    const pakaiNyata = real && real.n >= 3; // minimal 3 kali kerja baru pakai rata-rata asli
    const perKerjaUsd = pakaiNyata ? real.usd : perkiraanUsd(modelOf(s), s.perkiraan);
    return {
      id: s.id, name: s.name, role: s.role, emoji: s.emoji, model: modelOf(s),
      kali, perKerjaUsd, bulanUsd: perKerjaUsd * kali, sumber: pakaiNyata ? "rata-rata asli" : "perkiraan",
    };
  });
  // chat: diproyeksikan dari pemakaian bulan ini
  const r = ringkasanBulanIni();
  const now = new Date();
  const hari = Number(today().slice(8, 10));
  const hariSebulan = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const chatUsd = (r.chatUsd / Math.max(1, hari)) * hariSebulan;
  const totalUsd = rows.reduce((s, x) => s + x.bulanUsd, 0) + chatUsd;
  return { kontenPerHari: kph, rows, chatUsd, totalUsd, kurs: KURS };
}

// ---------- tugas ----------
export const listTasks = () => tasks;
export const getTask = (id) => tasks.find((t) => t.id === id);

export function createTask({ topik, jenis, catatan, dari }) {
  const task = {
    id: crypto.randomUUID().slice(0, 8),
    topik,
    jenis: JENIS[jenis] ? jenis : "utama",
    platform: "TikTok + Reels + Shorts (EN & ID)",
    catatan: catatan || "",
    dari: dari || "manual",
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
  if (strategiJalan) busy.strategi = "laporan mingguan";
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

export async function askStaff(staff, messages, { json = true } = {}) {
  cekBudget();
  const model = modelOf(staff);
  const params = {
    model,
    max_tokens: 16000,
    system: staff.system,
    output_config: {
      effort: staff.effort || "medium",
      ...(json && staff.jsonOutput ? { format: { type: "json_schema", schema: SCHEMAS[staff.jsonOutput] } } : {}),
    },
    messages: [...messages],
  };
  // Fallback otomatis kalau model menolak (tidak tersedia untuk Haiku)
  if (!model.startsWith("claude-haiku")) {
    params.betas = ["server-side-fallback-2026-07-01"];
    params.fallbacks = "default";
  }
  if (staff.useWebSearch) {
    params.tools = [{ type: "web_search_20260318", name: "web_search", max_uses: staff.maxSearch || 2 }];
  }

  // pause_turn = web search belum selesai, lanjutkan dengan kirim ulang.
  // Tiap respons ditagih, jadi biayanya dijumlahin semua.
  let biaya = null;
  const gagal = (msg) => Object.assign(new Error(msg), { biaya });
  for (let i = 0; i < 5; i++) {
    const res = await client.beta.messages.create(params);
    biaya = gabung(biaya, biayaRespons(res));
    if (res.stop_reason === "refusal") {
      throw gagal(`${staff.name} menolak tugas ini (${res.stop_details?.category ?? "tanpa kategori"}).`);
    }
    if (res.stop_reason === "max_tokens") throw gagal(`Hasil ${staff.name} kepanjangan dan kepotong, coba lagi.`);
    if (res.stop_reason === "pause_turn") {
      params.messages = [...params.messages, { role: "assistant", content: res.content }];
      continue;
    }
    return { text: textOf(res.content), biaya };
  }
  throw gagal(`${staff.name} kelamaan nyari, coba lagi.`);
}

export function describeError(err) {
  if (err instanceof BudgetHabis) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return "API key / login Claude belum diset atau salah.";
  if (err instanceof Anthropic.RateLimitError) return "Kena rate limit, coba lagi sebentar.";
  if (err instanceof Anthropic.BadRequestError) return `Request ditolak API: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Error API ${err.status}: ${err.message}`;
  return err?.message || String(err);
}

// ---------- pipeline konten ----------
function briefFor(task) {
  const style = strategi.pengaturan.styleRef;
  return `Tanggal hari ini: ${today()} (WIB)
Jenis konten: ${JENIS[task.jenis]}
Topik: ${task.topik}
Platform: ${task.platform}
Catatan: ${task.catatan || "-"}
Referensi style dari pemilik: ${style || "(belum ada, pakai isometric 3D bersih & konsisten)"}`;
}

function inputFor(task, staffId) {
  const done = PIPELINE.slice(0, PIPELINE.indexOf(staffId))
    .map((id) => `### Hasil ${getStaff(id).name} (${getStaff(id).role})\n${task.steps[id].output}`)
    .join("\n\n");
  return `${briefFor(task)}\n\n${done || "(kamu yang pertama ngerjain tugas ini)"}\n\nSekarang giliranmu.`;
}

function catatBiaya(task, step, staffId, biaya) {
  step.biaya = gabung(step.biaya, biaya);
  task.biayaUsd = (task.biayaUsd || 0) + biaya.usd;
  catat({ jenis: "tugas", staffId, taskId: task.id, biaya });
}

// return false kalau budget habis (antrian berhenti, tugas tetap di antrian)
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
      const { text, biaya } = await askStaff(staff, [{ role: "user", content: inputFor(task, staffId) }]);
      catatBiaya(task, step, staffId, biaya);
      step.output = text;
      step.status = "selesai";
      if (staff.jsonOutput) {
        try {
          task.jadwal = JSON.parse(text);
        } catch {
          task.jadwal = null;
        }
      }
      save();
    } catch (err) {
      if (err instanceof BudgetHabis) {
        step.status = "menunggu";
        task.status = "antrian";
        task.error = err.message;
        save();
        return false;
      }
      if (err.biaya) catatBiaya(task, step, staffId, err.biaya);
      step.status = "gagal";
      task.status = "gagal";
      task.error = describeError(err);
      save();
      return true;
    }
  }
  task.error = null;
  task.status = "review"; // selalu berhenti di review: manusia yang menyetujui
  save();
  return true;
}

// Satu tugas dikerjain satu-satu biar kelihatan siapa lagi kerja apa.
let running = false;
async function kick() {
  if (running) return;
  running = true;
  try {
    let next;
    while ((next = [...tasks].reverse().find((t) => t.status === "antrian"))) {
      if (!(await runTask(next))) break;
    }
  } finally {
    running = false;
  }
}

// ---------- Growth Strategist (Maya) ----------
let strategiJalan = false;

function inputStrategi() {
  const p = strategi.pengaturan;
  const angka = strategi.angka.slice(-12);
  const mulai = [strategi.angka[0]?.tanggal, tasks.at(-1)?.createdAt?.slice(0, 10)].filter(Boolean).sort()[0];
  const konten = tasks.slice(0, 40).map((t) => `- ${t.createdAt.slice(0, 10)} [${t.jenis}] ${t.topik} (${t.status})`);
  const lalu = strategi.laporan.at(-1);
  const b = statusBudget();
  return `Tanggal hari ini: ${today()} (WIB)
Akun mulai: ${mulai || "baru mulai minggu ini"}

TARGET PEMILIK
- Target follower: ${p.targetFollower}
- Target pemasukan: Rp${p.targetPemasukanHarianRp}/hari
- Tangga target:
${p.tangga}

KAPASITAS PRODUKSI
- ${p.kontenPerHari} konten/hari, jadi rencana minggu depan berisi ${p.kontenPerHari * 7} konten
- Budget AI bulan ini: Rp${Math.round(b.budgetRp)}, sudah terpakai Rp${Math.round(b.terpakaiRp)}

ANGKA MINGGUAN (terbaru di bawah)
${angka.length ? angka.map((a) => `- ${a.tanggal}: follower EN ${a.followerEN}, ID ${a.followerID}; views minggu itu ${a.viewsMingguIni}; pemasukan Rp${a.pemasukanMingguIniRp} (${a.sumberPemasukan || "-"}); konten terbaik: ${a.kontenTerbaik || "-"}`).join("\n") : "(belum ada data, akun masih 0)"}

KONTEN YANG SUDAH DIBUAT
${konten.join("\n") || "(belum ada)"}

PROYEKSI MINGGU LALU
${lalu ? lalu.proyeksi : "(ini laporan pertama)"}

Bikin laporan, proyeksi (termasuk tabel perkembangan bulan ke bulan: target vs realisasi), dan rencana konten minggu depan.`;
}

export async function runStrategi() {
  if (strategiJalan) throw new Error("Maya lagi ngerjain laporan.");
  strategiJalan = true;
  try {
    const maya = getStaff("strategi");
    let hasil;
    try {
      hasil = await askStaff(maya, [{ role: "user", content: inputStrategi() }]);
    } catch (err) {
      if (err.biaya) catat({ jenis: "strategi", staffId: "strategi", biaya: err.biaya });
      strategi.errorTerakhir = describeError(err);
      saveStrategi();
      throw err;
    }
    strategi.errorTerakhir = null;
    catat({ jenis: "strategi", staffId: "strategi", biaya: hasil.biaya });
    const data = JSON.parse(hasil.text);
    const lap = {
      id: crypto.randomUUID().slice(0, 8),
      tanggal: today(),
      laporan: data.laporan,
      proyeksi: data.proyeksi,
      rencana: data.rencana,
      biayaUsd: hasil.biaya.usd,
      diantrikan: false,
    };
    strategi.laporan.push(lap);
    saveStrategi();
    if (strategi.pengaturan.otomatisAntri) antrikanRencana(lap.id);
    return lap;
  } finally {
    strategiJalan = false;
  }
}

export function antrikanRencana(laporanId) {
  const lap = strategi.laporan.find((l) => l.id === laporanId);
  if (!lap || lap.diantrikan) return null;
  const maks = strategi.pengaturan.kontenPerHari * 7;
  for (const r of lap.rencana.slice(0, maks)) {
    createTask({ topik: r.topik, jenis: r.jenis, catatan: `Rencana Maya: ${r.alasan}`, dari: "maya" });
  }
  lap.diantrikan = true;
  saveStrategi();
  return lap;
}

// Jalan otomatis tiap minggu, mulai setelah laporan pertama dibuat manual
// (biar nggak ada biaya kejutan pas pertama kali server nyala).
async function cekJadwalMingguan() {
  const lalu = strategi.laporan.at(-1);
  if (!lalu || strategiJalan) return;
  const selisihHari = (new Date(today()) - new Date(lalu.tanggal)) / 86400000;
  if (selisihHari >= 7) {
    try {
      await runStrategi();
    } catch (err) {
      console.error("Laporan mingguan Maya gagal:", describeError(err));
    }
  }
}

kick();
cekJadwalMingguan();
setInterval(cekJadwalMingguan, 60 * 60 * 1000);
