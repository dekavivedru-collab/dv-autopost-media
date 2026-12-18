// Hitung biaya panggilan Claude dari data `usage` yang dikirim balik API, lalu catat ke buku kas.
// Ini PERKIRAAN dari harga publik per token; angka tagihan resmi tetap yang ada di Claude Console.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const LEDGER_FILE = path.join(here, "data", "buku-kas.json");

// Kurs dolar ke rupiah. Atur sendiri sesuai kurs hari ini: KURS_USD_IDR=16300 npm start
export const KURS = Number(process.env.KURS_USD_IDR) || 16500;

// Harga per 1 juta token dalam USD: [input, output]
const HARGA = {
  "claude-opus-5-5": [4, 20],
  "claude-opus-5": [5, 25],
  "claude-opus-4-8": [5, 25],
  "claude-sonnet-5-5": [2, 10],
  "claude-sonnet-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-fable-5-2": [8, 40],
};
const HARGA_WEB_SEARCH = 10 / 1000; // USD per pencarian

function hargaModel(model) {
  const key = Object.keys(HARGA)
    .sort((a, b) => b.length - a.length)
    .find((k) => model?.startsWith(k));
  return key ? { harga: HARGA[key], dikenal: true } : { harga: HARGA["claude-opus-5-5"], dikenal: false };
}

// Biaya satu respons API, dalam USD
export function biayaRespons(res) {
  const u = res.usage || {};
  const { harga: [hIn, hOut], dikenal } = hargaModel(res.model);
  const input =
    (u.input_tokens || 0) * hIn +
    (u.cache_creation_input_tokens || 0) * hIn * 1.25 +
    (u.cache_read_input_tokens || 0) * hIn * 0.1;
  const output = (u.output_tokens || 0) * hOut;
  const search = (u.server_tool_use?.web_search_requests || 0) * HARGA_WEB_SEARCH;
  return {
    usd: (input + output) / 1e6 + search,
    tokenIn: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0),
    tokenOut: u.output_tokens || 0,
    search: u.server_tool_use?.web_search_requests || 0,
    model: res.model,
    hargaDikenal: dikenal,
  };
}

// Perkiraan biaya dari jumlah token yang diasumsikan (buat taksiran sebelum ada data asli)
export function perkiraanUsd(model, { tokenIn, tokenOut, search }) {
  const { harga: [hIn, hOut] } = hargaModel(model);
  return (tokenIn * hIn + tokenOut * hOut) / 1e6 + search * HARGA_WEB_SEARCH;
}

export function gabung(a, b) {
  if (!a) return b;
  return {
    usd: a.usd + b.usd,
    tokenIn: a.tokenIn + b.tokenIn,
    tokenOut: a.tokenOut + b.tokenOut,
    search: a.search + b.search,
    model: b.model,
    hargaDikenal: a.hargaDikenal && b.hargaDikenal,
  };
}

// ---------- buku kas: semua pengeluaran, termasuk chat ----------
let kas = fs.existsSync(LEDGER_FILE) ? JSON.parse(fs.readFileSync(LEDGER_FILE, "utf8")) : [];

export function catat({ jenis, staffId, taskId, biaya }) {
  kas.push({ waktu: new Date().toISOString(), jenis, staffId, taskId: taskId || null, usd: biaya.usd });
  fs.mkdirSync(path.dirname(LEDGER_FILE), { recursive: true });
  fs.writeFileSync(LEDGER_FILE, JSON.stringify(kas, null, 2));
}

export function ringkasanBulanIni() {
  const bulan = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" }).slice(0, 7);
  const ini = kas.filter(
    (k) => new Date(k.waktu).toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" }).slice(0, 7) === bulan,
  );
  const sum = (arr) => arr.reduce((s, k) => s + k.usd, 0);
  return {
    bulan,
    totalUsd: sum(ini),
    tugasUsd: sum(ini.filter((k) => k.jenis === "tugas")),
    chatUsd: sum(ini.filter((k) => k.jenis === "chat")),
  };
}

// Rata-rata biaya nyata per kali kerja tiap karyawan (dari buku kas, di luar chat)
export function rataRataPerStaff() {
  const out = {};
  for (const k of kas) {
    if (k.jenis === "chat") continue;
    (out[k.staffId] ||= { n: 0, usd: 0 }).n++;
    out[k.staffId].usd += k.usd;
  }
  return Object.fromEntries(Object.entries(out).map(([id, v]) => [id, { n: v.n, usd: v.usd / v.n }]));
}
