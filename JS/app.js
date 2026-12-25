/* PixelPlay - app.js
   Akun login: Supabase Auth.
   Profil dan role: tabel public.profiles di Supabase Postgres.
   Role: "user" (bawaan) atau "admin". Akun pertama menjadi admin lewat trigger database. */
(function () {
  "use strict";

  var ROLE_ADMIN = "admin";
  var ROLE_USER = "user";
  var PROFILE_COLUMNS = "id,email,nama,role,genre,level,platforms,created_at";
  var client = null;
  var rememberLogin = false;

  function getClient() {
    if (client) return client;
    var config = window.PIXELPLAY_SUPABASE;
    if (!window.supabase || !config || !config.url || !config.key) {
      throw new Error("Supabase belum dikonfigurasi.");
    }
    var authStorage = {
      getItem: function (key) {
        try {
          var sessionValue = sessionStorage.getItem(key);
          if (sessionValue !== null) { rememberLogin = false; return sessionValue; }
          var localValue = localStorage.getItem(key);
          if (localValue !== null) { rememberLogin = true; return localValue; }
        } catch (e) {}
        return null;
      },
      setItem: function (key, value) {
        try {
          if (rememberLogin) {
            sessionStorage.removeItem(key);
            localStorage.setItem(key, value);
          } else {
            localStorage.removeItem(key);
            sessionStorage.setItem(key, value);
          }
        } catch (e) {}
      },
      removeItem: function (key) {
        try { sessionStorage.removeItem(key); localStorage.removeItem(key); } catch (e) {}
      }
    };
    client = window.supabase.createClient(config.url, config.key, {
      auth: {
        storage: authStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    return client;
  }

  function roleOf(profile) {
    return profile && profile.role === ROLE_ADMIN ? ROLE_ADMIN : ROLE_USER;
  }

  function authError(error, fallback) {
    var text = String((error && (error.message || error.error_description)) || "");
    if (/already registered|already exists|user already/i.test(text)) {
      return "Email ini sudah terdaftar. Silakan login.";
    }
    if (/invalid login credentials/i.test(text)) {
      return "Email atau kata sandi salah.";
    }
    if (/email not confirmed/i.test(text)) {
      return "Email belum dikonfirmasi. Cek kotak masuk email Anda.";
    }
    if (/password/i.test(text) && /(6|8|at least|length|characters)/i.test(text)) {
      return "Kata sandi minimal 8 karakter.";
    }
    if (/rate limit|too many|over_email/i.test(text)) {
      return "Terlalu banyak percobaan. Coba lagi beberapa saat lagi.";
    }
    if (/failed to fetch|network/i.test(text)) {
      return "Tidak bisa terhubung ke layanan akun. Periksa koneksi internet.";
    }
    return fallback || "Terjadi kesalahan. Coba lagi.";
  }

  async function currentProfile() {
    var result = await getClient().auth.getSession();
    if (result.error) throw result.error;
    var session = result.data.session;
    if (!session) return null;
    var profileResult = await getClient()
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", session.user.id)
      .maybeSingle();
    if (profileResult.error) throw profileResult.error;
    return profileResult.data || null;
  }

  /* ---------- Pesan di form ---------- */
  function showMsg(text, type) {
    var el = document.getElementById("form-msg");
    if (!el) return;
    el.textContent = text;
    el.className = "form-msg form-msg--" + type;
    el.hidden = false;
  }

  /* ---------- Daftar ---------- */
  async function handleRegister(form) {
    var supabaseClient = getClient();
    var fd = new FormData(form);
    var email = String(fd.get("email") || "").trim().toLowerCase();
    var nama = String(fd.get("nama") || "").trim();
    if (nama.length < 2) {
      showMsg("Nama panggilan minimal 2 karakter setelah spasi di awal dan akhir dihapus.", "error");
      return;
    }
    var sandi = String(fd.get("sandi") || "");
    if (sandi.length < 8) {
      showMsg("Kata sandi minimal 8 karakter.", "error");
      return;
    }
    var platforms = fd.getAll("platform").filter(function (value) {
      return ["pc", "ps5", "xbox", "switch"].indexOf(value) >= 0;
    });
    var options = {
      data: {
        nama: nama,
        genre: String(fd.get("genre") || ""),
        level: String(fd.get("level") || ""),
        platforms: platforms
      }
    };
    if (/^https?:$/.test(window.location.protocol)) {
      options.emailRedirectTo = new URL("login.html", window.location.href).href;
    }
    var result = await supabaseClient.auth.signUp({
      email: email,
      password: sandi,
      options: options
    });
    if (result.error) {
      showMsg(authError(result.error, "Gagal membuat akun. Coba lagi."), "error");
      return;
    }
    if (result.data.user && Array.isArray(result.data.user.identities) && result.data.user.identities.length === 0) {
      showMsg("Email ini sudah terdaftar. Silakan login.", "error");
      return;
    }
    if (!result.data.session) {
      showMsg("Akun berhasil dibuat. Cek email untuk konfirmasi, lalu login.", "ok");
      return;
    }
    if (option && !option.hidden && fd.get("newsletter") === "ya") {
      const state = await newsletter("subscribe");
      window.location.href = "index.html" + (state === "pending" ? "#newsletter" : "?mail=retry#newsletter");
      return;
    }
    window.location.href = "index.html";
  }

  async function newsletter(mode) {
    try {
      const session = (await getClient().auth.getSession()).data.session;
      if (!session) return "login";
      const response = await fetch("/api/newsletter?mode=" + mode, {
        method: mode === "status" ? "GET" : "POST",
        headers: { Authorization: "Bearer " + session.access_token },
        signal: AbortSignal.timeout(18000)
      });
      return (await response.json()).status;
    } catch { return "retry"; }
  }

  async function initNewsletter() {
    const panel = document.getElementById("newsletter");
    if (!panel) return;
    const status = document.getElementById("newsletter-status");
    const yes = document.getElementById("subscribe");
    const no = document.getElementById("unsubscribe");
    function render(state) {
      panel.hidden = state === "disabled" || state === "login";
      if (panel.hidden) return;
      const pending = state === "pending" || state === "wait";
      yes.hidden = state === "active";
      yes.textContent = pending ? "Kirim ulang konfirmasi" : "Berlangganan";
      no.hidden = !pending && state !== "active";
      no.textContent = pending ? "Batalkan permintaan" : "Berhenti berlangganan";
      status.textContent = ({
        active: "Langganan aktif. Kamu bisa berhenti kapan saja.",
        pending: "Cek kotak masuk atau spam. Tautan konfirmasi berlaku 24 jam.",
        wait: "Cek email konfirmasi. Kamu bisa meminta tautan baru satu jam setelah permintaan terakhir.",
        off: "Belum berlangganan. Kami akan mengirim tautan konfirmasi ke email akunmu."
      })[state] || "Status langganan belum tersedia. Coba muat ulang halaman.";
    }
    async function change(mode) {
      yes.disabled = no.disabled = true;
      status.textContent = "Memproses permintaan…";
      const state = await newsletter(mode);
      if (state === "retry") status.textContent = "Permintaan gagal. Coba lagi nanti.";
      else render(state);
      yes.disabled = no.disabled = false;
    }
    yes.onclick = () => change("subscribe");
    no.onclick = () => change("stop");
    render(await newsletter("status"));
    if (location.search.includes("mail=retry")) status.textContent = "Akun sudah dibuat. Pengiriman konfirmasi belum berhasil.";
    if (location.hash === "#newsletter") panel.scrollIntoView();
  }

  /* ---------- Login ---------- */
  async function handleLogin(form) {
    var fd = new FormData(form);
    var email = String(fd.get("email") || "").trim().toLowerCase();
    rememberLogin = fd.get("ingat") === "ya";
    var result = await getClient().auth.signInWithPassword({
      email: email,
      password: String(fd.get("sandi") || "")
    });
    if (result.error) {
      showMsg(authError(result.error), "error");
      return;
    }
    window.location.href = "index.html";
  }

  /* ---------- Pasang handler form ---------- */
  function initForms() {
    var form = document.querySelector("form[data-auth]");
    if (!form) return;
    var mode = form.getAttribute("data-auth");
    var btn = form.querySelector('button[type="submit"]');

    if (mode === "login" && /[?&]registered=1/.test(window.location.search)) {
      showMsg("Akun berhasil dibuat. Silakan login.", "ok");
    }
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (btn) btn.disabled = true;
      try {
        if (mode === "register") await handleRegister(form);
        else await handleLogin(form);
      } catch (err) {
        showMsg("Layanan akun tidak tersedia. Periksa koneksi internet lalu coba lagi.", "error");
      }
      if (btn) btn.disabled = false;
    });
  }

  /* ---------- Tampilan saat sudah login ---------- */
  async function initSession() {
    var adminPage = document.querySelector("[data-admin-page]");
    var profile = null;
    try { profile = await currentProfile(); } catch (e) {
      if (adminPage) window.location.replace("login.html");
      return null;
    }
    if (!profile) {
      if (adminPage) window.location.replace("login.html");
      return null;
    }
    if (document.querySelector("form[data-auth]")) {
      window.location.replace("index.html");
      return null;
    }
    var role = roleOf(profile);
    initNewsletter();
    if (adminPage && role !== ROLE_ADMIN) {
      window.location.replace("index.html");
      return null;
    }

    var nav = document.querySelector(".nav");
    if (nav) {
      var reg = nav.querySelector('a[href$="form.html"]');
      if (reg && reg.parentNode) reg.parentNode.remove();
      var login = nav.querySelector('a[href$="login.html"]');
      var loginItem = login && login.parentNode;
      if (role === ROLE_ADMIN) {
        var adminItem = document.createElement("li");
        var adminLink = document.createElement("a");
        adminLink.href = "admin.html";
        adminLink.textContent = "Admin";
        if (/\/admin\.html$/.test(window.location.pathname)) adminLink.setAttribute("aria-current", "page");
        adminItem.appendChild(adminLink);
        nav.insertBefore(adminItem, loginItem || null);
      }
      if (login && loginItem) {
        loginItem.textContent = "";
        var btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = "Keluar";
        btn.setAttribute("aria-label", "Keluar dari akun " + profile.nama);
        btn.addEventListener("click", async function () {
          btn.disabled = true;
          try { await getClient().auth.signOut(); } catch (e) { btn.disabled = false; return; }
          window.location.href = "index.html";
        });
        loginItem.appendChild(btn);
      }
    }
    var acct = document.getElementById("fn-3");
    if (acct && acct.parentNode) acct.parentNode.remove();
    document.querySelectorAll("[data-guest]").forEach(function (el) { el.remove(); });

    var kicker = document.querySelector(".hero__kicker .blink");
    if (kicker) kicker.textContent = "> PLAYER 1: " + String(profile.nama).toUpperCase();
    return { profile: profile, role: role };
  }

  /* ---------- Halaman admin ---------- */
  function initAdmin(access) {
    if (!document.querySelector("[data-admin-page]")) return;
    if (!access || access.role !== ROLE_ADMIN) return;
    var tbody = document.getElementById("admin-users");
    var count = document.getElementById("admin-count");
    if (!tbody) return;

    function addCell(row, text) {
      var td = document.createElement("td");
      td.textContent = text;
      row.appendChild(td);
      return td;
    }

    async function changeRole(account, nextRole, button) {
      if (button) button.disabled = true;
      var result;
      try {
        result = await getClient().rpc("admin_set_role", {
          target_id: account.id,
          new_role: nextRole
        });
      } catch (err) {
        result = { error: { message: "" } };
      }
      if (result.error) {
        var text = String(result.error.message || "");
        if (/Hanya admin/i.test(text)) {
          showMsg("Hanya admin yang dapat mengubah role.", "error");
          window.location.href = "index.html";
          return;
        }
        if (/Minimal harus ada satu admin/i.test(text)) {
          showMsg("Minimal harus ada satu admin. Promosikan akun lain terlebih dahulu.", "error");
        } else if (/tidak ditemukan/i.test(text)) {
          showMsg("Akun tidak ditemukan.", "error");
        } else if (/Role tidak valid/i.test(text)) {
          showMsg("Role tidak valid.", "error");
        } else {
          showMsg("Gagal menyimpan perubahan role. Coba lagi.", "error");
        }
        await render();
        return;
      }
      showMsg("Role " + (account.nama || account.email) + " sekarang " + (nextRole === ROLE_ADMIN ? "admin." : "user."), "ok");
      if (account.id === access.profile.id) {
        window.location.href = "index.html";
        return;
      }
      await render();
    }

    async function render() {
      var result;
      try {
        result = await getClient()
          .from("profiles")
          .select(PROFILE_COLUMNS)
          .order("email", { ascending: true });
      } catch (err) {
        result = { error: true };
      }
      if (result.error) {
        tbody.textContent = "";
        if (count) count.textContent = "";
        showMsg("Gagal memuat data akun. Periksa koneksi internet lalu muat ulang halaman.", "error");
        return;
      }
      var users = result.data || [];
      var adminCount = users.filter(function (user) { return roleOf(user) === ROLE_ADMIN; }).length;
      if (count) count.textContent = users.length + " akun · " + adminCount + " admin";
      tbody.textContent = "";
      users.forEach(function (account) {
        var role = roleOf(account);
        var nextRole = role === ROLE_ADMIN ? ROLE_USER : ROLE_ADMIN;
        var row = document.createElement("tr");
        addCell(row, String(account.nama || "-"));
        addCell(row, account.email || "-");
        var roleCell = addCell(row, "");
        var badge = document.createElement("span");
        badge.className = "role-tag role-tag--" + role;
        badge.textContent = role === ROLE_ADMIN ? "Admin" : "User";
        roleCell.appendChild(badge);
        var actionCell = addCell(row, "");
        var button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn--sm";
        button.textContent = nextRole === ROLE_ADMIN ? "Jadikan admin" : "Jadikan user";
        button.setAttribute("aria-label", button.textContent + ": " + (account.nama || account.email));
        if (role === ROLE_ADMIN && adminCount === 1) {
          button.disabled = true;
          button.title = "Minimal harus ada satu admin.";
        }
        button.addEventListener("click", function () { return changeRole(account, nextRole, button); });
        actionCell.appendChild(button);
        tbody.appendChild(row);
      });
    }

    return render();
  }

  /* ---------- Poster: kalau gambar belum ada, tampilkan placeholder ---------- */
  function initPosters() {
    document.querySelectorAll(".card__poster img").forEach(function (img) {
      function drop() { img.remove(); }
      if (img.complete && img.naturalWidth === 0) drop();
      else img.addEventListener("error", drop);
    });
  }

  const option = document.getElementById("newsletter-option");
  if (option) {
    fetch("/api/newsletter?mode=available").then(response => response.json())
      .then(data => { option.hidden = data.status !== "ready"; }).catch(() => {});
  }
  initForms();
  initPosters();
  initSession().then(initAdmin);
})();
