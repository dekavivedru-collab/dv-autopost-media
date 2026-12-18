const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const COLUMNS = [
  ["antrian", "Antrian"],
  ["jalan", "Lagi dikerjain"],
  ["review", "Tunggu approval"],
  ["disetujui", "Disetujui"],
  ["gagal", "Gagal"],
];
const STEP_LABEL = { menunggu: "menunggu", kerja: "lagi kerja...", selesai: "selesai", gagal: "gagal" };

let state = { staff: [], pipeline: [], tasks: [], jenis: {}, kurs: 16500, budget: null, taksiran: null, strategi: null };
let openTaskId = null;
let formsFilled = false;

const fmtRp = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const fmtNum = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
function rupiah(usd) {
  const idr = (usd || 0) * state.kurs;
  if (idr > 0 && idr < 1) return "< Rp1";
  return fmtRp.format(idr);
}
const modelPendek = (m) => (m || "").replace("claude-", "").replace(/-(\d)-(\d)$/, " $1.$2");

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "content-type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

async function refresh() {
  try {
    state = await api("/api/office");
    render();
  } catch (e) {
    console.error(e);
  }
}

const staffById = (id) => state.staff.find((s) => s.id === id);

// ---------- render ----------
function render() {
  renderHeader();
  renderFloor();
  renderBoard();
  renderStrategi();
  renderTaksiran();
  if (openTaskId) renderTask(openTaskId);
}

function renderHeader() {
  const b = state.budget;
  if (!b) return;
  const pct = b.budgetRp > 0 ? Math.min(100, (b.terpakaiRp / b.budgetRp) * 100) : 0;
  const warna = pct >= 100 ? "bad" : pct >= 80 ? "warn" : "ok";
  $("#kas").innerHTML = `Biaya AI bulan ini (perkiraan)
    <strong>${fmtRp.format(b.terpakaiRp)} <span class="hint">/ ${fmtRp.format(b.budgetRp)}</span></strong>
    <div class="bar"><i class="${warna}" style="width:${pct}%"></i></div>
    tugas ${rupiah(b.tugasUsd)} · chat ${rupiah(b.chatUsd)} · kurs Rp${fmtNum.format(state.kurs)}/USD
    ${pct >= 100 ? '<div class="err">Budget habis: antrian berhenti</div>' : pct >= 80 ? '<div class="warn-text">Budget udah lewat 80%</div>' : ""}`;
}

function renderFloor() {
  $("#floor").innerHTML = state.staff
    .map(
      (s) => `<button class="desk ${s.busy ? "busy" : ""}" data-staff="${s.id}">
        <div class="avatar">${s.emoji}</div>
        <div class="name">${esc(s.name)}</div>
        <div class="role">${esc(s.role)}</div>
        <div class="model">${esc(modelPendek(s.model))}</div>
        <div class="state"><span class="dot"></span>${s.busy ? "Ngerjain: " + esc(s.busy) : "Santai"}</div>
      </button>`,
    )
    .join("");
}

function renderBoard() {
  const sel = $("#jenis-select");
  if (!sel.options.length) {
    sel.innerHTML = Object.entries(state.jenis).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  }
  $("#board").innerHTML = COLUMNS.map(([key, label]) => {
    const cards = state.tasks.filter((t) => t.status === key);
    return `<div class="col"><h3>${label} (${cards.length})</h3>${cards
      .map(
        (t) => `<div class="card" data-task="${t.id}">
          <span class="tag ${t.jenis}">${t.jenis === "pancingan" ? "Cozy build" : "How it works"}</span>${t.dari === "maya" ? ' <span class="tag maya">📈 Maya</span>' : ""}
          <div>${esc(t.topik)}</div>
          <small>${t.biayaUsd ? `<span class="rp">${rupiah(t.biayaUsd)}</span>` : ""}${t.error && t.status === "antrian" ? ` <span class="err">${esc(t.error)}</span>` : ""}</small>
          <div class="progress">${state.pipeline.map((id) => `<i class="${t.steps[id].status}"></i>`).join("")}</div>
        </div>`,
      )
      .join("")}</div>`;
  }).join("");
}

function renderStrategi() {
  const st = state.strategi;
  if (!st) return;
  // isi form sekali aja, biar nggak ketimpa pas user lagi ngetik
  if (!formsFilled) {
    const f = $("#pengaturan");
    for (const [k, v] of Object.entries(st.pengaturan)) {
      if (!f[k]) continue;
      if (f[k].type === "checkbox") f[k].checked = v;
      else f[k].value = v;
    }
    $("#angka").tanggal.value = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
    formsFilled = true;
  }

  const angka = st.angka;
  $("#riwayat").innerHTML = angka.length
    ? `<table><tr><th>Tanggal</th><th>Follower EN</th><th>Follower ID</th><th>Views/mgg</th><th>Pemasukan/mgg</th></tr>
       ${angka.slice(-10).reverse().map((a) => `<tr><td>${esc(a.tanggal)}</td><td>${fmtNum.format(a.followerEN)}</td><td>${fmtNum.format(a.followerID)}</td><td>${fmtNum.format(a.viewsMingguIni)}</td><td>${fmtRp.format(a.pemasukanMingguIniRp)}</td></tr>`).join("")}</table>
       ${progresTarget(angka.at(-1), st.pengaturan)}`
    : `<p class="hint">Belum ada angka. Mulai dari 0 itu wajar, isi tiap minggu biar Maya bisa ngitung perkembangan.</p>`;

  const btn = $("#jalan-maya");
  btn.disabled = st.jalan;
  btn.textContent = st.jalan ? "Maya lagi kerja..." : "Jalankan Maya sekarang";

  const lap = st.laporan.at(-1);
  $("#laporan").innerHTML =
    (st.errorTerakhir ? `<p class="err">Laporan terakhir gagal: ${esc(st.errorTerakhir)}</p>` : "") +
    (lap
      ? `<div class="hint">Laporan ${esc(lap.tanggal)} · biaya ${rupiah(lap.biayaUsd)}</div>
         <details open class="step"><summary>Laporan minggu ini</summary><pre>${esc(lap.laporan)}</pre></details>
         <details open class="step"><summary>Proyeksi &amp; perkembangan bulan ke bulan</summary><pre>${esc(lap.proyeksi)}</pre></details>
         <details class="step" open><summary>Rencana konten minggu depan (${lap.rencana.length})</summary>
           <ol class="rencana">${lap.rencana.map((r) => `<li><span class="tag ${r.jenis}">${r.jenis === "pancingan" ? "Cozy build" : "How it works"}</span> ${esc(r.topik)}<br><small class="hint">${esc(r.alasan)}</small></li>`).join("")}</ol>
           ${lap.diantrikan ? '<p class="hint">Udah masuk antrian.</p>' : `<button data-antrikan="${lap.id}">Masukin ke antrian</button>`}
         </details>`
      : `<p class="hint">Belum ada laporan.</p>`);
}

function progresTarget(a, p) {
  if (!a) return "";
  const fol = a.followerEN + a.followerID;
  const harian = a.pemasukanMingguIniRp / 7;
  const pf = p.targetFollower ? Math.min(100, (fol / p.targetFollower) * 100) : 0;
  const pp = p.targetPemasukanHarianRp ? Math.min(100, (harian / p.targetPemasukanHarianRp) * 100) : 0;
  return `<div class="target">
    <div>Follower ${fmtNum.format(fol)} / ${fmtNum.format(p.targetFollower)}<div class="bar"><i class="ok" style="width:${pf}%"></i></div></div>
    <div>Pemasukan ±${fmtRp.format(harian)}/hari / ${fmtRp.format(p.targetPemasukanHarianRp)}<div class="bar"><i class="ok" style="width:${pp}%"></i></div></div>
  </div>`;
}

function renderTaksiran() {
  const t = state.taksiran;
  if (!t) return;
  const budget = state.budget?.budgetRp || 0;
  const totalRp = t.totalUsd * state.kurs;
  $("#taksiran").innerHTML = `<table>
    <tr><th>Karyawan</th><th>Model</th><th>Biaya per kerja</th><th>Kerja per bulan</th><th>Per bulan</th><th>Sumber angka</th></tr>
    ${t.rows.map((r) => `<tr><td>${r.emoji} ${esc(r.name)} <span class="hint">${esc(r.role)}</span></td><td>${esc(modelPendek(r.model))}</td><td>${rupiah(r.perKerjaUsd)}</td><td>${fmtNum.format(r.kali)}x</td><td class="rp">${rupiah(r.bulanUsd)}</td><td class="hint">${r.sumber}</td></tr>`).join("")}
    <tr><td>💬 Chat ke meja karyawan</td><td></td><td></td><td></td><td class="rp">${rupiah(t.chatUsd)}</td><td class="hint">proyeksi dari pemakaian bulan ini</td></tr>
    <tr class="total"><td colspan="4">Total taksiran (${t.kontenPerHari} konten/hari)</td><td class="rp">${fmtRp.format(totalRp)}</td><td class="${totalRp > budget ? "err" : "hint"}">${totalRp > budget ? "di atas budget " + fmtRp.format(budget) : "masih di bawah budget " + fmtRp.format(budget)}</td></tr>
  </table>`;
}

function renderTask(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return $("#task-dialog").close();
  const openSteps = new Set([...document.querySelectorAll("#task-detail details[open]")].map((d) => d.dataset.step));
  const actions = [];
  if (t.status === "review") actions.push(`<button data-act="approve">Setujui</button>`);
  if (t.status === "disetujui") actions.push(`<button class="ghost" data-act="reject">Balikin ke review</button>`);
  if (t.status === "gagal") actions.push(`<button data-act="retry">Coba lagi</button>`);
  if (t.status !== "jalan") actions.push(`<button class="danger" data-act="delete">Hapus</button>`);
  actions.push(`<button class="ghost" data-act="close">Tutup</button>`);

  const slot = t.jadwal?.slot || [];
  $("#task-detail").innerHTML = `
    <h2>${esc(t.topik)}</h2>
    <div class="hint">${esc(state.jenis[t.jenis])} · ${esc(t.platform)} · status: ${esc(t.status)}${t.catatan ? " · " + esc(t.catatan) : ""}</div>
    <div class="biaya-total">Biaya tugas ini: <strong class="rp">${rupiah(t.biayaUsd)}</strong> <span class="hint">(perkiraan)</span></div>
    ${t.error ? `<p class="err">${esc(t.error)}</p>` : ""}
    ${slot.length ? `<div class="jadwal">📅 <strong>Jadwal posting (WIB)</strong><table>${slot.map((s) => `<tr><td>${esc(s.versi)}</td><td>${esc(s.platform)}</td><td>${esc(s.tanggal)} ${esc(s.jam_wib)}</td><td class="hint">${esc(s.alasan)}</td></tr>`).join("")}</table>${t.jadwal.catatan ? `<small class="hint">${esc(t.jadwal.catatan)}</small>` : ""}</div>` : ""}
    <div class="actions">${actions.join("")}</div>
    ${state.pipeline
      .map((sid) => {
        const s = staffById(sid);
        const step = t.steps[sid];
        const open = openSteps.has(sid) || (openSteps.size === 0 && sid === "editor" && step.output);
        return `<details class="step" data-step="${sid}" ${open ? "open" : ""}>
          <summary>${s.emoji} ${esc(s.name)} (${esc(s.role)}): ${STEP_LABEL[step.status]}${step.biaya ? ` · <span class="rp">${rupiah(step.biaya.usd)}</span> <span class="hint">${fmtNum.format(step.biaya.tokenIn)} token baca, ${fmtNum.format(step.biaya.tokenOut)} token tulis${step.biaya.search ? `, ${step.biaya.search} web search` : ""}</span>` : ""}</summary>
          ${step.output && sid !== "jadwal" ? `<pre>${esc(step.output)}</pre>` : ""}
        </details>`;
      })
      .join("")}`;
}

// ---------- event ----------
$("#new-task").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/tasks", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
    e.target.topik.value = "";
    e.target.catatan.value = "";
    refresh();
  } catch (err) {
    alert(err.message);
  }
});

$("#board").addEventListener("click", (e) => {
  const card = e.target.closest("[data-task]");
  if (!card) return;
  openTaskId = card.dataset.task;
  $("#task-detail").innerHTML = "";
  renderTask(openTaskId);
  $("#task-dialog").showModal();
});

$("#task-detail").addEventListener("click", async (e) => {
  const act = e.target.dataset.act;
  if (!act) return;
  if (act === "close") return $("#task-dialog").close();
  try {
    if (act === "delete") {
      if (!confirm("Hapus tugas ini?")) return;
      await api(`/api/tasks/${openTaskId}`, { method: "DELETE" });
      $("#task-dialog").close();
    } else {
      await api(`/api/tasks/${openTaskId}/${act}`, { method: "POST" });
    }
    refresh();
  } catch (err) {
    alert(err.message);
  }
});
$("#task-dialog").addEventListener("close", () => (openTaskId = null));

$("#pengaturan").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = Object.fromEntries(new FormData(f));
  body.otomatisAntri = f.otomatisAntri.checked;
  try {
    await api("/api/strategi/pengaturan", { method: "POST", body });
    refresh();
  } catch (err) {
    alert(err.message);
  }
});

$("#angka").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/strategi/angka", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
    for (const el of e.target.querySelectorAll("input:not([name=tanggal])")) el.value = "";
    refresh();
  } catch (err) {
    alert(err.message);
  }
});

$("#jalan-maya").addEventListener("click", async () => {
  if (!confirm("Jalankan Maya sekarang? Kira-kira makan Rp2.000–5.000 dan 1–3 menit.")) return;
  try {
    await api("/api/strategi/jalan", { method: "POST" });
    refresh();
  } catch (err) {
    alert(err.message);
  }
});

$("#laporan").addEventListener("click", async (e) => {
  const id = e.target.dataset.antrikan;
  if (!id) return;
  try {
    await api(`/api/strategi/antrikan/${id}`, { method: "POST" });
    refresh();
  } catch (err) {
    alert(err.message);
  }
});

// ---------- chat ----------
let chat = { staffId: null, messages: [] };
const histories = {};

function renderChat() {
  $("#chat-log").innerHTML = chat.messages
    .map((m) => `<div class="bubble ${m.role}"><pre>${esc(m.content)}</pre>${m.biayaUsd ? `<small class="hint" style="padding:0 12px 8px;display:block">${rupiah(m.biayaUsd)}</small>` : ""}</div>`)
    .join("");
  $("#chat-log").scrollTop = $("#chat-log").scrollHeight;
}

$("#floor").addEventListener("click", (e) => {
  const desk = e.target.closest("[data-staff]");
  if (!desk) return;
  const s = staffById(desk.dataset.staff);
  chat = { staffId: s.id, messages: (histories[s.id] ||= []) };
  $("#chat-title").textContent = `${s.emoji} ${s.name}, ${s.role}`;
  renderChat();
  $("#chat-dialog").showModal();
  $("#chat-form").msg.focus();
});

$("#chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = e.target.msg;
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  chat.messages.push({ role: "user", content: text });
  chat.messages.push({ role: "assistant", content: "..." });
  renderChat();
  const button = e.target.querySelector("button");
  button.disabled = true;
  try {
    const { reply, biayaUsd } = await api("/api/chat", {
      method: "POST",
      body: {
        staffId: chat.staffId,
        messages: chat.messages.slice(0, -1).map(({ role, content }) => ({ role, content })),
      },
    });
    Object.assign(chat.messages[chat.messages.length - 1], { content: reply, biayaUsd });
    refresh();
  } catch (err) {
    chat.messages.pop();
    chat.messages.pop();
    alert(err.message);
  } finally {
    button.disabled = false;
    renderChat();
  }
});
$("#chat-dialog [data-close]").addEventListener("click", () => $("#chat-dialog").close());

refresh();
setInterval(refresh, 2500);
