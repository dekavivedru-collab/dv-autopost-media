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

let state = { staff: [], pipeline: [], tasks: [] };
let openTaskId = null;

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

function staffById(id) {
  return state.staff.find((s) => s.id === id);
}

function render() {
  $("#floor").innerHTML = state.staff
    .map(
      (s) => `<button class="desk ${s.busy ? "busy" : ""}" data-staff="${s.id}">
        <div class="avatar">${s.emoji}</div>
        <div class="name">${esc(s.name)}</div>
        <div class="role">${esc(s.role)}</div>
        <div class="state"><span class="dot"></span>${s.busy ? "Ngerjain: " + esc(s.busy) : "Santai"}</div>
      </button>`,
    )
    .join("");

  $("#board").innerHTML = COLUMNS.map(([key, label]) => {
    const cards = state.tasks.filter((t) => t.status === key);
    return `<div class="col"><h3>${label} (${cards.length})</h3>${cards
      .map(
        (t) => `<div class="card" data-task="${t.id}">
          ${esc(t.topik)}
          <small>${esc(t.platform)}${t.jadwal ? " · " + esc(t.jadwal.tanggal) + " " + esc(t.jadwal.jam) : ""}</small>
          <div class="progress">${state.pipeline.map((id) => `<i class="${t.steps[id].status}"></i>`).join("")}</div>
        </div>`,
      )
      .join("")}</div>`;
  }).join("");

  if (openTaskId) renderTask(openTaskId);
}

function renderTask(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return $("#task-dialog").close();
  // jangan tutup <details> yang lagi dibuka user tiap refresh
  const openSteps = new Set([...document.querySelectorAll("#task-detail details[open]")].map((d) => d.dataset.step));
  const actions = [];
  if (t.status === "review") actions.push(`<button data-act="approve">Setujui</button>`);
  if (t.status === "disetujui") actions.push(`<button class="ghost" data-act="reject">Balikin ke review</button>`);
  if (t.status === "gagal") actions.push(`<button data-act="retry">Coba lagi</button>`);
  if (t.status !== "jalan") actions.push(`<button class="danger" data-act="delete">Hapus</button>`);
  actions.push(`<button class="ghost" data-act="close">Tutup</button>`);

  $("#task-detail").innerHTML = `
    <div class="detail-head">
      <div><h2>${esc(t.topik)}</h2><div class="hint">${esc(t.platform)} · status: ${esc(t.status)}${t.catatan ? " · catatan: " + esc(t.catatan) : ""}</div></div>
    </div>
    ${t.error ? `<p class="err">${esc(t.error)}</p>` : ""}
    ${t.jadwal ? `<div class="jadwal">📅 <strong>${esc(t.jadwal.tanggal)} ${esc(t.jadwal.jam)}</strong> di ${esc(t.jadwal.platform)}<br>${esc(t.jadwal.alasan)}${t.jadwal.catatan ? "<br><small>" + esc(t.jadwal.catatan) + "</small>" : ""}</div>` : ""}
    <div class="actions">${actions.join("")}</div>
    ${state.pipeline
      .filter((sid) => sid !== "jadwal")
      .map((sid) => {
        const s = staffById(sid);
        const step = t.steps[sid];
        const open = openSteps.has(sid) || (openSteps.size === 0 && sid === "editor" && step.output);
        return `<details class="step" data-step="${sid}" ${open ? "open" : ""}>
          <summary>${s.emoji} ${esc(s.name)} (${esc(s.role)}): ${STEP_LABEL[step.status]}</summary>
          ${step.output ? `<pre>${esc(step.output)}</pre>` : ""}
        </details>`;
      })
      .join("")}`;
}

// ---------- event ----------
$("#new-task").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api("/api/tasks", { method: "POST", body: Object.fromEntries(f) });
    e.target.reset();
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

// ---------- chat ----------
let chat = { staffId: null, messages: [] };
const histories = {};

function renderChat() {
  $("#chat-log").innerHTML = chat.messages
    .map((m) => `<div class="bubble ${m.role}"><pre>${esc(m.content)}</pre></div>`)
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
    const { reply } = await api("/api/chat", {
      method: "POST",
      body: { staffId: chat.staffId, messages: chat.messages.slice(0, -1) },
    });
    chat.messages[chat.messages.length - 1].content = reply;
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
