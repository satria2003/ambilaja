/* ============================================================ ambilaja */
const $ = (id) => document.getElementById(id);

const HISTORY_KEY = "mediaDownloaderHistory";
const THEME_KEY = "ambilajaTheme";
const JOB_TTL_MS = 30 * 60 * 1000;

const AUDIO_FORMATS = [
  { value: "mp3", label: "MP3", desc: "Kompatibel di hampir semua perangkat dan pemutar musik." },
  { value: "m4a", label: "M4A", desc: "Efisien untuk ukuran kecil dengan kualitas jernih (AAC)." },
  { value: "opus", label: "OPUS", desc: "Kompresi paling hemat untuk bitrate rendah hingga sedang." },
  { value: "wav", label: "WAV", desc: "Audio mentah tanpa kompresi, cocok untuk editing." },
  { value: "flac", label: "FLAC", desc: "Lossless terkompresi — kualitas penuh tanpa penurunan." },
];
const LOSSY = ["mp3", "m4a", "opus"];
const BITRATES = [
  { value: 128, label: "128k" },
  { value: 192, label: "192k" },
  { value: 256, label: "256k" },
  { value: 320, label: "320k" },
];
const STD_HEIGHTS = [360, 480, 720, 1080, 1440, 2160];
const HEIGHT_TAGS = { 360: "SD", 480: "SD", 720: "HD", 1080: "FHD", 1440: "2K", 2160: "4K" };

const PLATFORMS = [
  { re: /(youtube\.com|youtu\.be)/i, name: "YT" },
  { re: /tiktok\.com/i, name: "TT" },
  { re: /instagram\.com/i, name: "IG" },
  { re: /(facebook\.com|fb\.watch)/i, name: "FB" },
  { re: /\/\/(www\.|mobile\.)?(twitter|x)\.com/i, name: "X" },
  { re: /soundcloud\.com/i, name: "SC" },
  { re: /vimeo\.com/i, name: "VM" },
];

const STATUS_LABELS = {
  queued: "Mengantri…",
  downloading: "Mengunduh dari sumber…",
  converting: "Mengonversi berkas…",
  processing: "Memproses…",
  zipping: "Mengemas arsip ZIP…",
};

const state = {
  url: null,
  info: null,
  mode: "audio",
  audioFormat: "mp3",
  bitrate: 192,
  quality: "720",
};

/* ------------------------------------------------------------ helpers */
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s || "");

function fmtDuration(sec) {
  if (!sec) return "";
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function fmtRelative(ts) {
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 60) return "baru saja";
  if (diff < 3600) return `${Math.floor(diff / 60)}m lalu`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}j lalu`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}h lalu`;
  return new Date(ts).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

function parseTime(v) {
  if (!v) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(v)) return NaN;
  return v.split(":").reduce((acc, p) => acc * 60 + parseFloat(p), 0);
}

function friendlyError(raw = "") {
  const m = raw.toLowerCase();
  if (m.includes("not a bot") || m.includes("sign in to confirm"))
    return "YouTube sedang membatasi permintaan. Tunggu beberapa menit, lalu coba lagi.";
  if (m.includes("failed to fetch") || m.includes("networkerror") || m.includes("load failed"))
    return "Tidak bisa terhubung ke server. Pastikan jendela run.bat masih berjalan.";
  if (m.includes("private video") || m.includes("is private")) return "Video ini privat dan tidak dapat diakses.";
  if (m.includes("unsupported url")) return "Tautan ini belum didukung.";
  if (m.includes("video unavailable") || m.includes("has been removed") || m.includes("http error 404"))
    return "Video tidak tersedia atau telah dihapus.";
  if (m.includes("403")) return "Akses ditolak oleh situs sumber (403). Coba lagi beberapa saat.";
  if (m.includes("age-restricted") || m.includes("confirm your age") || m.includes("login required") || m.includes("--cookies"))
    return "Konten ini memerlukan login atau verifikasi usia.";
  if (m.includes("timed out") || m.includes("timeout")) return "Koneksi terputus (timeout). Coba lagi.";
  return raw.replace(/^Gagal mengambil info:\s*/i, "").replace(/ERROR:\s*/g, "").replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, "") || "Terjadi kesalahan.";
}

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail;
    throw new Error(Array.isArray(d) ? d.map((x) => x.msg).join(", ") : d || `Error ${res.status}`);
  }
  return data;
}

function toast(msg, type = "info") {
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.textContent = msg;
  $("toasts").appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 250); }, 4200);
}

function showError(msg) { $("error").textContent = msg; $("error").classList.remove("hidden"); }
function clearError() { $("error").classList.add("hidden"); }

/* ------------------------------------------------------------ theme */
function syncThemeMeta() {
  const t = document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]').content = t === "dark" ? "#111110" : "#f5f4f0";
}
syncThemeMeta();

$("theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem(THEME_KEY, next);
  syncThemeMeta();
});

/* ------------------------------------------------------------ url input */
const LINK_ICON = $("platform").innerHTML;

function detectPlatform() {
  const v = $("url").value.trim();
  const el = $("platform");
  const p = PLATFORMS.find((x) => x.re.test(v));
  $("clear-btn").classList.toggle("hidden", !v);
  if (p) {
    el.textContent = p.name;
    el.classList.add("detected");
  } else {
    el.innerHTML = LINK_ICON;
    el.classList.remove("detected");
  }
}

$("url").addEventListener("input", () => { detectPlatform(); clearError(); });
$("url").addEventListener("paste", () => {
  setTimeout(() => {
    detectPlatform();
    const v = $("url").value.trim();
    if (isUrl(v)) search(v);
  }, 30);
});

$("clear-btn").addEventListener("click", () => {
  $("url").value = "";
  detectPlatform();
  clearError();
  $("url").focus();
});

$("paste-btn").addEventListener("click", async () => {
  try {
    const text = (await navigator.clipboard.readText()).trim();
    if (!text) return toast("Clipboard kosong.", "warn");
    $("url").value = text;
    detectPlatform();
    if (isUrl(text)) search(text);
    else showError("Isi clipboard bukan tautan valid. Pastikan diawali http:// atau https://");
  } catch {
    toast("Browser menolak akses clipboard. Gunakan Ctrl+V pada kolom tautan.", "warn");
    $("url").focus();
  }
});

$("url-form").addEventListener("submit", (e) => {
  e.preventDefault();
  search($("url").value.trim());
});

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    e.preventDefault();
    $("url").focus();
    $("url").select();
  }
});

/* ------------------------------------------------------------ options */
function optionGroup(id, items, current, onPick) {
  const el = $(id);
  el.innerHTML = "";
  items.forEach((it) => {
    const active = String(it.value) === String(current);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "opt-btn" + (active ? " active" : "");
    b.setAttribute("aria-pressed", active);
    const s = document.createElement("span");
    s.textContent = it.label;
    b.appendChild(s);
    if (it.sub) {
      const sm = document.createElement("small");
      sm.textContent = it.sub;
      b.appendChild(sm);
    }
    b.addEventListener("click", () => onPick(it.value));
    el.appendChild(b);
  });
}

const isPlaylistMode = () => !!state.info && (state.info.is_playlist || $("playlist-check").checked);

function videoQualityItems() {
  const heights = state.info?.heights || [];
  const max = heights.length ? Math.max(...heights) : Infinity;
  const items = STD_HEIGHTS
    .filter((h) => h <= max || h === STD_HEIGHTS[0])
    .map((h) => ({ value: String(h), label: `${h}p`, sub: HEIGHT_TAGS[h] }));
  items.push({ value: "best", label: "Terbaik" });
  return items;
}

function actionLabel() {
  const pl = isPlaylistMode() ? " (ZIP)" : "";
  switch (state.mode) {
    case "audio": return `Ambil ${state.audioFormat.toUpperCase()}${LOSSY.includes(state.audioFormat) ? " · " + state.bitrate + " kbps" : ""}${pl}`;
    case "video": return `Ambil MP4 ${state.quality === "best" ? "Terbaik" : state.quality + "p"}${pl}`;
    case "thumbnail": return `Ambil Thumbnail JPG${pl}`;
    case "subtitle": return `Ambil Subtitle SRT${pl}`;
  }
}

document.querySelectorAll(".seg-btn").forEach((t) =>
  t.addEventListener("click", () => { state.mode = t.dataset.mode; renderOptions(); }));

function renderOptions() {
  document.querySelectorAll(".seg-btn").forEach((t) => {
    const on = t.dataset.mode === state.mode;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", on);
  });
  ["audio", "video", "thumbnail", "subtitle"].forEach((m) =>
    $(`opt-${m}`).classList.toggle("hidden", state.mode !== m));

  optionGroup("audio-formats", AUDIO_FORMATS, state.audioFormat, (v) => { state.audioFormat = v; renderOptions(); });
  $("bitrate-wrap").classList.toggle("hidden", !LOSSY.includes(state.audioFormat));
  optionGroup("bitrates", BITRATES, state.bitrate, (v) => { state.bitrate = v; renderOptions(); });
  const fmtMeta = AUDIO_FORMATS.find((f) => f.value === state.audioFormat);
  $("audio-desc").textContent = fmtMeta ? fmtMeta.desc : "";

  const vItems = videoQualityItems();
  if (!vItems.some((i) => i.value === state.quality)) {
    state.quality = vItems.some((i) => i.value === "720") ? "720" : vItems[vItems.length - 2]?.value || "best";
  }
  optionGroup("video-qualities", vItems, state.quality, (v) => { state.quality = v; renderOptions(); });

  const pl = isPlaylistMode();
  const subs = state.info?.subtitles || [];
  $("no-subs").classList.toggle("hidden", subs.length > 0 || pl);
  $("sub-lang").parentElement.parentElement.classList.toggle("hidden", subs.length === 0 && !pl);

  $("opt-trim").classList.toggle("hidden", pl || !["audio", "video"].includes(state.mode));

  if (state.info) {
    $("playlist-note").classList.toggle("hidden", !pl);
    $("playlist-note").textContent = state.info.is_playlist
      ? `Playlist berisi ${state.info.count} item (diambil maksimal ${state.info.max_items} pertama) dan dikemas ke ZIP.`
      : `Seluruh playlist (maksimal ${state.info.max_items} item) akan dikemas ke satu berkas ZIP.`;
  }

  const btn = $("convert-btn");
  if (!btn.disabled) btn.textContent = actionLabel();
}

function renderSubtitleSelect() {
  const sel = $("sub-lang");
  sel.innerHTML = "";
  let subs = state.info?.subtitles || [];
  if (!subs.length && isPlaylistMode()) subs = [{ code: "en", label: "English (en)" }, { code: "id", label: "Indonesia (id)" }];
  const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["id"], { type: "language" }) : null;
  subs.forEach((s) => {
    const o = document.createElement("option");
    o.value = s.code;
    let name = s.label;
    if (names) {
      try {
        const base = s.code.replace(/-orig$/, "");
        const n = names.of(base);
        if (n && n !== base) name = `${n} (${s.code})${s.auto ? " — otomatis" : ""}`;
      } catch { /* kode bahasa tidak standar */ }
    }
    o.textContent = name;
    sel.appendChild(o);
  });
  const pref = subs.find((s) => s.code.startsWith("id")) || subs.find((s) => s.code.startsWith("en"));
  if (pref) sel.value = pref.code;
}

$("playlist-check").addEventListener("change", () => { renderSubtitleSelect(); renderOptions(); });

/* ------------------------------------------------------------ trim */
function validateTrim() {
  const s = parseTime($("trim-start").value.trim());
  const e = parseTime($("trim-end").value.trim());
  const dur = state.info?.duration;
  let msg = "";
  $("trim-start").classList.toggle("invalid", Number.isNaN(s));
  $("trim-end").classList.toggle("invalid", Number.isNaN(e));
  if (Number.isNaN(s) || Number.isNaN(e)) msg = "Format waktu tidak valid. Contoh: 1:30 atau 90.";
  else if (s !== null && e !== null && e <= s) msg = "Waktu selesai harus lebih besar dari waktu mulai.";
  else if (dur && ((s !== null && s >= dur) || (e !== null && e > dur + 1))) msg = `Melebihi durasi video (${fmtDuration(dur)}).`;
  const hint = $("trim-hint");
  if (msg) {
    hint.textContent = msg;
    hint.style.color = "var(--err)";
  } else {
    hint.innerHTML = `Format <code>m:ss</code> atau detik, misal <code>1:30</code>.${dur ? ` Durasi: <code>${fmtDuration(dur)}</code>` : ""}`;
    hint.style.color = "";
  }
  return !msg;
}
["trim-start", "trim-end"].forEach((id) => $(id).addEventListener("input", validateTrim));

/* ------------------------------------------------------------ search */
let searchSeq = 0;

async function search(url) {
  if (!url) return;
  if (!isUrl(url)) return showError("Tautan tidak valid. Pastikan diawali http:// atau https://");
  const seq = ++searchSeq;
  clearError();
  const btn = $("fetch-btn");
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>';
  $("result").classList.add("hidden");
  $("skeleton").classList.remove("hidden");

  try {
    const info = await api("/api/info", { url });
    if (seq !== searchSeq) return;
    state.url = url;
    state.info = info;

    const img = $("thumb");
    img.classList.remove("broken");
    img.onerror = () => img.classList.add("broken");
    img.src = info.thumbnail || "";
    $("site").textContent = info.site || "Web";
    $("title").textContent = info.title || "(tanpa judul)";
    $("uploader").textContent = info.uploader || "";
    $("duration").textContent = info.is_playlist ? `${info.count} item` : fmtDuration(info.duration);

    $("playlist-check").checked = false;
    $("playlist-row").classList.toggle("hidden", !info.has_playlist || info.is_playlist);
    $("trim-start").value = "";
    $("trim-end").value = "";
    $("opt-trim").open = false;

    resetActionArea();
    renderSubtitleSelect();
    renderOptions();
    validateTrim();
    $("result").classList.remove("hidden");
    $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    if (seq === searchSeq) showError(friendlyError(err.message));
  } finally {
    if (seq === searchSeq) {
      btn.disabled = false;
      btn.textContent = "Cari";
      $("skeleton").classList.add("hidden");
    }
  }
}

/* ------------------------------------------------------------ convert */
function resetActionArea() {
  $("progress-wrap").classList.add("hidden");
  $("success").classList.add("hidden");
  setConvertBusy(false);
}

function setConvertBusy(busy) {
  const btn = $("convert-btn");
  btn.disabled = busy;
  if (busy) btn.innerHTML = '<span class="spinner"></span> Memproses…';
  else btn.textContent = actionLabel();
}

function setSteps(active) {
  document.querySelectorAll(".stage").forEach((s) => {
    const n = Number(s.dataset.step);
    s.classList.toggle("done", n < active || active === 4);
    s.classList.toggle("active", n === active);
  });
}

function setProgress(pct, text) {
  $("progress-bar").style.width = pct + "%";
  $("progress-pct").textContent = Math.round(pct) + "%";
  $("progress-text").textContent = text;
}

$("convert-btn").addEventListener("click", async () => {
  if (!state.info) return;
  clearError();
  const pl = isPlaylistMode();
  const trimActive = !pl && ["audio", "video"].includes(state.mode);
  if (trimActive && !validateTrim()) {
    $("opt-trim").open = true;
    return toast("Periksa kembali rentang waktu potong.", "warn");
  }
  const payload = {
    url: state.url,
    mode: state.mode,
    audio_format: state.audioFormat,
    bitrate: state.bitrate,
    video_quality: state.quality,
    playlist: pl,
    start: trimActive ? $("trim-start").value.trim() || null : null,
    end: trimActive ? $("trim-end").value.trim() || null : null,
    sub_lang: $("sub-lang").value || null,
  };
  if (state.mode === "subtitle" && !payload.sub_lang) return toast("Tidak ada subtitle untuk video ini.", "warn");

  $("success").classList.add("hidden");
  $("progress-wrap").classList.remove("hidden");
  setSteps(1);
  setProgress(0, "Mengantri…");
  setConvertBusy(true);

  try {
    const { job_id } = await api("/api/convert", payload);
    poll(job_id, describe(payload));
  } catch (err) {
    failJob(err.message);
  }
});

function failJob(msg) {
  $("progress-wrap").classList.add("hidden");
  setConvertBusy(false);
  toast(friendlyError(msg), "error");
}

function describe(p) {
  let label;
  if (p.mode === "audio") label = p.audio_format.toUpperCase() + (LOSSY.includes(p.audio_format) ? ` ${p.bitrate}` : "");
  else if (p.mode === "video") label = `MP4 ${p.video_quality === "best" ? "BEST" : p.video_quality + "P"}`;
  else if (p.mode === "thumbnail") label = "JPG";
  else label = `SRT ${p.sub_lang}`;
  if (p.playlist) label += " · ZIP";
  if (p.start || p.end) label += " · TRIM";
  return label;
}

async function poll(jobId, label) {
  let s;
  try {
    s = await api(`/api/status/${jobId}`);
  } catch (err) {
    return failJob(err.message);
  }

  if (s.status === "done") {
    setSteps(4);
    setProgress(100, "Selesai");
    setTimeout(() => $("progress-wrap").classList.add("hidden"), 600);

    const a = $("download-btn");
    a.href = `/api/download/${jobId}`;
    a.setAttribute("download", s.filename || "");
    $("success-file").textContent = s.filename + (s.detail ? ` (${s.detail})` : "");
    $("success").classList.remove("hidden");
    setConvertBusy(false);
    setTimeout(() => a.click(), 350);
    toast("Berkas siap diunduh.", "success");

    addHistory({
      id: jobId, title: state.info.title, thumbnail: state.info.thumbnail,
      url: state.url, label, filename: s.filename, time: Date.now(),
    });
    return;
  }
  if (s.status === "error") return failJob(s.error || "Proses gagal.");

  const step = ["converting", "processing", "zipping"].includes(s.status) ? 2 : 1;
  setSteps(step);
  setProgress(s.progress || 0, (STATUS_LABELS[s.status] || s.status) + (s.detail ? ` ${s.detail}` : ""));
  setTimeout(() => poll(jobId, label), 900);
}

/* ------------------------------------------------------------ history */
function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch { return []; }
}
function saveHistory(list) { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 30))); }
function addHistory(item) { saveHistory([item, ...loadHistory()]); renderHistory(); }

function iconBtn(tag, svgPath, title) {
  const el = document.createElement(tag);
  el.className = "icon-btn";
  el.title = title;
  el.setAttribute("aria-label", title);
  el.innerHTML = `<svg viewBox="0 0 24 24">${svgPath}</svg>`;
  return el;
}

function renderHistory() {
  const list = loadHistory();
  const ul = $("history-list");
  ul.innerHTML = "";
  $("history-empty").classList.toggle("hidden", list.length > 0);
  $("clear-history").classList.toggle("hidden", list.length === 0);
  $("history-count").classList.toggle("hidden", list.length === 0);
  $("history-count").textContent = list.length > 9 ? "9+" : list.length;

  list.forEach((h) => {
    const expired = Date.now() - h.time > JOB_TTL_MS;
    const li = document.createElement("li");

    const img = document.createElement("img");
    img.src = h.thumbnail || "";
    img.alt = "";
    img.loading = "lazy";
    img.onerror = () => { img.style.visibility = "hidden"; };

    const info = document.createElement("div");
    info.className = "h-info";
    const t = document.createElement("div");
    t.className = "h-title";
    t.textContent = h.title || h.filename;
    t.title = h.title || "";
    const m = document.createElement("div");
    m.className = "h-meta";
    const tag = document.createElement("span");
    tag.className = "h-tag";
    tag.textContent = h.label;
    const time = document.createElement("span");
    time.textContent = fmtRelative(h.time) + (expired ? " · kedaluwarsa" : "");
    m.append(tag, time);
    info.append(t, m);

    const actions = document.createElement("div");
    actions.className = "h-actions";
    if (!expired) {
      const a = iconBtn("a", '<path d="M12 4v12m0 0-5-5m5 5 5-5M5 20h14"/>', "Unduh lagi");
      a.href = `/api/download/${h.id}`;
      actions.appendChild(a);
    }
    const again = iconBtn("button", '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', "Buka tautan lagi");
    again.type = "button";
    again.addEventListener("click", () => {
      $("url").value = h.url;
      detectPlatform();
      window.scrollTo({ top: 0, behavior: "smooth" });
      search(h.url);
    });
    actions.appendChild(again);

    li.append(img, info, actions);
    ul.appendChild(li);
  });
}

$("clear-history").addEventListener("click", () => {
  if (confirm("Hapus semua riwayat?")) {
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
    toast("Riwayat dibersihkan.", "info");
  }
});

/* ------------------------------------------------------------ init */
renderHistory();
setInterval(renderHistory, 60 * 1000);
