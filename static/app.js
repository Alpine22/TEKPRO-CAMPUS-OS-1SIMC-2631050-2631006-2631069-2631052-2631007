"use strict";

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ikon = (nama) => `<svg class="i" aria-hidden="true"><use href="#i-${nama}"/></svg>`;
const DATA = JSON.parse($("#data-awal").textContent);

async function api(url, opsi = {}) {
  let res;
  try {
    res = await fetch(url, {
      method: opsi.method || "GET",
      headers: opsi.body ? { "Content-Type": "application/json" } : {},
      body: opsi.body ? JSON.stringify(opsi.body) : undefined,
    });
  } catch (e) {
    throw new Error("Can't reach the server. Make sure python app.py is still running.");
  }
  let data = {};
  try { data = await res.json(); } catch (e) { }
  if (data.perlu_masuk) location.href = "/masuk";
  if (!res.ok && !data.jawaban) throw new Error(data.error || `Server error (${res.status}).`);
  return data;
}

const HARI = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HARI3 = HARI.map((h) => h.slice(0, 3));
const BULAN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const BULAN3 = BULAN.map((b) => b.slice(0, 3));
const pad = (n) => String(n).padStart(2, "0");
const keIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dariIso = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const hariIni = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const geser = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const waktuDue = (t) => new Date(`${t.deadline.slice(0, 10)}T${t.jam_deadline || "23:59"}:00`).getTime();

const tglPendek = (iso) => { const d = dariIso(iso); return `${BULAN3[d.getMonth()]} ${d.getDate()}`; };
const tglHari = (iso) => { const d = dariIso(iso); return `${HARI3[d.getDay()]}, ${BULAN3[d.getMonth()]} ${d.getDate()}`; };
const tglTahun = (iso) => { const d = dariIso(iso); return `${BULAN3[d.getMonth()]} ${pad(d.getDate())}, ${d.getFullYear()}`; };
const tglPanjang = (d) => `${BULAN[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
function jam12(hhmm) {
  const [h, m] = String(hhmm || "23:59").split(":").map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}`;
}
function dueRelatif(t) {
  const n = t.sisa_hari;
  const jam = t.jam_deadline && t.jam_deadline !== "23:59" ? jam12(t.jam_deadline) : "";
  if (t.lewat && !t.selesai) return n < 0 ? `Overdue ${-n}d` : "Overdue";
  const hari = n === 0 ? "Today" : n === 1 ? "Tomorrow" : n > 1 && n < 7 ? HARI[dariIso(t.deadline).getDay()] : tglPendek(t.deadline);
  return jam ? `${hari}, ${jam}` : hari;
}
const fmtJam = (x) => `${Math.round(Number(x) * 10) / 10}h`;
function fmtDurasi(menit) {
  const m = Math.round(menit || 0);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
}
const jamak = (n, kata) => `${n} ${kata}${n === 1 ? "" : "s"}`;
const tanggalDibuat = (t) => {
  const d = new Date(String(t.dibuat || "").replace(" ", "T") + "Z");
  return isNaN(d) ? null : d;
};

const BULAN_RE = "(jan(?:uary|uari)?|feb(?:ruary|ruari)?|mar(?:ch|et)?|apr(?:il)?|may|mei|jun(?:e|i)?|jul(?:y|i)?|aug(?:ust)?|agu(?:stus)?|agt|ags|sep(?:t|tember)?|oct(?:ober)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?|des(?:ember)?)\\.?";
const BULAN_ANGKA = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, agt: 8, ags: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12 };
const HARI_ANGKA = { sunday: 0, minggu: 0, ahad: 0, monday: 1, senin: 1, tuesday: 2, selasa: 2, wednesday: 3, rabu: 3,
  thursday: 4, kamis: 4, friday: 5, jumat: 5, saturday: 6, sabtu: 6 };

function rapikanMatkul(mentah, daftar) {
  const nama = mentah.replace(/[_-]+/g, " ").trim();
  const ada = daftar.find((m) => m.toLowerCase() === nama.toLowerCase());
  if (ada) return ada;
  return nama === nama.toLowerCase() ? nama.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : nama;
}

function parseCepat(teks, opsi = {}) {
  const sekarang = opsi.sekarang || new Date();
  const h0 = new Date(sekarang);
  h0.setHours(0, 0, 0, 0);
  let s = ` ${teks.replace(/[,;]/g, " $& ")} `; // space out commas so "Rabu," and "!medium," still match
  const hasil = { judul: "", matkul: "", deadline: null, jam_deadline: "23:59", deadlineOtomatis: false, prioritas: 2, estimasi_jam: 2 };
  let adaJam = false;
  const potong = (re, fn) => {
    const m = s.match(re);
    if (!m || fn(m) === false) return false;
    s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`;
    return true;
  };
  const setJam = (j, mnt) => {
    if (j > 23 || mnt > 59) return false;
    hasil.jam_deadline = `${pad(j)}:${pad(mnt)}`;
    adaJam = true;
    return true;
  };
  const setTanggal = (d, m, y) => {
    if (!m || m > 12 || d < 1 || d > 31) return null;
    let tahun = y ? Number(y) : h0.getFullYear();
    if (tahun < 100) tahun += 2000;
    let t = new Date(tahun, m - 1, d);
    if (t.getMonth() !== m - 1) return null;
    if (!y && t < geser(h0, -60)) t = new Date(tahun + 1, m - 1, d);
    return t;
  };

  potong(/\s#([\p{L}\p{N}_-]+)/u, (m) => { hasil.matkul = rapikanMatkul(m[1], opsi.matkul || []); });
  potong(/\s!(!*)(high|tinggi|penting|urgent|medium|med|sedang|low|rendah|santai)?(?=\s)/i, (m) => {
    const w = (m[2] || "").toLowerCase();
    hasil.prioritasDiketik = true;
    hasil.prioritas = ["low", "rendah", "santai"].includes(w) ? 1 : ["medium", "med", "sedang"].includes(w) ? 2 : 3;
  });
  potong(/\s(\d+(?:[.,]\d+)?)\s?(?:h|hr|hrs|hour|hours|j|jam)(?=\s)/i, (m) => {
    hasil.estimasi_jam = Math.max(0.5, Math.round(parseFloat(m[1].replace(",", ".")) * 2) / 2);
  });
  potong(/\s(\d+)\s?(?:m|min|mins|minutes|mnt|menit)(?=\s)/i, (m) => {
    hasil.estimasi_jam = Math.max(0.5, Math.round((Number(m[1]) / 60) * 2) / 2);
  });
  potong(/\s(?:at\s+|jam\s+|pukul\s+)?(\d{1,2})(?:[.:](\d{2}))?\s?(am|pm|a\.m\.|p\.m\.)(?=\s)/i, (m) => {
    let j = Number(m[1]);
    if (j < 1 || j > 12) return false;
    if (j === 12) j = 0;
    if (m[3][0].toLowerCase() === "p") j += 12;
    return setJam(j, Number(m[2] || 0));
  });
  potong(/\s(?:jam|jm|pukul|pkl|at)\.?\s?(\d{1,2})(?:[.:](\d{2}))?(?:\s+(pagi|siang|sore|malam))?(?=\s)/i, (m) => {
    let j = Number(m[1]);
    const w = (m[3] || "").toLowerCase();
    if ((w === "sore" || w === "malam") && j < 12) j += 12;
    if (w === "siang" && j < 11) j += 12;
    if (w === "pagi" && j === 12) j = 0;
    return setJam(j, Number(m[2] || 0));
  });
  potong(/\s(\d{1,2}):(\d{2})(?=\s)/, (m) => setJam(Number(m[1]), Number(m[2])));

  const hariBerikut = (nama, boleHariIni) => {
    const target = HARI_ANGKA[nama.toLowerCase().replace("'", "")];
    const selisih = (target - h0.getDay() + 7) % 7;
    return geser(h0, selisih || (boleHariIni ? 0 : 7));
  };
  const aturan = [
    [/\s(?:today|hari ini|hr ini)(?=\s)/i, () => h0],
    [/\s(?:day after tomorrow|lusa)(?=\s)/i, () => geser(h0, 2)],
    [/\s(?:tomorrow|tmrw|tmr|besok|bsk)(?=\s)/i, () => geser(h0, 1)],
    [/\s(?:next week|minggu depan|mgg depan)(?=\s)/i, () => geser(h0, 7)],
    [/\s(?:in\s+)?(\d{1,3})\s?(?:days?|hari)(?:\s+lagi)?(?=\s)/i, (m) => geser(h0, Number(m[1]))],
    [/\s(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s)/, (m) => setTanggal(+m[1], +m[2], m[3])],
    [/\s(\d{1,2})-(\d{1,2})-(\d{4})(?=\s)/, (m) => setTanggal(+m[1], +m[2], m[3])],
    [new RegExp(`\\s(\\d{1,2})(?:st|nd|rd|th)?\\s+${BULAN_RE}(?:\\s+(\\d{4}))?(?=[\\s,])`, "i"),
      (m) => setTanggal(+m[1], BULAN_ANGKA[m[2].toLowerCase().slice(0, 3)], m[3])],
    [new RegExp(`\\s${BULAN_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?=[\\s,])`, "i"),
      (m) => setTanggal(+m[2], BULAN_ANGKA[m[1].toLowerCase().slice(0, 3)], m[3])],
    [/\s(?:on\s+|next\s+|this\s+|hari\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|senin|selasa|rabu|kamis|jum'?at|sabtu|minggu|ahad)(?:\s+depan)?(?=\s)/i,
      (m) => hariBerikut(m[1], /^\s*this\s/i.test(m[0]))],
  ];
  for (const [re, fn] of aturan) {
    let tgl = null;
    if (potong(re, (m) => { tgl = fn(m); if (!tgl) return false; })) { hasil.deadline = keIso(tgl); break; }
  }
  if (!hasil.deadline) {
    if (adaJam) {
      const [j, mnt] = hasil.jam_deadline.split(":").map(Number);
      const hariIniJamItu = new Date(h0); hariIniJamItu.setHours(j, mnt);
      hasil.deadline = keIso(hariIniJamItu > sekarang ? h0 : geser(h0, 1));
    } else {
      hasil.deadline = keIso(geser(h0, 7));
      hasil.deadlineOtomatis = true;
    }
  }

  let judul = s.split(/[,;]/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean).join(", ");
  const sambung = /(?:^|\s)(?:dl|deadline|due|by|on|at|before|this|next|in|sebelum|sblm|pada|untuk|utk|tgl|tanggal)$/i;
  for (let i = 0; i < 3; i++) judul = judul.replace(sambung, "").replace(/[,;:–-]+$/, "").trim();
  judul = judul.replace(/^(?:due|deadline|dl)\b[\s:–-]*/i, "").trim();
  hasil.judul = judul.charAt(0).toUpperCase() + judul.slice(1);
  return hasil;
}

const PRIO = { 3: { label: "High", cls: "p-high", dot: "d-high" }, 2: { label: "Medium", cls: "p-medium", dot: "d-medium" }, 1: { label: "Low", cls: "p-low", dot: "d-low" } };
const prio = (t) => PRIO[t.prioritas] || PRIO[2];
const STATUS = { belum: { label: "To Do", cls: "s-todo" }, proses: { label: "In Progress", cls: "s-progress" }, selesai: { label: "Completed", cls: "s-done" } };
const statusTugas = (t) => (t.selesai ? "selesai" : t.status === "proses" ? "proses" : "belum");
const badgePrio = (t) => `<span class="badge ${prio(t).cls}">${prio(t).label}</span>`;
const badgeStatus = (t) => `<span class="badge wide ${STATUS[statusTugas(t)].cls}">${STATUS[statusTugas(t)].label}</span>`;

const S = {
  me: DATA.me,
  stats: null,
  tugas: [],
  matkul: [],
  rank: new Map(),
  dimuat: 0,
  rute: null,
  kembali: "#dashboard",
  filter: { status: "semua", cari: "", matkul: "", prioritas: "" },
  calBulan: new Date(hariIni().getFullYear(), hariIni().getMonth(), 1),
  calMode: "bulan",
  baruId: null,
  isiAwal: null,
  riwayat: [],
  mengirim: false,
  penjelasan: null,
  lanjutan: null,
  chatTask: null,
};
const tugasAktif = () => S.tugas.filter((t) => !t.selesai);
const cariTugas = (id) => S.tugas.find((t) => t.id === Number(id));
function hitung() {
  const n = { total: S.tugas.length, belum: 0, proses: 0, selesai: 0 };
  S.tugas.forEach((t) => { n[statusTugas(t)] += 1; });
  return n;
}

async function muatData() {
  const [tugas, stats] = await Promise.all([api("/api/tasks?status=semua"), api("/api/stats")]);
  const aktif = tugas.filter((t) => !t.selesai);
  const selesai = tugas.filter((t) => t.selesai).sort((a, b) => String(b.selesai_pada || "").localeCompare(String(a.selesai_pada || "")));
  S.tugas = [...aktif, ...selesai];
  S.rank = new Map(aktif.map((t, i) => [t.id, i + 1]));
  S.stats = stats;
  S.matkul = [...new Set(tugas.map((t) => t.matkul).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("#daftar-matkul").innerHTML = S.matkul.map((m) => `<option value="${esc(m)}"></option>`).join("");
  S.dimuat = Date.now();
  cekPengingat();
}
async function segarkan() {
  try { await muatData(); } catch (e) { toast(e.message); return; }
  renderHalaman(false);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - S.dimuat > 5 * 60000) segarkan();
});

const mqGelap = window.matchMedia("(prefers-color-scheme: dark)");
function pasangTema(pref) {
  const gelap = pref === "dark" || (pref === "system" && mqGelap.matches);
  document.documentElement.dataset.tema = gelap ? "dark" : "light";
  $('meta[name="theme-color"]').setAttribute("content", gelap ? "#121211" : "#F4F3F0");
  try { localStorage.setItem("tema", pref); } catch (e) { }
}
mqGelap.addEventListener("change", () => { if (S.me.tema === "system") pasangTema("system"); });

const HALAMAN = {
  dashboard: { el: "dashboard", nav: "dashboard", judul: "Dashboard", sub: "Here's what's happening with your academic tasks.", render: renderDashboard },
  tasks: { el: "tasks", nav: "tasks", judul: "My Tasks", sub: "Manage your assignments and keep every deadline in sight.", render: renderTasks },
  new: { el: "form", nav: "tasks", judul: "Add Task", sub: "Add an assignment and choose how you want to prioritize it.", render: bukaForm, form: true },
  edit: { el: "form", nav: "tasks", judul: "Edit Task", sub: "Update the assignment details and how you want to prioritize it.", render: bukaForm, form: true },
  task: { el: "detail", nav: "tasks", judul: "Task Details", sub: "Review assignment information and update its progress.", render: renderDetail },
  calendar: { el: "calendar", nav: "calendar", judul: "Calendar", sub: "Plan your academic week and keep upcoming deadlines visible.", render: renderKalender },
  focus: { el: "focus", nav: "focus", judul: "Focus Time", sub: "Create space for focused study sessions.", render: renderFokus },
  assistant: { el: "assistant", nav: "assistant", judul: "AI Assistant", sub: "Ask about any assignment and get a clear, step-by-step explanation.", render: renderAsisten },
  profile: { el: "profile", nav: "profile", judul: "Profile & Settings", sub: "Manage your personal and application preferences.", render: renderProfil },
};
const hashRute = (r) => `#${r.nama}${r.param ? `/${r.param}` : ""}`;
function bacaRute() {
  const [nama, param] = decodeURIComponent(location.hash.slice(1)).split("/");
  return HALAMAN[nama] ? { nama, param: param || null } : { nama: "dashboard", param: null };
}
function pergi(hash) {
  if (location.hash === hash) buka();
  else location.hash = hash;
}

function buka() {
  const r = bacaRute();
  const lama = S.rute;
  const pindah = !lama || hashRute(lama) !== hashRute(r);
  if (lama && pindah && !HALAMAN[lama.nama].form) S.kembali = hashRute(lama);
  S.rute = r;
  const h = HALAMAN[r.nama];
  $$(".view").forEach((v) => { v.hidden = v.id !== `view-${h.el}`; });
  $$(".nav a").forEach((a) => {
    const on = a.dataset.nav === h.nav;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("#page-title").textContent = h.judul;
  $("#page-sub").textContent = h.sub;
  document.body.classList.remove("nav-open");
  tutupPopover();
  if (pindah) window.scrollTo(0, 0);
  renderHalaman(true);
  S.baruId = null;
  tampilkanTimer();
}
window.addEventListener("hashchange", buka);

function renderHalaman(dariRute) {
  const h = HALAMAN[S.rute.nama];
  if (h.form && !dariRute) return;
  h.render();
}

$("#btn-menu").addEventListener("click", (e) => {
  e.stopPropagation();
  document.body.classList.toggle("nav-open");
});
document.addEventListener("click", (e) => {
  if (document.body.classList.contains("nav-open") && !e.target.closest("#sidebar")) document.body.classList.remove("nav-open");
});

function renderDashboard() {
  const st = S.stats;
  if (!st) return;
  const jam = new Date().getHours();
  const sapa = jam < 12 ? "Good morning" : jam < 18 ? "Good afternoon" : "Good evening";
  $("#greet-title").textContent = `${sapa}, ${st.nama}!`;
  const bagian = [];
  if (st.selesai_hari_ini) bagian.push(`finished ${jamak(st.selesai_hari_ini, "task")}`);
  if (st.fokus_menit_hari_ini) bagian.push(`focused for ${fmtDurasi(st.fokus_menit_hari_ini)}`);
  let sub = bagian.length ? `Today you ${bagian.join(" and ")}.` : "Stay focused — every small step moves you forward.";
  if (st.streak) sub += st.aktif_hari_ini ? ` You're on a ${st.streak}-day streak.` : ` Finish one thing today to keep your ${st.streak}-day streak.`;
  $("#greet-sub").textContent = sub;

  const aktif = tugasAktif();
  const top = aktif[0];
  const target = (S.me.jam_belajar_per_hari || 3) * 60;
  const persen = Math.min(100, Math.round((st.fokus_menit_hari_ini / target) * 100));
  const keliling = 2 * Math.PI * 42;
  const cincin = `
    <div class="hero-ring">
      <div class="ring" role="img" aria-label="${persen}% of today's study goal">
        <svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="42" fill="none" stroke="var(--ring-track)" stroke-width="8"/>
          <circle cx="48" cy="48" r="42" fill="none" stroke="var(--ring-fill)" stroke-width="8" stroke-linecap="round"
            stroke-dasharray="${keliling}" stroke-dashoffset="${keliling * (1 - persen / 100)}"/></svg>
        <b class="num">${persen}%</b>
      </div>
      <p>${fmtDurasi(st.fokus_menit_hari_ini)} focused<small>of ${fmtJam(S.me.jam_belajar_per_hari)} daily goal</small></p>
    </div>`;
  if (top) {
    const ket = [kalimatDue(top), top.matkul, top.sisa_jam > 0 ? `About ${fmtJam(top.sisa_jam)} of work left.` : ""].filter(Boolean);
    $("#hero").innerHTML = `
      <div>
        <p class="hero-label">${top.lewat ? "Overdue, do this first" : "Next up"}</p>
        <h2 class="hero-title"><a href="#task/${top.id}">${esc(top.judul)}</a></h2>
        <p class="hero-text">${esc(ket.join(". ").replace(/\.\./g, "."))}</p>
        <div class="hero-actions">
          <button type="button" class="btn btn-light" data-fokus="${top.id}">${ikon("play")}Start focus</button>
          <button type="button" class="btn btn-clear" data-jelaskan="${top.id}">${ikon("sparkle")}Explain task</button>
        </div>
      </div>${cincin}`;
  } else {
    $("#hero").innerHTML = `
      <div>
        <p class="hero-label">All clear</p>
        <h2 class="hero-title">Nothing due right now.</h2>
        <p class="hero-text">Add your next assignment and Campus OS will sort it by deadline and priority.</p>
        <div class="hero-actions"><a class="btn btn-light" href="#new">${ikon("plus")}Add New Task</a></div>
      </div>${cincin}`;
  }

  const n = hitung();
  $("#dash-stats").innerHTML = [
    ["semua", "Total Tasks", "clipboard", "ic-accent", n.total],
    ["belum", "To Do", "clock", "ic-orange", n.belum],
    ["proses", "In Progress", "trend", "ic-accent", n.proses],
    ["selesai", "Completed", "check-circle", "ic-green", n.selesai],
  ].map(([f, label, ic, warna, nilai]) => `
    <a class="card stat" href="#tasks" data-filter="${f}">
      <div class="stat-top"><span class="stat-ic ${warna}">${ikon(ic)}</span><span class="stat-label">${label}</span></div>
      <p class="stat-value num">${nilai}</p>
    </a>`).join("");

  const dekat = aktif.slice().sort((a, b) => waktuDue(a) - waktuDue(b)).slice(0, 5);
  $("#dash-upcoming").innerHTML = dekat.length ? `
    <table class="table responsive">
      <thead><tr><th>Task</th><th>Subject</th><th>Due date</th><th>Priority</th></tr></thead>
      <tbody>${dekat.map((t) => `
        <tr class="dash-row" data-buka="${t.id}">
          <td class="c-title"><a class="t-title" href="#task/${t.id}">${esc(t.judul)}</a></td>
          <td class="c-subject">${esc(t.matkul) || '<span class="muted">No subject</span>'}</td>
          <td class="c-due${t.lewat ? " due-late" : ""}">${dueRelatif(t)}</td>
          <td class="c-prio">${badgePrio(t)}</td>
        </tr>`).join("")}</tbody>
    </table>` : `<div class="empty"><b>No upcoming deadlines</b>Tasks you add show up here, closest deadline first.</div>`;

  const senin = geser(hariIni(), -((hariIni().getDay() + 6) % 7));
  const minggu = geser(senin, 6);
  const pekan = S.tugas.filter((t) => { const d = dariIso(t.deadline); return d >= senin && d <= minggu; });
  const beres = pekan.filter((t) => t.selesai).length;
  const pctPekan = pekan.length ? Math.round((beres / pekan.length) * 100) : 0;
  $("#dash-progress").innerHTML = `
    <h2 class="card-title">Study Progress</h2>
    <p class="progress-big num">${pctPekan}%</p>
    <div class="bar" role="progressbar" aria-label="Tasks due this week completed" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctPekan}"><span style="width:${pctPekan}%"></span></div>
    <p class="tip">${pekan.length ? `${beres} of ${jamak(pekan.length, "task")} due this week completed` : "No tasks due this week"}</p>
    <div class="kv"><span>Focused today</span><b>${fmtDurasi(st.fokus_menit_hari_ini)}</b></div>
    <div class="kv"><span>Study streak</span><b>${jamak(st.streak, "day")}</b></div>`;
  renderToken();
}
function kalimatDue(t) {
  const jam = t.jam_deadline !== "23:59" ? ` at ${jam12(t.jam_deadline)}` : "";
  if (t.lewat) return t.sisa_hari < 0 ? `Overdue by ${jamak(-t.sisa_hari, "day")}` : `Was due today${jam}`;
  if (t.sisa_hari === 0) return `Due today${jam}`;
  if (t.sisa_hari === 1) return `Due tomorrow${jam}`;
  return `Due ${tglHari(t.deadline)}${jam}`;
}
$("#dash-stats").addEventListener("click", (e) => {
  const a = e.target.closest("[data-filter]");
  if (a) { S.filter = { status: a.dataset.filter, cari: "", matkul: "", prioritas: "" }; }
});
$("#dash-upcoming").addEventListener("click", (e) => {
  const tr = e.target.closest("[data-buka]");
  if (tr && !e.target.closest("a")) pergi(`#task/${tr.dataset.buka}`);
});
$("#hero").addEventListener("click", (e) => {
  const f = e.target.closest("[data-fokus]");
  const j = e.target.closest("[data-jelaskan]");
  if (f) fokusUntuk(Number(f.dataset.fokus));
  if (j) jelaskan(cariTugas(j.dataset.jelaskan));
});

const inputCepat = $("#quick-input");
const parse = (teks) => parseCepat(teks, { matkul: S.matkul });
function renderToken() {
  const teks = inputCepat.value.trim();
  const box = $("#quick-tokens");
  if (!teks) { box.innerHTML = ""; return; }
  const p = parse(teks);
  box.innerHTML = [
    `<span class="token"><em>Due</em>${tglHari(p.deadline)}${p.jam_deadline !== "23:59" ? `, ${jam12(p.jam_deadline)}` : ""}${p.deadlineOtomatis ? " (default)" : ""}</span>`,
    p.matkul ? `<span class="token"><em>Subject</em>${esc(p.matkul)}</span>` : "",
    p.prioritasDiketik ? `<span class="token"><em>Priority</em>${PRIO[p.prioritas].label}</span>` : "",
    `<span class="token"><em>Effort</em>${fmtJam(p.estimasi_jam)}</span>`,
  ].join("");
}
inputCepat.addEventListener("input", renderToken);
$("#quick-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const teks = inputCepat.value.trim();
  if (!teks) { inputCepat.focus(); return; }
  const p = parse(teks);
  if (!p.judul) { toast("Write the task name too, e.g. Lab report tomorrow."); return; }
  let baru;
  try {
    baru = await api("/api/tasks", { method: "POST", body: { judul: p.judul, matkul: p.matkul, deadline: p.deadline, jam_deadline: p.jam_deadline, prioritas: p.prioritas, estimasi_jam: p.estimasi_jam } });
  } catch (err) { toast(err.message); return; }
  inputCepat.value = "";
  await segarkan();
  const urutan = S.rank.get(baru.id);
  toast(urutan === 1 ? "Added. It's now the most urgent task." : `Added as #${urutan} in your queue.`,
    { aksi: "View", onAksi: () => pergi(`#task/${baru.id}`) });
});
$("#btn-add-full").addEventListener("click", () => {
  const teks = inputCepat.value.trim();
  S.isiAwal = teks ? parse(teks) : null;
  if (teks) inputCepat.value = "";
});

function renderTasks() {
  const n = hitung();
  $("#tasks-stats").innerHTML = [["Total Tasks", n.total], ["To Do", n.belum], ["In Progress", n.proses], ["Completed", n.selesai]]
    .map(([label, nilai]) => `<div class="card stat"><p class="stat-label">${label}</p><p class="stat-value num">${nilai}</p></div>`).join("");
  const f = S.filter;
  $("#tabs").innerHTML = [["semua", "All Tasks", n.total], ["belum", "To Do", n.belum], ["proses", "In Progress", n.proses], ["selesai", "Completed", n.selesai]]
    .map(([v, label, jml]) => `<button type="button" class="tab${f.status === v ? " on" : ""}" role="tab" aria-selected="${f.status === v}" data-status="${v}">${label}<span class="n">${jml}</span></button>`).join("");
  if (f.matkul && !S.matkul.includes(f.matkul)) f.matkul = "";
  $("#f-matkul").innerHTML = `<option value="">Subject</option>${S.matkul.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("")}`;
  $("#f-matkul").value = f.matkul;
  $("#f-prio").value = f.prioritas;
  if ($("#f-cari").value !== f.cari) $("#f-cari").value = f.cari;
  renderBaris();
}
function renderBaris() {
  const f = S.filter;
  const q = f.cari.trim().toLowerCase();
  const daftar = S.tugas.filter((t) =>
    (f.status === "semua" || statusTugas(t) === f.status)
    && (!f.matkul || t.matkul === f.matkul)
    && (!f.prioritas || String(t.prioritas) === f.prioritas)
    && (!q || `${t.judul} ${t.matkul} ${t.deskripsi}`.toLowerCase().includes(q)));
  $("#task-rows").innerHTML = daftar.map((t) => {
    const done = Boolean(t.selesai);
    const label = done ? `Mark "${t.judul}" as not done` : `Mark "${t.judul}" as completed`;
    const langkah = t.langkah_total ? ` • ${t.langkah_selesai}/${t.langkah_total} steps` : "";
    return `
    <tr class="${done ? "done" : ""}${t.id === S.baruId ? " row-new" : ""}" data-id="${t.id}">
      <td><button type="button" class="checkbox${done ? " on" : ""}" data-aksi="centang" aria-pressed="${done}" aria-label="${esc(label)}">${ikon("check")}</button></td>
      <td class="c-title"><a class="t-title" href="#task/${t.id}">${esc(t.judul)}</a><span class="t-sub">${esc(t.matkul || "No subject")}${langkah}</span></td>
      <td class="c-due"><span class="${t.lewat && !done ? "due-late" : ""}">${tglTahun(t.deadline)}</span>
        <span class="t-sub${t.lewat && !done ? " due-late" : ""}">${done ? `Done${t.selesai_pada ? ` ${tglPendek(t.selesai_pada)}` : ""}` : dueRelatif(t)}</span></td>
      <td class="c-prio">${badgePrio(t)}</td>
      <td class="c-status">${badgeStatus(t)}</td>
      <td class="c-more col-more"><button type="button" class="icon-btn more-btn" data-aksi="lain" aria-haspopup="menu" aria-label="More actions for ${esc(t.judul)}">${ikon("more")}</button></td>
    </tr>`;
  }).join("");
  const menyaring = f.status !== "semua" || f.matkul || f.prioritas || q;
  $("#tasks-empty").innerHTML = daftar.length ? "" : menyaring
    ? `<div class="empty"><b>No tasks match these filters.</b>Try another word or show everything again.<br><button type="button" class="btn btn-outline" data-reset>Clear filters</button></div>`
    : `<div class="empty"><b>No tasks yet</b>Add your first assignment and Campus OS will sort it by deadline and priority.<br><a class="btn btn-primary" href="#new">${ikon("plus")}Add New Task</a></div>`;
}
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-status]");
  if (!b) return;
  S.filter.status = b.dataset.status;
  renderTasks();
});
$("#f-cari").addEventListener("input", (e) => { S.filter.cari = e.target.value; renderBaris(); });
$("#f-matkul").addEventListener("change", (e) => { S.filter.matkul = e.target.value; renderBaris(); });
$("#f-prio").addEventListener("change", (e) => { S.filter.prioritas = e.target.value; renderBaris(); });
$("#tasks-empty").addEventListener("click", (e) => {
  if (!e.target.closest("[data-reset]")) return;
  S.filter = { status: "semua", cari: "", matkul: "", prioritas: "" };
  renderTasks();
});
$("#task-rows").addEventListener("click", (e) => {
  const tr = e.target.closest("tr[data-id]");
  const t = tr && cariTugas(tr.dataset.id);
  if (!t) return;
  const aksi = e.target.closest("[data-aksi]")?.dataset.aksi;
  if (aksi === "centang") setSelesai(t, !t.selesai);
  else if (aksi === "lain") bukaPopover(e.target.closest("[data-aksi]"), t);
  else if (!e.target.closest("a")) pergi(`#task/${t.id}`);
});

const pop = $("#popover");
function bukaPopover(tombol, t) {
  pop.innerHTML = `
    <a class="menu-item" role="menuitem" href="#task/${t.id}">${ikon("list")}Open details</a>
    <a class="menu-item" role="menuitem" href="#edit/${t.id}">${ikon("edit")}Edit</a>
    ${t.selesai ? "" : `<button type="button" class="menu-item" role="menuitem" data-pop="fokus">${ikon("play")}Start focus</button>`}
    <button type="button" class="menu-item" role="menuitem" data-pop="jelaskan">${ikon("sparkle")}Explain with AI</button>
    <button type="button" class="menu-item danger" role="menuitem" data-pop="hapus">${ikon("trash")}Delete</button>`;
  pop.dataset.id = t.id;
  pop.hidden = false;
  const r = tombol.getBoundingClientRect();
  const atas = r.bottom + 6 + pop.offsetHeight > window.innerHeight ? r.top - pop.offsetHeight - 6 : r.bottom + 6;
  pop.style.top = `${Math.max(8, atas)}px`;
  pop.style.left = `${Math.max(8, r.right - pop.offsetWidth)}px`;
  tombol.setAttribute("aria-expanded", "true");
  pop.firstElementChild.focus({ preventScroll: true });
}
function tutupPopover() {
  if (pop.hidden) return;
  pop.hidden = true;
  $$('[data-aksi="lain"][aria-expanded="true"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
}
pop.addEventListener("click", (e) => {
  const t = cariTugas(pop.dataset.id);
  const aksi = e.target.closest("[data-pop]")?.dataset.pop;
  tutupPopover();
  if (!t || !aksi) return;
  if (aksi === "fokus") fokusUntuk(t.id);
  if (aksi === "jelaskan") jelaskan(t);
  if (aksi === "hapus") hapusTugas(t);
});
document.addEventListener("click", (e) => { if (!e.target.closest("#popover, [data-aksi='lain']")) tutupPopover(); });
window.addEventListener("resize", tutupPopover);
window.addEventListener("scroll", tutupPopover, { passive: true });

async function setSelesai(t, selesai) {
  const statusLama = t.selesai ? "proses" : statusTugas(t);
  try {
    await api(`/api/tasks/${t.id}`, { method: "PATCH", body: { selesai } });
  } catch (e) { toast(e.message); return; }
  await segarkan();
  if (selesai) rayakan(t, statusLama);
  else toast("Moved back to your active tasks.");
}

const WARNA_KONFETI = ["#D8C3A2", "#A07E5C", "#8DB08F", "#D9897D", "#D9AE55", "#BDB7AD"];
const kurangiGerak = window.matchMedia("(prefers-reduced-motion: reduce)");
let timerRayakan = null;
function rayakan(t, statusLama) {
  const sisa = tugasAktif().length;
  const hariIniSelesai = S.stats?.selesai_hari_ini || 1;
  S.dirayakan = { id: t.id, statusLama };
  $("#rayakan-judul").textContent = sisa ? "Nice work!" : "All caught up!";
  $("#rayakan-teks").textContent = !sisa ? `"${t.judul}" was the last one. Your list is clear.`
    : hariIniSelesai > 1 ? `"${t.judul}" is done. That's ${hariIniSelesai} tasks finished today.`
      : `"${t.judul}" is done. ${jamak(sisa, "task")} left.`;
  const d = $("#rayakan");
  if (!d.open) d.showModal();
  clearTimeout(timerRayakan);
  timerRayakan = setTimeout(() => { if (d.open) d.close(); }, 4500);
  if (kurangiGerak.matches) return;
  const wadah = $("#konfeti");
  wadah.innerHTML = Array.from({ length: 48 }, (_, i) => {
    const v = `--x:${Math.random() * 100}vw;--dx:${(Math.random() - 0.5) * 30}vw;--r:${Math.round(Math.random() * 720 - 360)}deg;`
      + `--t:${(1.6 + Math.random() * 1.2).toFixed(2)}s;--d:${(Math.random() * 0.3).toFixed(2)}s;--c:${WARNA_KONFETI[i % WARNA_KONFETI.length]}`;
    return `<i style="${v}"></i>`;
  }).join("");
  if (wadah.showPopover && !wadah.matches(":popover-open")) wadah.showPopover();
  setTimeout(() => { wadah.innerHTML = ""; if (wadah.hidePopover && wadah.matches(":popover-open")) wadah.hidePopover(); }, 3400);
}
$("#rayakan-undo").addEventListener("click", async () => {
  $("#rayakan").close();
  const r = S.dirayakan;
  if (!r) return;
  try {
    await api(`/api/tasks/${r.id}`, { method: "PATCH", body: { status: r.statusLama } });
  } catch (e) { toast(e.message); return; }
  toast("Undone. The task is back on your list.");
  segarkan();
});

async function hapusTugas(t) {
  try {
    await api(`/api/tasks/${t.id}`, { method: "DELETE" });
  } catch (e) { toast(e.message); return; }
  toast(`Deleted: ${t.judul}`, {
    aksi: "Undo",
    onAksi: async () => { await api(`/api/tasks/${t.id}/pulihkan`, { method: "POST" }).catch((e) => toast(e.message)); segarkan(); },
  });
  try { await muatData(); } catch (e) { }
  if (S.rute.nama === "task" || S.rute.nama === "edit") pergi("#tasks");
  else renderHalaman(false);
}

const form = $("#task-form");
let idDiedit = null;

async function bukaForm() {
  const { nama, param } = S.rute;
  let t = null;
  if (nama === "edit") {
    t = cariTugas(param);
    if (!t) {
      try { t = await api(`/api/tasks/${Number(param)}`); } catch (e) { toast("That task no longer exists."); pergi("#tasks"); return; }
    }
  }
  idDiedit = t ? t.id : null;
  const isiAwal = S.isiAwal || {};
  S.isiAwal = null;
  const tglParam = nama === "new" && /^\d{4}-\d{2}-\d{2}$/.test(param || "") ? param : null;
  const d = t || {
    judul: "", deskripsi: "", matkul: "", tautan: "", prioritas: 2, status: "belum", estimasi_jam: 2, jam_deadline: "23:59",
    ...isiAwal, deadline: tglParam || isiAwal.deadline || keIso(geser(hariIni(), 7)),
  };
  const f = form.elements;
  f.judul.value = d.judul || "";
  f.deskripsi.value = d.deskripsi || "";
  f.matkul.value = d.matkul || "";
  f.deadline.value = String(d.deadline).slice(0, 10);
  f.jam_deadline.value = d.jam_deadline || "23:59";
  f.tautan.value = d.tautan || "";
  const est = String(Number(d.estimasi_jam) || 2);
  if (![...f.estimasi_jam.options].some((o) => o.value === est)) f.estimasi_jam.add(new Option(`${est} hours`, est));
  f.estimasi_jam.value = est;
  form.querySelector(`input[name="prioritas"][value="${d.prioritas || 2}"]`).checked = true;
  form.querySelector(`input[name="status"][value="${t ? statusTugas(t) : d.status || "belum"}"]`).checked = true;
  ["judul", "deadline", "tautan"].forEach((k) => tandaiSalah(k, false));
  $("#f-simpan").textContent = t ? "Save Changes" : "Save Task";
  $("#f-batal").setAttribute("href", S.kembali || "#tasks");
  if (!t) f.judul.focus();
}
function tandaiSalah(nama, salah) {
  $(`#err-${nama}`).hidden = !salah;
  form.elements[nama].closest(".field").classList.toggle("err", salah);
  form.elements[nama].setAttribute("aria-invalid", String(salah));
  if (salah) form.elements[nama].setAttribute("aria-describedby", `err-${nama}`);
}
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = form.elements;
  const body = {
    judul: f.judul.value.trim(),
    deskripsi: f.deskripsi.value,
    matkul: f.matkul.value.trim(),
    deadline: f.deadline.value,
    jam_deadline: f.jam_deadline.value || "23:59",
    prioritas: Number(form.querySelector('input[name="prioritas"]:checked').value),
    status: form.querySelector('input[name="status"]:checked').value,
    estimasi_jam: Number(f.estimasi_jam.value),
    tautan: f.tautan.value.trim(),
  };
  const salah = { judul: !body.judul, deadline: !body.deadline, tautan: Boolean(body.tautan) && !/^https?:\/\/\S+$/i.test(body.tautan) };
  Object.entries(salah).forEach(([k, v]) => tandaiSalah(k, v));
  const pertama = Object.keys(salah).find((k) => salah[k]);
  if (pertama) { f[pertama].focus(); return; }
  const mengedit = Boolean(idDiedit);
  const sebelum = mengedit ? cariTugas(idDiedit) : null;
  let hasil;
  $("#f-simpan").disabled = true;
  try {
    hasil = await api(mengedit ? `/api/tasks/${idDiedit}` : "/api/tasks", { method: mengedit ? "PATCH" : "POST", body });
  } catch (err) {
    toast(err.message);
    return;
  } finally {
    $("#f-simpan").disabled = false;
  }
  S.baruId = hasil.id;
  try { await muatData(); } catch (err) { }
  pergi(mengedit ? `#task/${hasil.id}` : S.kembali || "#tasks");
  if (sebelum && !sebelum.selesai && body.status === "selesai") rayakan(hasil, statusTugas(sebelum));
  else toast(mengedit ? "Changes saved." : "Task added.");
});

async function renderDetail() {
  const id = Number(S.rute.param);
  let t;
  try {
    t = await api(`/api/tasks/${id}`);
  } catch (e) {
    $("#detail-main").innerHTML = `<div class="empty"><b>This task no longer exists.</b>It may have been deleted.<br><a class="btn btn-outline" href="#tasks">Back to My Tasks</a></div>`;
    $("#detail-actions").innerHTML = "";
    return;
  }
  if (S.rute.nama !== "task" || Number(S.rute.param) !== id) return;
  S.detail = t;
  const dibuat = tanggalDibuat(t);
  const link = t.tautan ? ` • <a href="${esc(t.tautan)}" target="_blank" rel="noopener noreferrer">Open assignment page ${ikon("external")}</a>` : "";
  $("#detail-main").innerHTML = `
    ${badgePrio(t)}
    <h2 class="detail-title">${esc(t.judul)}</h2>
    <p class="detail-sub">${esc(t.matkul || "No subject")}${link}</p>
    <div class="divider"></div>
    <h3 class="section-title">Description</h3>
    ${t.deskripsi ? `<p class="desc">${esc(t.deskripsi)}</p>`
      : `<p class="desc empty-desc">No description yet. Paste the instructions from your lecturer here, so the AI can explain them. <a href="#edit/${t.id}">Add description</a></p>`}
    <div class="facts">
      <div class="fact"><small>Due date</small><b class="${t.lewat && !t.selesai ? "due-late" : ""}">${tglPanjang(dariIso(t.deadline))}</b></div>
      <div class="fact"><small>Due time</small><b>${jam12(t.jam_deadline)}</b></div>
      <div class="fact"><small>Created</small><b>${dibuat ? tglPanjang(dibuat) : "-"}</b></div>
      <div class="fact"><small>Status</small>${badgeStatus(t)}</div>
      <div class="fact"><small>Estimated effort</small><b>${fmtJam(t.estimasi_jam)}</b></div>
      <div class="fact"><small>Focused so far</small><b>${fmtDurasi(t.fokus_menit)}</b></div>
    </div>
    <div class="divider"></div>
    <div class="steps-head"><h3 class="section-title" style="margin:0">Checklist</h3><small id="steps-n"></small></div>
    <ul class="steps" id="steps"></ul>
    <form class="step-add" id="step-form" autocomplete="off">
      <input id="step-input" maxlength="300" placeholder="Add a step, e.g. Find 5 journal sources" aria-label="New checklist step">
      <button type="submit" class="btn btn-outline btn-sm">${ikon("plus")}Add</button>
    </form>`;
  renderLangkah();
  $("#detail-actions").innerHTML = `
    <h2 class="card-title">Task actions</h2>
    <div class="actions">
      ${t.selesai
        ? `<button type="button" class="btn btn-outline full" data-aksi="batal-selesai">${ikon("reset")}Mark as not done</button>`
        : `<button type="button" class="btn btn-primary full" data-aksi="selesai">${ikon("check")}Mark as Completed</button>
           <button type="button" class="btn btn-outline full" data-aksi="fokus">${ikon("play")}Start focus session</button>`}
      <a class="btn btn-outline" href="#edit/${t.id}">${ikon("edit")}Edit Task</a>
      <button type="button" class="btn btn-danger" data-aksi="hapus">${ikon("trash")}Delete Task</button>
    </div>
    <div class="guidance"><h4>Priority guidance</h4><p>${esc(panduan(t))}</p></div>`;
}
function panduan(t) {
  if (t.selesai) return `Completed${t.selesai_pada ? ` on ${tglPanjang(dariIso(t.selesai_pada))}` : ""}. Nice work.`;
  if (t.lewat) return "The deadline has passed. Submit what you have as soon as you can, and check whether late work is accepted.";
  const n = t.sisa_hari;
  const sisa = t.sisa_jam;
  const perHari = fmtJam(Math.max(0.5, Math.ceil((sisa / Math.max(n, 1)) * 2) / 2));
  if (n === 0) return `Due today${t.jam_deadline !== "23:59" ? ` at ${jam12(t.jam_deadline)}` : ""}. Put other tasks aside and finish this one first.`;
  if (n === 1) return `Due tomorrow. Block about ${fmtJam(sisa || 0.5)} today so you are not rushing at the last minute.`;
  if (t.urgensi === "mendesak") return `About ${fmtJam(sisa)} of work left and only ${n} days to go. That's ${perHari} a day, so start today.`;
  if (t.prioritas === 3) return `This task is marked high priority. Starting early leaves room for revisions before it's due in ${n} days.`;
  if (n <= 6) return `Due in ${n} days. About ${perHari} a day keeps it on track.`;
  return `Plenty of time: ${n} days left. One short session this week keeps it from piling up.`;
}
function renderLangkah() {
  const t = S.detail;
  const daftar = t.langkah || [];
  const beres = daftar.filter((l) => l.selesai).length;
  $("#steps-n").textContent = daftar.length ? `${beres} of ${daftar.length} done` : "";
  $("#steps").innerHTML = daftar.length ? daftar.map((l) => `
    <li class="step${l.selesai ? " done" : ""}" data-langkah="${l.id}">
      <button type="button" class="checkbox${l.selesai ? " on" : ""}" data-aksi="centang-langkah" aria-pressed="${Boolean(l.selesai)}" aria-label="Done: ${esc(l.teks)}">${ikon("check")}</button>
      <span>${esc(l.teks)}</span>
      <button type="button" class="icon-btn" data-aksi="hapus-langkah" aria-label="Delete step: ${esc(l.teks)}">${ikon("x")}</button>
    </li>`).join("")
    : `<li class="tip" style="padding:4px 0 2px">Split the task into small steps you can tick off, or let the AI suggest them.</li>`;
}
$("#view-detail").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-aksi]");
  const t = S.detail;
  if (!b || !t) return;
  const aksi = b.dataset.aksi;
  if (aksi === "selesai") setSelesai(t, true);
  else if (aksi === "batal-selesai") setSelesai(t, false);
  else if (aksi === "fokus") fokusUntuk(t.id);
  else if (aksi === "hapus") hapusTugas(t);
  else if (aksi === "jelaskan") jelaskan(t);
  else if (aksi === "tanya") { S.chatTask = String(t.id); pergi("#assistant"); }
  else if (aksi === "pecah") pecahLangkah(t, b);
  else if (aksi === "centang-langkah" || aksi === "hapus-langkah") {
    const li = b.closest("[data-langkah]");
    const l = t.langkah.find((x) => x.id === Number(li.dataset.langkah));
    if (aksi === "hapus-langkah") {
      t.langkah = t.langkah.filter((x) => x !== l);
      renderLangkah();
      api(`/api/langkah/${l.id}`, { method: "DELETE" }).then(segarkanDiam).catch((err) => toast(err.message));
      return;
    }
    l.selesai = l.selesai ? 0 : 1;
    renderLangkah();
    $(`[data-langkah="${l.id}"] .checkbox`)?.focus();
    try { await api(`/api/langkah/${l.id}`, { method: "PATCH", body: { selesai: Boolean(l.selesai) } }); } catch (err) { toast(err.message); }
    segarkanDiam();
    if (l.selesai && !t.selesai && t.langkah.every((x) => x.selesai)) {
      toast("All steps done. Mark the task as completed?", { aksi: "Complete", onAksi: () => setSelesai(t, true) });
    }
  }
});
const segarkanDiam = () => muatData().catch(() => {});
$("#view-detail").addEventListener("submit", async (e) => {
  if (e.target.id !== "step-form") return;
  e.preventDefault();
  const input = $("#step-input");
  const teks = input.value.trim();
  if (!teks) { input.focus(); return; }
  try {
    S.detail.langkah = await api(`/api/tasks/${S.detail.id}/langkah`, { method: "POST", body: { teks } });
  } catch (err) { toast(err.message); return; }
  input.value = "";
  renderLangkah();
  input.focus();
  segarkanDiam();
});
async function pecahLangkah(t, tombol) {
  const asli = tombol.innerHTML;
  tombol.disabled = true;
  tombol.innerHTML = `${ikon("sparkle")}Thinking...`;
  try {
    const lama = (t.langkah || []).length;
    t.langkah = await api(`/api/ai/langkah/${t.id}`, { method: "POST" });
    if (S.detail === t) renderLangkah();
    toast(`Added ${jamak(t.langkah.length - lama, "step")} from the AI. Edit or delete any that don't fit.`);
    segarkanDiam();
  } catch (err) {
    toast(err.message);
  } finally {
    tombol.disabled = false;
    tombol.innerHTML = asli;
  }
}

function renderKalender() {
  const rencana = S.calMode === "rencana";
  $$(".seg [data-mode]").forEach((b) => {
    const on = b.dataset.mode === S.calMode;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  });
  $("#cal-bulan").hidden = rencana;
  $("#cal-rencana").hidden = !rencana;
  $("#cal-geser").hidden = rencana;

  const dekat = tugasAktif().sort((a, b) => waktuDue(a) - waktuDue(b)).slice(0, 6);
  $("#cal-upcoming").innerHTML = dekat.length ? dekat.map((t) => `
    <li class="up-item"><span class="dot ${prio(t).dot}"></span>
      <div><a href="#task/${t.id}">${esc(t.judul)}</a><small class="${t.lewat ? "due-late" : ""}">${t.lewat ? "Overdue" : tglPendek(t.deadline)} • ${prio(t).label}</small></div></li>`).join("")
    : `<li class="tip">Nothing coming up.</li>`;

  if (rencana) { renderRencana(); return; }
  const b = S.calBulan;
  $("#cal-judul").textContent = `${BULAN[b.getMonth()]} ${b.getFullYear()}`;
  const perTanggal = new Map();
  S.tugas.forEach((t) => {
    const k = t.deadline.slice(0, 10);
    if (!perTanggal.has(k)) perTanggal.set(k, []);
    perTanggal.get(k).push(t);
  });
  const jumlah = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
  const awal = b.getDay();
  const hi = keIso(hariIni());
  const sel = [];
  for (let i = 0; i < awal; i++) sel.push('<div class="day out" aria-hidden="true"></div>');
  for (let d = 1; d <= jumlah; d++) {
    const iso = keIso(new Date(b.getFullYear(), b.getMonth(), d));
    const daftar = (perTanggal.get(iso) || []).sort((x, y) => x.selesai - y.selesai || waktuDue(x) - waktuDue(y));
    sel.push(`
      <div class="day${iso === hi ? " today" : ""}" data-tgl="${iso}">
        <button type="button" class="day-num" data-tambah="${iso}" aria-label="${tglPanjang(dariIso(iso))}: add a task due this day${daftar.length ? ` (${jamak(daftar.length, "task")} already)` : ""}">${d}</button>
        ${daftar.map((t) => `<button type="button" class="chip ${t.selesai ? "done" : prio(t).cls}" data-id="${t.id}" title="${esc(t.judul)}">${esc(t.judul)}</button>`).join("")}
      </div>`);
  }
  while (sel.length % 7) sel.push('<div class="day out" aria-hidden="true"></div>');
  $("#cal-hari").innerHTML = sel.join("");
}
$("#cal-hari").addEventListener("click", (e) => {
  const chip = e.target.closest(".chip[data-id]");
  if (chip) { pergi(`#task/${chip.dataset.id}`); return; }
  const hari = e.target.closest(".day[data-tgl]");
  if (hari) pergi(`#new/${hari.dataset.tgl}`);
});
$("#cal-prev").addEventListener("click", () => { S.calBulan = new Date(S.calBulan.getFullYear(), S.calBulan.getMonth() - 1, 1); renderKalender(); });
$("#cal-next").addEventListener("click", () => { S.calBulan = new Date(S.calBulan.getFullYear(), S.calBulan.getMonth() + 1, 1); renderKalender(); });
$("#cal-today").addEventListener("click", () => { S.calBulan = new Date(hariIni().getFullYear(), hariIni().getMonth(), 1); renderKalender(); });
$(".seg").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mode]");
  if (b && b.dataset.mode !== S.calMode) { S.calMode = b.dataset.mode; renderKalender(); }
});

async function renderRencana() {
  $("#cal-judul").textContent = "Study plan";
  let d;
  try { d = await api("/api/jadwal"); } catch (e) { toast(e.message); return; }
  if (S.rute.nama !== "calendar" || S.calMode !== "rencana") return;
  const atas = `
    <div class="plan-top">
      <div><b>Daily study time</b><small>Spread over the next 7 days, most urgent task first.</small></div>
      <div class="stepper">
        <button type="button" data-jam="-0.5" aria-label="Less study time per day">${ikon("minus")}</button>
        <output aria-live="polite">${fmtJam(d.jam_per_hari)}</output>
        <button type="button" data-jam="0.5" aria-label="More study time per day">${ikon("plus")}</button>
      </div>
    </div>`;
  const kurang = d.kurang.length ? `
    <div class="note">${ikon("alert")}<div><b>Not enough time before some deadlines.</b>
      <ul>${d.kurang.map((k) => `<li>${esc(k.judul)}: ${fmtJam(k.kurang_jam)} short, due ${tglHari(k.deadline)}</li>`).join("")}</ul>
      Add more daily study time, or start earlier.</div></div>` : "";
  if (!d.hari.some((h) => h.sesi.length)) {
    $("#cal-rencana").innerHTML = `${atas}<div class="empty"><b>Nothing to plan yet.</b>Add tasks and your week fills in by itself.<br><a class="btn btn-primary" href="#new">${ikon("plus")}Add Task</a></div>`;
    return;
  }
  $("#cal-rencana").innerHTML = atas + kurang + d.hari.map((h, i) => {
    const tgl = dariIso(h.tanggal);
    const nama = i === 0 ? "Today" : i === 1 ? "Tomorrow" : HARI[tgl.getDay()];
    const blok = h.sesi.map((s) => {
      const t = cariTugas(s.task_id);
      return `<a class="blk ${t ? prio(t).cls : "p-medium"}" href="#task/${s.task_id}" style="flex-basis:${(s.jam / d.jam_per_hari) * 100}%" title="${esc(s.judul)}: ${fmtJam(s.jam)}"><span>${esc(s.judul)}</span><b>${fmtJam(s.jam)}</b></a>`;
    }).join("");
    const kosong = Math.max(0, d.jam_per_hari - h.total_jam);
    const sisa = kosong > 0.05 ? `<span class="free" style="flex-basis:${(kosong / d.jam_per_hari) * 100}%">${h.sesi.length ? "" : "Free"}</span>` : "";
    const hariIniList = i === 0 && h.sesi.length ? `<div class="plan-today">${h.sesi.map((s) => `
      <div><span>${esc(s.judul)} <span class="muted">${fmtJam(s.jam)}</span></span>
        <button type="button" class="btn btn-outline btn-sm" data-fokus="${s.task_id}">${ikon("play")}Start focus</button></div>`).join("")}</div>` : "";
    return `<div class="plan-day${i === 0 ? " today" : ""}"><div><h4>${nama}</h4><small>${tglPendek(h.tanggal)}</small></div><div class="track">${blok}${sisa}</div>${hariIniList}</div>`;
  }).join("");
}
$("#cal-rencana").addEventListener("click", async (e) => {
  const f = e.target.closest("[data-fokus]");
  if (f) { fokusUntuk(Number(f.dataset.fokus)); return; }
  const b = e.target.closest("[data-jam]");
  if (!b) return;
  const jam = Math.min(16, Math.max(0.5, S.me.jam_belajar_per_hari + Number(b.dataset.jam)));
  if (jam === S.me.jam_belajar_per_hari) return;
  await simpanSetelan({ jam_belajar_per_hari: jam }, false);
  renderRencana();
});

const F = { s: null, interval: null, audio: null };
const FASE = { fokus: "Focus session", pendek: "Short break", panjang: "Long break" };
const KELILING = 2 * Math.PI * 150;
const durasiFokus = () => (S.me.durasi_fokus || 25) * 60000;
const sisaMs = () => (F.s.endAt ? Math.max(0, F.s.endAt - Date.now()) : F.s.sisa);
const fmtJam2 = (ms) => { const d = Math.ceil(ms / 1000); return `${pad(Math.floor(d / 60))}:${pad(d % 60)}`; };

function siklus(tambah = false) {
  let c = { tanggal: keIso(hariIni()), n: 0 };
  try { const x = JSON.parse(localStorage.getItem("siklus") || "null"); if (x && x.tanggal === c.tanggal) c = x; } catch (e) { }
  if (tambah) {
    c.n += 1;
    try { localStorage.setItem("siklus", JSON.stringify(c)); } catch (e) { }
  }
  return c.n;
}
function simpanTimer() {
  try {
    if (F.s) localStorage.setItem("timer", JSON.stringify(F.s));
    else localStorage.removeItem("timer");
  } catch (e) { }
}

function renderFokus() {
  const sel = $("#fokus-tugas");
  const nilai = F.s ? String(F.s.taskId || "") : sel.value;
  sel.innerHTML = `<option value="">No specific task</option>${tugasAktif().map((t) => `<option value="${t.id}">${esc(t.judul)}</option>`).join("")}`;
  if (F.s && F.s.taskId && !cariTugas(F.s.taskId)) sel.add(new Option(F.s.judul, F.s.taskId));
  sel.value = [...sel.options].some((o) => o.value === nilai) ? nilai : "";
  [["set-fokus", "durasi_fokus"], ["set-pendek", "istirahat_pendek"], ["set-panjang", "istirahat_panjang"]].forEach(([id, k]) => {
    const s = $(`#${id}`);
    const v = String(S.me[k]);
    if (![...s.options].some((o) => o.value === v)) s.add(new Option(`${v} min`, v));
    s.value = v;
  });
  const st = S.stats || { fokus_menit_hari_ini: 0, sesi_hari_ini: 0 };
  $("#fokus-total").textContent = fmtDurasi(st.fokus_menit_hari_ini);
  $("#fokus-sesi").textContent = st.sesi_hari_ini ? `${jamak(st.sesi_hari_ini, "session")} today` : "No sessions yet";
  const c = siklus();
  const terisi = c ? ((c - 1) % 4) + 1 : 0;
  $("#fokus-titik").innerHTML = [0, 1, 2, 3].map((i) => `<i class="${i < terisi ? "on" : ""}"></i>`).join("");
  tampilkanTimer();
}

function tampilkanTimer() {
  const s = F.s;
  const ms = s ? sisaMs() : durasiFokus();
  const total = s ? s.durasi : durasiFokus();
  const teks = fmtJam2(ms);
  const istirahat = Boolean(s && s.fase !== "fokus");
  $("#timer-jam").textContent = teks;
  $("#timer-arc").setAttribute("stroke-dashoffset", String(KELILING * (1 - ms / total)));
  $("#timer-ring").classList.toggle("break", istirahat);
  $("#fokus-fase").textContent = FASE[s ? s.fase : "fokus"];
  $("#timer-ket").textContent = !s ? "Ready when you are"
    : istirahat ? "Stand up, drink some water, rest your eyes."
      : !s.endAt ? "Paused" : s.judul || "One thing at a time";
  const jalan = Boolean(s && s.endAt);
  $("#timer-mulai use").setAttribute("href", jalan ? "#i-pause" : "#i-play");
  $("#timer-mulai span").textContent = jalan ? "Pause" : s ? "Resume" : "Start";
  $("#timer-reset span").textContent = istirahat ? "Skip break" : "Reset";
  $("#timer-reset").disabled = !s;
  $("#fokus-tugas").disabled = Boolean(s);
  const pill = $("#focus-pill");
  pill.hidden = !s || S.rute?.nama === "focus";
  pill.classList.toggle("break", istirahat);
  $("#pill-text").innerHTML = s ? `<span class="pill-label">${istirahat ? "Break" : s.endAt ? "Focus" : "Paused"}</span> ${teks}` : "";
  document.title = s ? `${teks} ${istirahat ? "Break" : "Focus"} | Campus OS` : `${HALAMAN[S.rute?.nama || "dashboard"].judul} | Campus OS`;
  if (s && !F.interval) F.interval = setInterval(detak, 250);
  if (!s && F.interval) { clearInterval(F.interval); F.interval = null; }
}
function detak() {
  if (!F.s) return;
  if (F.s.endAt && sisaMs() <= 0) waktuHabis();
  else tampilkanTimer();
}

function mulaiFokus(taskId) {
  siapkanSuara();
  mintaIzinNotif();
  const t = taskId ? cariTugas(taskId) : null;
  const durasi = durasiFokus();
  F.s = { fase: "fokus", taskId: t ? t.id : null, judul: t ? t.judul : "", durasi, endAt: Date.now() + durasi, sisa: durasi };
  simpanTimer();
  tampilkanTimer();
  if (t && statusTugas(t) === "belum") api(`/api/tasks/${t.id}/mulai`, { method: "POST" }).then(segarkanDiam).catch(() => {});
}
function fokusUntuk(taskId) {
  if (F.s && F.s.fase === "fokus") hentikanTimer(true);
  pergi("#focus");
  $("#fokus-tugas").value = String(taskId);
  mulaiFokus(taskId);
  toast(`Focus started: ${cariTugas(taskId)?.judul || "session"}.`);
}
function waktuHabis() {
  const s = F.s;
  bunyi();
  if (s.fase === "fokus") {
    catatFokus(s.taskId, s.durasi / 60000);
    const panjang = siklus(true) % 4 === 0;
    const menit = panjang ? S.me.istirahat_panjang : S.me.istirahat_pendek;
    F.s = { ...s, fase: panjang ? "panjang" : "pendek", durasi: menit * 60000, endAt: Date.now() + menit * 60000, sisa: menit * 60000 };
    kabari("Focus session done", `Take a ${menit}-minute break.`);
    toast(`Session done, ${fmtDurasi(s.durasi / 60000)} logged. Take a ${menit}-minute ${panjang ? "long " : ""}break.`);
  } else {
    F.s = null;
    kabari("Break is over", "Ready for another focus session?");
    toast("Break is over.", { aksi: "Start focus", onAksi: () => { pergi("#focus"); mulaiFokus(s.taskId); } });
  }
  simpanTimer();
  if (S.rute.nama === "focus") renderFokus(); else tampilkanTimer();
}
function hentikanTimer(diam = false) {
  const s = F.s;
  if (!s) return;
  if (s.fase === "fokus") {
    const menit = (s.durasi - sisaMs()) / 60000;
    if (menit >= 1) {
      catatFokus(s.taskId, menit);
      if (!diam) toast(`${fmtDurasi(menit)} of focus logged.`);
    } else if (!diam) {
      toast("Less than a minute, so it wasn't logged.");
    }
  }
  F.s = null;
  simpanTimer();
  tampilkanTimer();
}
async function catatFokus(taskId, menit) {
  try {
    await api("/api/fokus", { method: "POST", body: { task_id: taskId, menit: Math.round(menit * 10) / 10 } });
  } catch (e) { toast(e.message); }
  segarkan();
}
$("#timer-mulai").addEventListener("click", () => {
  const s = F.s;
  if (!s) { mulaiFokus(Number($("#fokus-tugas").value) || null); return; }
  if (s.endAt) { s.sisa = sisaMs(); s.endAt = null; } else s.endAt = Date.now() + s.sisa;
  simpanTimer();
  tampilkanTimer();
});
$("#timer-reset").addEventListener("click", () => hentikanTimer());
$$("[data-set]").forEach((sel) => sel.addEventListener("change", async () => {
  await simpanSetelan({ [sel.dataset.set]: Number(sel.value) });
  if (!F.s) tampilkanTimer();
}));
function pulihkanTimer() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem("timer") || "null"); } catch (e) { }
  if (!s || !s.durasi) return;
  if (!FASE[s.fase]) s.fase = "pendek";
  if (s.endAt && Date.now() - s.endAt > 10 * 60000) {
    if (s.fase === "fokus") catatFokus(s.taskId, s.durasi / 60000);
    localStorage.removeItem("timer");
    return;
  }
  F.s = s;
}
function siapkanSuara() {
  try {
    F.audio = F.audio || new (window.AudioContext || window.webkitAudioContext)();
    if (F.audio.state === "suspended") F.audio.resume();
  } catch (e) { }
}
function bunyi() {
  const ctx = F.audio;
  if (!ctx) return;
  [0, 0.28, 0.56].forEach((jeda, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = ctx.currentTime + jeda;
    osc.frequency.value = i === 2 ? 1046 : 784;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.26);
  });
}
document.addEventListener("pointerdown", siapkanSuara, { once: true });

function mintaIzinNotif() {
  if ("Notification" in window && Notification.permission === "default") {
    try { return Notification.requestPermission(); } catch (e) { }
  }
  return Promise.resolve();
}
function kabari(judul, isi) {
  if (document.hidden && "Notification" in window && Notification.permission === "granted") {
    try { new Notification(judul, { body: isi }); return; } catch (e) { }
  }
  if (!document.hidden) toast(`${judul}: ${isi}`);
}
function cekPengingat() {
  const me = S.me;
  if (!me.pengingat_deadline && !me.pengingat_harian) return;
  let sudah = {};
  try { sudah = JSON.parse(localStorage.getItem("pengingat") || "{}"); } catch (e) { }
  const baru = {};
  const sekarang = Date.now();
  for (const t of tugasAktif()) {
    const kunci = `${t.id}@${t.deadline}T${t.jam_deadline}`;
    [":2h", ":1d"].forEach((k) => { if (sudah[kunci + k]) baru[kunci + k] = 1; });
    const sisa = waktuDue(t) - sekarang;
    if (!me.pengingat_deadline || sisa <= 0) continue;
    if (sisa <= 2 * 3600e3 && !baru[`${kunci}:2h`]) {
      kabari(`Due in ${sisa < 3600e3 ? `${Math.ceil(sisa / 60000)} min` : "2 hours"}`, t.judul);
      baru[`${kunci}:2h`] = baru[`${kunci}:1d`] = 1;
    } else if (sisa <= 24 * 3600e3 && sisa > 2 * 3600e3 && !baru[`${kunci}:1d`]) {
      kabari(`Due ${dueRelatif(t).toLowerCase()}`, t.judul);
      baru[`${kunci}:1d`] = 1;
    }
  }
  const kunciHarian = `harian:${keIso(hariIni())}`;
  if (sudah[kunciHarian]) baru[kunciHarian] = 1;
  if (me.pengingat_harian && !baru[kunciHarian]) {
    const [j, m] = me.pengingat_harian.split(":").map(Number);
    const target = new Date(); target.setHours(j, m, 0, 0);
    if (sekarang >= target && sekarang - target < 3600e3) {
      const minggu = tugasAktif().filter((t) => t.sisa_hari <= 7).length;
      kabari("Time to check your tasks", minggu ? `${jamak(minggu, "task")} due within a week.` : "Nothing due this week. Nice.");
      baru[kunciHarian] = 1;
    }
  }
  try { localStorage.setItem("pengingat", JSON.stringify(baru)); } catch (e) { }
}
setInterval(cekPengingat, 60000);

function md(sumber) {
  const baris = esc(sumber || "").split("\n");
  let html = "", list = null, para = [], kode = null;
  const inline = (s) => s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>");
  const tutupPara = () => { if (para.length) { html += `<p>${inline(para.join("<br>"))}</p>`; para = []; } };
  const tutupList = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const mentah of baris) {
    const l = mentah.replace(/\s+$/, "");
    if (kode !== null) {
      if (/^```/.test(l.trim())) { html += `<pre><code>${kode.join("\n")}</code></pre>`; kode = null; } else kode.push(mentah);
      continue;
    }
    let m;
    if (/^```/.test(l.trim())) { tutupPara(); tutupList(); kode = []; }
    else if ((m = l.match(/^#{1,6}\s+(.*)/))) { tutupPara(); tutupList(); html += `<h4>${inline(m[1])}</h4>`; }
    else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) {
      tutupPara();
      if (list !== "ul") { tutupList(); html += "<ul>"; list = "ul"; }
      html += `<li>${inline(m[1])}</li>`;
    } else if ((m = l.match(/^\s*(\d+)[.)]\s+(.*)/))) {
      tutupPara();
      if (list !== "ol") { tutupList(); html += `<ol start="${m[1]}">`; list = "ol"; }
      html += `<li>${inline(m[2])}</li>`;
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { tutupPara(); tutupList(); html += "<hr>"; }
    else if (!l.trim()) { tutupPara(); tutupList(); }
    else { tutupList(); para.push(l); }
  }
  if (kode !== null) html += `<pre><code>${kode.join("\n")}</code></pre>`;
  tutupPara();
  tutupList();
  return html;
}

function renderAsisten() {
  const sel = $("#chat-tugas");
  const sebelum = sel.value;
  const diminta = S.chatTask;
  S.chatTask = null;
  const nilai = diminta ?? sebelum;
  sel.innerHTML = `<option value="">No specific task</option>${tugasAktif().map((t) => `<option value="${t.id}">${esc(t.judul)}</option>`).join("")}`;
  const t = nilai && cariTugas(nilai);
  if (t && t.selesai) sel.add(new Option(t.judul, nilai));
  sel.value = [...sel.options].some((o) => o.value === nilai) ? nilai : "";
  $("#ai-off").hidden = Boolean(S.stats?.ai_aktif);
  if (S.lanjutan) {
    const p = S.lanjutan;
    S.lanjutan = null;
    mulaiObrolan(false);
    const tanya = "Explain this task.";
    tambahPesan("user", tanya);
    tambahPesan("ai", p.teks);
    S.riwayat.push({ role: "user", content: tanya }, { role: "assistant", content: p.teks });
  } else if (!$("#chat-log").childElementCount || (diminta !== null && sel.value !== sebelum)) {
    mulaiObrolan();
  }
  if (diminta !== null) chatInput.focus();
}
function mulaiObrolan(sapa = true) {
  S.riwayat = [];
  $("#chat-log").innerHTML = "";
  if (!sapa) return;
  const sel = $("#chat-tugas");
  const judul = sel.value ? sel.options[sel.selectedIndex].text : "";
  tambahPesan("ai", judul
    ? `Let's work on **${judul}**. Which part is confusing?`
    : "Hi! Pick a task on the right so my answers follow its instructions, or just ask me anything.");
}
function tambahPesan(peran, teks) {
  const log = $("#chat-log");
  const el = document.createElement("div");
  el.className = `msg ${peran}`;
  if (peran === "user") el.textContent = teks;
  else { el.classList.add("md"); el.innerHTML = md(teks); }
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}
async function kirimPesan(teks) {
  teks = (teks || "").trim();
  if (!teks || S.mengirim) return;
  S.mengirim = true;
  tambahPesan("user", teks);
  S.riwayat.push({ role: "user", content: teks });
  const log = $("#chat-log");
  const ketik = document.createElement("div");
  ketik.className = "typing";
  ketik.setAttribute("aria-label", "The assistant is writing");
  ketik.innerHTML = "<span></span><span></span><span></span>";
  log.appendChild(ketik);
  log.scrollTop = log.scrollHeight;
  let jawaban;
  try {
    const r = await api("/api/ai/chat", { method: "POST", body: { riwayat: S.riwayat, task_id: $("#chat-tugas").value || null } });
    jawaban = r.jawaban || r.error || "No answer came back. Try again.";
  } catch (e) {
    jawaban = e.message;
  }
  ketik.remove();
  tambahPesan("ai", jawaban);
  S.riwayat.push({ role: "assistant", content: jawaban });
  S.mengirim = false;
}
const chatInput = $("#chat-input");
chatInput.addEventListener("input", () => {
  chatInput.style.height = "auto";
  chatInput.style.height = `${Math.min(chatInput.scrollHeight, 160)}px`;
});
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#chat-form").requestSubmit(); }
});
$("#chat-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const teks = chatInput.value;
  chatInput.value = "";
  chatInput.style.height = "auto";
  kirimPesan(teks);
});
$("#prompts").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-p]");
  if (b) kirimPesan(b.dataset.p);
});
$("#chat-tugas").addEventListener("change", () => mulaiObrolan());
$("#chat-baru").addEventListener("click", () => { mulaiObrolan(); chatInput.focus(); });

async function jelaskan(t) {
  if (!t) return;
  S.penjelasan = { taskId: t.id, teks: "" };
  $("#ai-judul").textContent = t.judul;
  $("#ai-isi").innerHTML = '<div class="sk" style="width:92%"></div><div class="sk" style="width:78%"></div><div class="sk" style="width:86%"></div><div class="sk" style="width:58%"></div>';
  $("#btn-lanjut").disabled = true;
  $("#modal-ai").showModal();
  let teks;
  try {
    const r = await api(`/api/ai/jelaskan/${t.id}`, { method: "POST" });
    teks = r.jawaban || r.error;
  } catch (e) {
    teks = e.message;
  }
  if (S.penjelasan?.taskId !== t.id) return;
  S.penjelasan.teks = teks;
  $("#ai-isi").innerHTML = md(teks);
  $("#btn-lanjut").disabled = false;
}
$("#btn-lanjut").addEventListener("click", () => {
  $("#modal-ai").close();
  S.lanjutan = S.penjelasan;
  S.chatTask = String(S.penjelasan.taskId);
  pergi("#assistant");
});

const inisial = (nama) => nama.split(/\s+/).filter(Boolean).slice(0, 2).map((k) => k[0]).join("").toUpperCase();
function renderProfil() {
  const me = S.me;
  $("#p-nama").textContent = me.nama;
  [["#p-univ", me.universitas], ["#p-program", me.program]].forEach(([sel, v]) => {
    $(sel).textContent = v || "Not set yet";
    $(sel).classList.toggle("unset", !v);
  });
  $("#set-ingat-dl").checked = Boolean(me.pengingat_deadline);
  $("#set-harian").checked = Boolean(me.pengingat_harian);
  $("#set-jam-harian").value = me.pengingat_harian || "19:00";
  $("#set-jam-harian").disabled = !me.pengingat_harian;
  const target = String(me.jam_belajar_per_hari);
  if (![...$("#set-target").options].some((o) => o.value === target)) $("#set-target").add(new Option(`${target} hours`, target));
  $("#set-target").value = target;
  $("#set-tema").value = me.tema;
  const diblokir = "Notification" in window && Notification.permission === "denied";
  $("#notif-blokir").hidden = !(diblokir && (me.pengingat_deadline || me.pengingat_harian));
}
async function simpanSetelan(body, beriTahu = true) {
  try {
    S.me = await api("/api/settings", { method: "POST", body });
  } catch (e) { toast(e.message); return; }
  if (beriTahu) toast("Saved.");
  if (S.rute.nama === "profile") renderProfil();
  segarkanDiam().then(() => { if (S.rute.nama === "dashboard") renderDashboard(); });
}
$("#set-ingat-dl").addEventListener("change", async (e) => {
  if (e.target.checked) await mintaIzinNotif();
  simpanSetelan({ pengingat_deadline: e.target.checked });
});
$("#set-harian").addEventListener("change", async (e) => {
  if (e.target.checked) await mintaIzinNotif();
  simpanSetelan({ pengingat_harian: e.target.checked ? $("#set-jam-harian").value || "19:00" : "" });
});
$("#set-jam-harian").addEventListener("change", (e) => {
  if ($("#set-harian").checked && e.target.value) simpanSetelan({ pengingat_harian: e.target.value });
});
$("#set-target").addEventListener("change", (e) => simpanSetelan({ jam_belajar_per_hari: Number(e.target.value) }));
$("#set-tema").addEventListener("change", (e) => { pasangTema(e.target.value); simpanSetelan({ tema: e.target.value }); });

const formProfil = $("#form-profil");
$("#btn-edit-profil").addEventListener("click", () => {
  const f = formProfil.elements;
  f.nama.value = S.me.nama;
  f.panggilan.value = S.me.panggilan || "";
  f.universitas.value = S.me.universitas || "";
  f.program.value = S.me.program || "";
  $("#modal-profil").showModal();
  f.nama.focus();
});
formProfil.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = formProfil.elements;
  if (!f.nama.value.trim()) { f.nama.focus(); return; }
  try {
    S.me = await api("/api/profil", { method: "POST", body: { nama: f.nama.value, panggilan: f.panggilan.value, universitas: f.universitas.value, program: f.program.value } });
  } catch (err) { toast(err.message); return; }
  $("#modal-profil").close();
  $$("[data-initials]").forEach((el) => { el.textContent = inisial(S.me.nama); });
  $('[data-me="nama"]').textContent = S.me.nama;
  toast("Profile saved.");
  renderProfil();
  segarkanDiam();
});

const inputCari = $("#search");
const kotakCari = $("#search-results");
function renderHasilCari() {
  const q = inputCari.value.trim().toLowerCase();
  if (!q) { tutupCari(); return; }
  const hasil = S.tugas.filter((t) => `${t.judul} ${t.matkul} ${t.deskripsi}`.toLowerCase().includes(q)).slice(0, 8);
  kotakCari.innerHTML = hasil.length ? hasil.map((t, i) => `
    <button type="button" class="search-item${i === 0 ? " on" : ""}" role="option" aria-selected="${i === 0}" data-id="${t.id}" tabindex="-1">
      <span><b>${esc(t.judul)}</b><small>${esc(t.matkul || "No subject")} • ${t.selesai ? "Completed" : dueRelatif(t)}</small></span>${badgePrio(t)}
    </button>`).join("")
    : `<p class="search-empty">No tasks match "${esc(inputCari.value.trim())}".</p>`;
  kotakCari.hidden = false;
  inputCari.setAttribute("aria-expanded", "true");
}
function tutupCari() {
  kotakCari.hidden = true;
  inputCari.setAttribute("aria-expanded", "false");
}
function bukaHasil(el) {
  if (!el) return;
  inputCari.value = "";
  tutupCari();
  inputCari.blur();
  pergi(`#task/${el.dataset.id}`);
}
inputCari.addEventListener("input", renderHasilCari);
inputCari.addEventListener("keydown", (e) => {
  const item = $$(".search-item", kotakCari);
  const i = item.findIndex((x) => x.classList.contains("on"));
  const pilih = (j) => item.forEach((x, k) => { x.classList.toggle("on", k === j); x.setAttribute("aria-selected", String(k === j)); });
  if (e.key === "ArrowDown" && item.length) { e.preventDefault(); pilih((i + 1) % item.length); }
  else if (e.key === "ArrowUp" && item.length) { e.preventDefault(); pilih((i - 1 + item.length) % item.length); }
  else if (e.key === "Enter") { e.preventDefault(); bukaHasil(item[i]); }
  else if (e.key === "Escape") { inputCari.value = ""; tutupCari(); inputCari.blur(); }
});
inputCari.addEventListener("blur", () => setTimeout(tutupCari, 120));
kotakCari.addEventListener("mousedown", (e) => e.preventDefault());
kotakCari.addEventListener("click", (e) => bukaHasil(e.target.closest(".search-item")));

const tombolAkun = $("#btn-account");
const menuAkun = $("#menu-account");
function aturMenuAkun(buka) {
  menuAkun.hidden = !buka;
  tombolAkun.setAttribute("aria-expanded", String(buka));
}
tombolAkun.addEventListener("click", () => aturMenuAkun(menuAkun.hidden));
menuAkun.addEventListener("click", (e) => { if (e.target.closest("a, button")) aturMenuAkun(false); });
document.addEventListener("click", (e) => { if (!e.target.closest(".account")) aturMenuAkun(false); });
$$("[data-help]").forEach((b) => b.addEventListener("click", () => $("#modal-help").showModal()));
$$("[data-tutup]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
$$("dialog").forEach((d) => d.addEventListener("click", (e) => {
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
}));

function toast(pesan, opsi = {}) {
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  const teks = document.createElement("span");
  teks.textContent = pesan;
  el.appendChild(teks);
  const tutup = () => { el.classList.add("out"); setTimeout(() => el.remove(), 200); };
  if (opsi.aksi) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = opsi.aksi;
    b.addEventListener("click", () => { tutup(); opsi.onAksi?.(); });
    el.appendChild(b);
  }
  const wadah = $("#toasts");
  wadah.appendChild(el);
  while (wadah.children.length > 3) wadah.firstElementChild.remove();
  setTimeout(tutup, opsi.durasi || (opsi.aksi ? 6000 : 3500));
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { aturMenuAkun(false); tutupPopover(); document.body.classList.remove("nav-open"); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); inputCari.focus(); return; }
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]")) return;
  if (e.key === "/") { e.preventDefault(); inputCari.focus(); }
  else if (e.key === "n" || e.key === "N") { e.preventDefault(); pergi("#new"); }
});

(async function mulai() {
  pasangTema(S.me.tema);
  pulihkanTimer();
  try { await muatData(); } catch (e) { toast(e.message); }
  buka();
  (DATA.pesan || []).forEach((p) => toast(p));
})();
