/* Pasang tema tersimpan sebelum halaman tampil agar tidak berkedip */
(function () {
  document.documentElement.classList.add("js");
  try {
    var t = localStorage.getItem("snaptok-theme");
    if (t === "light" || t === "dark")
      document.documentElement.setAttribute("data-theme", t);
  } catch (e) {}
})();

(() => {
  "use strict";

  // API downloader dipanggil langsung dari browser (tanpa backend PHP).
  // Pastikan Anda sudah membaca syarat penggunaan API ini, atau ganti dengan API
  // yang Anda punya izinnya. Cukup ubah dua baris di bawah dan fungsi fetchVideoInfo().
  const API_ENDPOINT = "https://www.tikwm.com/api/";
  const API_BASE = "https://www.tikwm.com";

  // Hanya link TikTok yang diterima (tiktok.com, vm.tiktok.com, vt.tiktok.com, dll.)
  const TIKTOK_RE = /^https?:\/\/([a-z0-9-]+\.)*tiktok\.com\/\S+$/i;

  // ---------- Helper kecil ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text; // textContent = aman dari XSS
    return node;
  };
  const isValidTikTokUrl = (url) => url.length <= 500 && TIKTOK_RE.test(url);
  const compact = (n) =>
    new Intl.NumberFormat("en", { notation: "compact" }).format(n);
  const mmss = (s) =>
    `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // ---------- Elemen halaman ----------
  const form = $("#downloadForm");
  const input = $("#urlInput");
  const pasteBtn = $("#pasteBtn");
  const downloadBtn = $("#downloadBtn");
  const formError = $("#formError");
  const resultBox = $("#result");

  // ---------- Toast notification ----------
  function toast(message, type = "info") {
    const t = el("div", `toast ${type}`, message);
    $("#toasts").append(t);
    setTimeout(() => {
      t.classList.add("out");
      setTimeout(() => t.remove(), 300);
    }, 3200);
  }

  // ---------- Tema Dark / Light ----------
  $("#themeToggle").addEventListener("click", () => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try {
      localStorage.setItem("snaptok-theme", next);
    } catch (e) {
      /* abaikan */
    }
  });

  // ---------- Scroll reveal ----------
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("show");
          observer.unobserve(e.target);
        }
      });
    },
    { threshold: 0.15 },
  );
  $$(".reveal").forEach((node) => observer.observe(node));

  // ---------- Tombol Paste Link ----------
  pasteBtn.addEventListener("click", async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return toast("Your clipboard is empty.", "error");
      input.value = text;
      showError("");
      toast("Link pasted.", "success");
    } catch (err) {
      toast("Clipboard access was blocked. Paste the link manually.", "error");
    }
    input.focus();
  });

  input.addEventListener("input", () => showError(""));

  // ---------- Submit / Download ----------
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = input.value.trim();

    if (!url) return showError("Paste a TikTok link first.");
    if (!isValidTikTokUrl(url))
      return showError("That does not look like a TikTok video link.");

    showError("");
    setLoading(true);
    showLoader();

    try {
      renderResult(await fetchVideoInfo(url));
      toast("Video found.", "success");
    } catch (err) {
      hideResult();
      showError(err.message);
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  });

  // Ambil info video langsung dari API downloader
  async function fetchVideoInfo(url) {
    let json;
    try {
      const res = await fetch(API_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ url, hd: "1" }),
      });
      json = await res.json();
    } catch (err) {
      throw new Error(
        "Could not reach the downloader service. Check your connection and try again.",
      );
    }
    if (json.code !== 0 || !json.data) {
      throw new Error(
        "Video not found. It may be private, removed, or the link is wrong.",
      );
    }

    const d = json.data;
    const abs = (u) => (u ? (u.startsWith("/") ? API_BASE + u : u) : "");

    // Hanya pilihan yang disediakan API yang ditampilkan
    const formats = [];
    [
      ["HD, no watermark", d.hdplay],
      ["No watermark", d.play],
      ["With watermark", d.wmplay],
    ].forEach(([label, link]) => {
      const u = abs(link);
      if (u.startsWith("https://") && !formats.some((f) => f.url === u))
        formats.push({ label, url: u });
    });
    if (!formats.length) {
      throw new Error(
        "No downloadable video was found. Photo posts and restricted videos are not supported.",
      );
    }

    const cover = abs(d.cover);
    return {
      title: d.title || "",
      author: {
        name: d.author?.nickname || "",
        username: d.author?.unique_id || "",
      },
      cover: cover.startsWith("https://") ? cover : "",
      duration: Number(d.duration) || 0,
      stats: {
        plays: d.play_count,
        likes: d.digg_count,
        comments: d.comment_count,
        shares: d.share_count,
      },
      formats,
      filename: `snaptok_${String(d.id || Date.now()).replace(/\W/g, "")}.mp4`,
    };
  }

  // Simpan video ke perangkat. Jika sumber memblokir (CORS), buka video di tab baru.
  async function downloadFile(url, filename) {
    toast("Preparing your download...");
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("bad status");
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast("Download started.", "success");
    } catch (err) {
      window.open(url, "_blank", "noopener");
      toast(
        "Direct save was blocked. The video opened in a new tab: use Save video there.",
      );
    }
  }

  function setLoading(on) {
    downloadBtn.classList.toggle("loading", on);
    downloadBtn.disabled = on;
  }

  function showError(msg) {
    formError.textContent = msg;
  }

  // ---------- Tampilan hasil ----------
  function showLoader() {
    const box = el("div", "loader glass");
    box.append(
      el("span", "spinner"),
      el("span", "", "Fetching video details..."),
    );
    resultBox.replaceChildren(box);
    resultBox.hidden = false;
  }

  function hideResult() {
    resultBox.hidden = true;
    resultBox.replaceChildren();
  }

  function renderResult(d) {
    const card = el("div", "result-card glass");

    // Kiri: preview video + thumbnail (poster)
    const player = el("div", "player");
    const video = el("video");
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    if (d.cover) video.poster = d.cover;
    video.src = d.formats[0].url;
    player.append(video);

    // Kanan: informasi + tombol download
    const info = el("div", "info");
    info.append(el("h3", "", d.title || "TikTok video"));

    const authorText = d.author?.name
      ? `${d.author.name}${d.author.username ? " (@" + d.author.username + ")" : ""}`
      : "";
    if (authorText) info.append(el("p", "author", authorText));

    const chips = el("div", "chips");
    if (d.duration) chips.append(el("span", "chip", mmss(d.duration)));
    const stats = d.stats || {};
    [
      ["plays", "plays"],
      ["likes", "likes"],
      ["comments", "comments"],
      ["shares", "shares"],
    ].forEach(([key, label]) => {
      if (typeof stats[key] === "number")
        chips.append(el("span", "chip", `${compact(stats[key])} ${label}`));
    });
    if (chips.children.length) info.append(chips);

    const list = el("div", "dl-list");
    d.formats.forEach((f, i) => {
      const a = el(
        "a",
        `btn ${i === 0 ? "primary" : "ghost"}`,
        `Download Video - ${f.label}`,
      );
      a.href = f.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.addEventListener("click", (e) => {
        e.preventDefault();
        downloadFile(f.url, d.filename);
      });
      list.append(a);
    });
    info.append(list);

    info.append(
      el(
        "p",
        "warn",
        "Save only content you own or have permission to use. Do not re-upload or share it without the creator's consent.",
      ),
    );

    card.append(player, info);
    resultBox.replaceChildren(card);
    resultBox.hidden = false;
    resultBox.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // ---------- Modal (Privacy Policy & Disclaimer) ----------
  $$("[data-open]").forEach((btn) => {
    btn.addEventListener("click", () =>
      document.getElementById(btn.dataset.open).showModal(),
    );
  });
  $$("dialog").forEach((dlg) => {
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    }); // klik di luar = tutup
    $("[data-close]", dlg)?.addEventListener("click", () => dlg.close());
  });

  // ---------- Contact: salin email ----------
  $("#copyMailBtn").addEventListener("click", async (e) => {
    try {
      await navigator.clipboard.writeText(e.currentTarget.dataset.email);
      toast("Email copied.", "success");
    } catch (err) {
      toast("Could not copy. Select the email manually.", "error");
    }
  });
})();
