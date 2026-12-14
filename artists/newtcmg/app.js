/* =========================================================
   Triple Crown — shared client code (public site + artist portal)
   Requires: supabase-js v2 (CDN) and /artists/config.js loaded first.
   Exposes window.TC
========================================================= */
(function () {
  "use strict";

  const cfg = window.TC_CONFIG || {};
  const publicKey = cfg.SUPABASE_PUBLISHABLE_KEY || cfg.SUPABASE_ANON_KEY; // publishable key (new) or legacy anon key
  // Keep only "https://<project>.supabase.co" — a pasted "/rest/v1/" or trailing slash breaks every request
  if (cfg.SUPABASE_URL) {
    const m = String(cfg.SUPABASE_URL).trim().match(/^https?:\/\/[^/]+/);
    if (m) cfg.SUPABASE_URL = m[0];
  }
  const configured = !!(cfg.SUPABASE_URL && publicKey && !cfg.SUPABASE_URL.includes("YOUR-PROJECT"));

  if (!window.supabase || !window.supabase.createClient) {
    console.error("supabase-js did not load — check the <script> tag order.");
  }
  const sb = window.supabase.createClient(
    configured ? cfg.SUPABASE_URL : "https://not-configured.invalid",
    configured ? publicKey : "not-configured"
  );

  /* ---------------- helpers ---------------- */

  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const num = (n) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(Number(n) || 0);
  const fullNum = (n) => new Intl.NumberFormat("en").format(Number(n) || 0);
  const money = (n, digits = 2) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: cfg.CURRENCY || "USD",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(Number(n) || 0);

  const toDate = (d) => (typeof d === "string" && d.length === 10 ? new Date(d + "T00:00:00") : new Date(d));
  const date = (d, opts) =>
    d ? toDate(d).toLocaleDateString("en-US", opts || { year: "numeric", month: "short", day: "numeric" }) : "—";
  const isoDay = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  };

  const pctChange = (cur, prev) => (prev ? ((cur - prev) / prev) * 100 : null);
  const page = () => location.pathname.split("/").pop() || "index.html";
  const qs = (k) => new URLSearchParams(location.search).get(k);
  const safeNext = (n) => (n && /^[a-z0-9_-]+\.html(\?[\w=&%.-]*)?$/i.test(n) ? n : null);
  const isHttpUrl = (u) => typeof u === "string" && /^https?:\/\/[^\s]+$/i.test(u.trim());
  const pageUrl = (file) => new URL(file, location.href).href;

  const coverUrl = (path) =>
    path ? sb.storage.from("covers").getPublicUrl(path).data.publicUrl : "/artists/logo-transparent.png";

  const initials = (name) =>
    String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  const STATUS = {
    submitted: ["Submitted", "#cfcfcf"],
    in_review: ["In Review", "#ffd27d"],
    approved: ["Approved", "#9bb2ff"],
    live: ["Live", "#7dffbc"],
    rejected: ["Needs Changes", "#ff8a8a"],
    takedown: ["Taken Down", "#8a8a8a"],
    requested: ["Requested", "#ffd27d"],
    paid: ["Paid", "#7dffbc"],
    cancelled: ["Cancelled", "#8a8a8a"],
    new: ["New", "#9bb2ff"],
    contacted: ["Contacted", "#ffd27d"],
    invited: ["Invited", "#7dffbc"],
    declined: ["Declined", "#8a8a8a"],
  };
  const statusBadge = (s) => {
    const [label, color] = STATUS[s] || [s, "#aaa"];
    return `<span class="badge" style="--c:${color}">${esc(label)}</span>`;
  };

  const PLATFORMS = [
    { key: "spotify", name: "Spotify", cta: "Listen Now", icon: "♫" },
    { key: "apple", name: "Apple Music", cta: "Stream", icon: "♬" },
    { key: "youtube", name: "YouTube Music", cta: "Watch & Listen", icon: "▶" },
    { key: "soundcloud", name: "SoundCloud", cta: "Play Track", icon: "♪" },
    { key: "amazon", name: "Amazon Music", cta: "Stream", icon: "a" },
    { key: "tidal", name: "TIDAL", cta: "Stream HiFi", icon: "◆" },
    { key: "deezer", name: "Deezer", cta: "Listen", icon: "≋" },
    { key: "audiomack", name: "Audiomack", cta: "Play", icon: "◉" },
  ];

  function toast(msg, type = "ok") {
    let host = document.getElementById("tc-toasts");
    if (!host) {
      host = document.createElement("div");
      host.id = "tc-toasts";
      host.style.cssText =
        "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:5000;display:flex;flex-direction:column;gap:10px;align-items:center;pointer-events:none";
      document.body.appendChild(host);
    }
    const el = document.createElement("div");
    el.textContent = msg;
    el.style.cssText = `pointer-events:auto;font:600 0.85rem Inter,sans-serif;padding:14px 20px;border-radius:14px;
      background:${type === "error" ? "rgba(90,20,20,0.95)" : "rgba(20,20,20,0.95)"};color:#fff;
      border:1px solid ${type === "error" ? "rgba(255,120,120,0.4)" : "rgba(255,255,255,0.12)"};
      box-shadow:0 10px 30px rgba(0,0,0,0.5);max-width:90vw;transition:opacity .3s`;
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, type === "error" ? 6000 : 3500);
  }

  function showConfigWarning() {
    if (document.getElementById("tc-config-warning")) return;
    const bar = document.createElement("div");
    bar.id = "tc-config-warning";
    bar.style.cssText =
      "position:fixed;top:0;left:0;right:0;z-index:6000;background:#5a1414;color:#fff;font:600 0.8rem Inter,sans-serif;padding:12px 18px;text-align:center";
    bar.textContent = "Supabase isn't connected yet — add your project URL and anon key in /artists/config.js (see README).";
    document.body.appendChild(bar);
  }

  /* ---------------- public header ---------------- */

  async function loadHeader() {
    const slot = document.getElementById("header-placeholder");
    if (!slot) return;
    try {
      const res = await fetch("header.html");
      slot.innerHTML = await res.text();
    } catch (e) {
      console.error("Header failed to load:", e);
      return;
    }
    const toggle = document.getElementById("menuToggle");
    const side = document.getElementById("mobileSidebar");
    const overlay = document.getElementById("mobileOverlay");
    toggle && toggle.addEventListener("click", () => { side.classList.toggle("active"); overlay.classList.toggle("active"); });
    overlay && overlay.addEventListener("click", () => { side.classList.remove("active"); overlay.classList.remove("active"); });

    const cur = page();
    slot.querySelectorAll(".nav-links a, .mobile-sidebar a").forEach((a) => {
      if (a.getAttribute("href") === cur) a.classList.add("active");
    });

    if (configured) {
      const { data: { session } } = await sb.auth.getSession();
      if (session) {
        slot.querySelectorAll('a[href="logintcmg.html"]').forEach((a) => {
          a.href = "dashboardtcmg.html";
          a.textContent = "Dashboard";
        });
      }
    }
  }

  /* ---------------- portal auth + sidebar ---------------- */

  const never = () => new Promise(() => {}); // stops page code after a redirect

  async function requireAuth(opts = {}) {
    if (!configured) { showConfigWarning(); return never(); }

    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
      location.replace("logintcmg.html?next=" + encodeURIComponent(page() + location.search));
      return never();
    }
    const { data: profile, error } = await sb.from("profiles").select("*").eq("id", session.user.id).single();
    if (error || !profile) {
      console.error(error);
      await sb.auth.signOut();
      const why = error ? `${error.code || ""} ${error.message || ""}`.trim() : "no profile row for this account";
      location.replace("logintcmg.html?error=profile&why=" + encodeURIComponent(why.slice(0, 200)));
      return never();
    }
    if (opts.admin && profile.role !== "admin") {
      location.replace("dashboardtcmg.html");
      return never();
    }

    await loadSidebar(profile);
    document.documentElement.classList.add("authed");

    sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") location.replace("logintcmg.html");
    });

    return { session, user: session.user, profile };
  }

  async function loadSidebar(profile) {
    const slot = document.getElementById("sidebar-container");
    if (!slot) return;
    try {
      slot.innerHTML = await (await fetch("sidebar.html")).text();
    } catch (e) {
      console.error("Sidebar failed to load:", e);
      return;
    }
    const sidebar = document.getElementById("sidebar");
    const main = document.getElementById("main");
    const cur = page();

    slot.querySelectorAll("a.nav-item").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === cur));
    if (profile.role === "admin") slot.querySelectorAll("[data-admin]").forEach((el) => (el.hidden = false));

    const nameEl = document.getElementById("sidebarUser");
    if (nameEl) nameEl.textContent = profile.artist_name || profile.email || "";
    setSidebarAvatar(profile.avatar_url);

    const setCollapsed = (c) => {
      sidebar.classList.toggle("collapsed", c);
      main && main.classList.toggle("expanded", c);
    };
    let saved = false;
    try { saved = localStorage.getItem("tc-sidebar-collapsed") === "1"; } catch (e) { /* storage unavailable */ }
    setCollapsed(saved);

    document.getElementById("collapseBtn")?.addEventListener("click", () => {
      const c = !sidebar.classList.contains("collapsed");
      setCollapsed(c);
      try { localStorage.setItem("tc-sidebar-collapsed", c ? "1" : "0"); } catch (e) { /* ignore */ }
    });

    const toggle = document.getElementById("mobileToggle");
    const overlay = document.getElementById("overlay");
    toggle && toggle.addEventListener("click", () => {
      sidebar.classList.toggle("open");
      overlay && overlay.classList.toggle("active");
    });
    overlay && overlay.addEventListener("click", () => {
      sidebar.classList.remove("open");
      overlay.classList.remove("active");
    });

    document.getElementById("logoutBtn")?.addEventListener("click", async () => {
      await sb.auth.signOut();
      location.replace("logintcmg.html");
    });
  }

  function setSidebarAvatar(url) {
    const dot = document.querySelector(".sidebar-user .nav-icon");
    if (!dot) return;
    dot.innerHTML = url && isHttpUrl(url)
      ? `<img src="${esc(url)}" alt="" style="width:24px;height:24px;border-radius:50%;object-fit:cover">`
      : "●";
  }

  /* ---------------- misc ---------------- */

  // Supabase returns at most 1000 rows per request; page through larger tables.
  async function fetchAll(build, pageSize = 1000) {
    const out = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await build().range(from, from + pageSize - 1);
      if (error) throw error;
      out.push(...data);
      if (data.length < pageSize) return out;
    }
  }

  window.TC = {
    sb, cfg, configured,
    esc, num, fullNum, money, date, isoDay, toDate, pctChange, qs, safeNext, isHttpUrl, pageUrl,
    coverUrl, initials, statusBadge, STATUS, PLATFORMS,
    toast, showConfigWarning, loadHeader, requireAuth, fetchAll, setSidebarAvatar,
  };

  document.addEventListener("DOMContentLoaded", () => {
    if (!configured) showConfigWarning();
    loadHeader();
  });
})();
