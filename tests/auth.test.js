// Jalankan dengan Node.js 24: node --test tests/auth.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync, existsSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = readFileSync(path.join(root, "JS/app.js"), "utf8");
const SESSION_KEY = "pixelplay-test-auth-token";
const email = "ana@example.org";
const settle = async (rounds = 8) => {
  for (let i = 0; i < rounds; i++) await new Promise(setImmediate);
};

class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.listeners = {};
    this._text = "";
    this.className = "";
    this.hidden = false;
    this.disabled = false;
    this.removed = false;
  }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
  set textContent(value) {
    this._text = String(value);
    this.children.forEach(child => { child.parentNode = null; });
    this.children = [];
  }
  appendChild(child) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, reference) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    const index = reference ? this.children.indexOf(reference) : -1;
    if (index < 0) this.children.push(child);
    else this.children.splice(index, 0, child);
    return child;
  }
  remove() {
    if (this.parentNode) {
      const index = this.parentNode.children.indexOf(this);
      if (index >= 0) this.parentNode.children.splice(index, 1);
      this.parentNode = null;
    }
    this.removed = true;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  async dispatch(type, event = {}) {
    for (const fn of this.listeners[type] || []) {
      await fn({ preventDefault() {}, ...event });
    }
  }
  querySelector(selector) {
    for (const element of descendants(this)) {
      if (matches(element, selector)) return element;
    }
    return null;
  }
}

function descendants(node, result = []) {
  for (const child of node.children) {
    result.push(child);
    descendants(child, result);
  }
  return result;
}

function matches(element, selector) {
  if (selector === 'button[type="submit"]') return element.tagName === "BUTTON" && element.type === "submit";
  if (selector === "[data-guest]") return element.getAttribute("data-guest") !== null;
  const link = /^a\[href\$="(.+)"\]$/.exec(selector);
  if (link) return element.tagName === "A" && String(element.href || "").endsWith(link[1]);
  if (selector.startsWith(".")) return element.className.split(/\s+/).includes(selector.slice(1));
  return false;
}

function storage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
}

function findLink(root, href) {
  return descendants(root).find(el => el.tagName === "A" && el.href === href) || null;
}

function findButton(root, text) {
  return descendants(root).find(el => el.tagName === "BUTTON" && el.textContent === text) || null;
}

/* Backend tiruan: meniru Supabase Auth + tabel profiles dengan RLS dan RPC admin_set_role. */
function createBackend() {
  const profiles = new Map();
  const sessions = new Map();
  let sequence = 0;
  let tokenSequence = 0;

  function makeId() {
    sequence += 1;
    return `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
  }

  function publicProfile(profile) {
    const { password, ...rest } = profile;
    return { ...rest, platforms: [...rest.platforms] };
  }

  function adminCount() {
    return [...profiles.values()].filter(profile => profile.role === "admin").length;
  }

  function createSession(profile) {
    tokenSequence += 1;
    const session = {
      access_token: `token-${tokenSequence}`,
      user: { id: profile.id, email: profile.email }
    };
    sessions.set(session.access_token, profile.id);
    return session;
  }

  function sessionForToken(token) {
    if (!token || !sessions.has(token)) return null;
    const profile = profiles.get(sessions.get(token));
    if (!profile) return null;
    return { access_token: token, user: { id: profile.id, email: profile.email } };
  }

  return {
    profiles,
    adminCount,
    profileByEmail(value) {
      const found = [...profiles.values()].find(profile => profile.email === String(value).toLowerCase());
      return found ? publicProfile(found) : null;
    },
    signUp({ email: rawEmail, password, options }) {
      const normalized = String(rawEmail || "").trim().toLowerCase();
      const existing = [...profiles.values()].find(profile => profile.email === normalized);
      if (existing) {
        return {
          data: { user: { id: existing.id, email: normalized, identities: [] }, session: null },
          error: null
        };
      }
      if (String(password || "").length < 6) {
        return {
          data: { user: null, session: null },
          error: { message: "Password should be at least 6 characters." }
        };
      }
      const metadata = (options && options.data) || {};
      const nama = String(metadata.nama || "").trim();
      if (nama.length < 2) {
        return {
          data: { user: null, session: null },
          error: { message: "Database error saving new user" }
        };
      }
      const id = makeId();
      const profile = {
        id,
        email: normalized,
        nama,
        role: adminCount() === 0 ? "admin" : "user",
        genre: String(metadata.genre || ""),
        level: String(metadata.level || ""),
        platforms: Array.isArray(metadata.platforms) ? [...metadata.platforms] : [],
        created_at: `2026-12-25T00:00:${String(sequence).padStart(2, "0")}Z`,
        password: String(password)
      };
      profiles.set(id, profile);
      const session = createSession(profile);
      return {
        data: { user: { id, email: normalized, identities: [{ id }] }, session },
        error: null
      };
    },
    signIn({ email: rawEmail, password }) {
      const normalized = String(rawEmail || "").trim().toLowerCase();
      const profile = [...profiles.values()].find(item => item.email === normalized);
      if (!profile || profile.password !== String(password || "")) {
        return { data: { user: null, session: null }, error: { message: "Invalid login credentials" } };
      }
      return {
        data: { user: { id: profile.id, email: profile.email }, session: createSession(profile) },
        error: null
      };
    },
    signOut(token) {
      if (token) sessions.delete(token);
      return { error: null };
    },
    sessionForToken,
    select(token, filters, sort, single) {
      const session = sessionForToken(token);
      if (!session) return { data: single ? null : [], error: { message: "permission denied" } };
      const me = profiles.get(session.user.id);
      if (!me) return { data: single ? null : [], error: { message: "permission denied" } };
      let rows = [...profiles.values()];
      if (single) {
        const idFilter = filters.find(([column]) => column === "id");
        const row = idFilter ? rows.find(profile => profile.id === idFilter[1]) : null;
        const visible = row && (row.id === me.id || me.role === "admin");
        return { data: visible ? publicProfile(row) : null, error: null };
      }
      if (me.role !== "admin") rows = rows.filter(profile => profile.id === me.id);
      for (const [column, value] of filters) {
        rows = rows.filter(profile => profile[column] === value);
      }
      if (sort) {
        const direction = sort.ascending === false ? -1 : 1;
        rows.sort((a, b) => String(a[sort.column]).localeCompare(String(b[sort.column])) * direction);
      }
      return { data: rows.map(publicProfile), error: null };
    },
    setRole(token, args) {
      const session = sessionForToken(token);
      const me = session ? profiles.get(session.user.id) : null;
      if (!me || me.role !== "admin") {
        return { data: null, error: { message: "Hanya admin yang dapat mengubah role." } };
      }
      const targetId = args && args.target_id;
      const newRole = args && args.new_role;
      if (newRole !== "user" && newRole !== "admin") {
        return { data: null, error: { message: "Role tidak valid." } };
      }
      const target = profiles.get(targetId);
      if (!target) return { data: null, error: { message: "Akun tidak ditemukan." } };
      if (target.role === newRole) return { data: null, error: null };
      if (target.role === "admin" && adminCount() <= 1) {
        return { data: null, error: { message: "Minimal harus ada satu admin." } };
      }
      target.role = newRole;
      return { data: null, error: null };
    }
  };
}

function createClient(backend, authStorage) {
  function readToken() {
    try {
      const raw = authStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw).access_token : null;
    } catch (error) {
      return null;
    }
  }
  function persist(session) {
    authStorage.setItem(SESSION_KEY, JSON.stringify({
      access_token: session.access_token,
      user: session.user
    }));
  }
  function from(table) {
    assert.equal(table, "profiles", "tabel tak terduga: " + table);
    const filters = [];
    let sort = null;
    let single = false;
    const query = {
      select() { return query; },
      eq(column, value) { filters.push([column, value]); return query; },
      order(column, options = {}) {
        sort = { column, ascending: options.ascending !== false };
        return query;
      },
      maybeSingle() {
        single = true;
        return Promise.resolve(backend.select(readToken(), filters, sort, true));
      },
      then(resolve, reject) {
        return Promise.resolve(backend.select(readToken(), filters, sort, single)).then(resolve, reject);
      }
    };
    return query;
  }
  return {
    auth: {
      async getSession() {
        return { data: { session: backend.sessionForToken(readToken()) }, error: null };
      },
      async signUp(input) {
        const result = backend.signUp(input);
        if (!result.error && result.data.session) persist(result.data.session);
        return result;
      },
      async signInWithPassword(input) {
        const result = backend.signIn(input);
        if (!result.error && result.data.session) persist(result.data.session);
        return result;
      },
      async signOut() {
        const result = backend.signOut(readToken());
        authStorage.removeItem(SESSION_KEY);
        return result;
      }
    },
    from,
    async rpc(name, args) {
      assert.equal(name, "admin_set_role");
      return backend.setRole(readToken(), args);
    }
  };
}

function browser() {
  const backend = createBackend();
  const localStorage = storage();
  const sessionStorage = storage();
  const fakeSupabase = {
    createClient(url, key, options) {
      assert.ok(url && key, "Project URL dan kunci publik harus terisi");
      assert.doesNotMatch(String(key), /service_role|sb_secret_/, "kunci rahasia tidak boleh dipakai di frontend");
      assert.ok(options && options.auth && options.auth.storage, "storage autentikasi harus diatur");
      return createClient(backend, options.auth.storage);
    }
  };

  async function open(options = {}) {
    const { mode = null, fields = {}, adminPage = false, search = "" } = options;
    const pathname = adminPage ? "/HTML/admin.html"
      : mode === "register" ? "/HTML/form.html"
        : mode === "login" ? "/HTML/login.html" : "/HTML/index.html";
    const location = {
      href: `http://localhost:5500${pathname}${search}`,
      pathname,
      search,
      protocol: "http:",
      replace(url) { this.replaced = url; this.href = url; }
    };
    const nav = new Element("ul");
    nav.className = "nav";
    for (const [text, href, className] of [
      ["Home", "index.html", ""], ["About", "about.html", ""], ["Berita", "berita.html", ""],
      ["Daftar", "form.html", "nav__cta"], ["Login", "login.html", ""]
    ]) {
      const li = new Element("li");
      const link = new Element("a");
      link.href = href;
      link.textContent = text;
      link.className = className;
      li.appendChild(link);
      nav.appendChild(li);
    }

    const footerColumn = new Element("nav");
    const fn3 = new Element("h2");
    fn3.id = "fn-3";
    footerColumn.appendChild(fn3);
    const kicker = new Element("span");
    kicker.className = "blink";
    const guestNodes = [new Element("a"), new Element("section")];
    guestNodes.forEach(node => node.setAttribute("data-guest", ""));
    const roots = [nav, footerColumn, kicker, ...guestNodes];
    const ids = { "fn-3": fn3 };
    let form = null;
    let message = null;
    let adminMarker = null;
    let tbody = null;
    let count = null;

    if (mode) {
      form = new Element("form");
      form.setAttribute("data-auth", mode);
      const submit = new Element("button");
      submit.type = "submit";
      submit.textContent = mode === "register" ? "Buat Akun" : "Masuk";
      form.appendChild(submit);
      message = new Element("p");
      message.id = "form-msg";
      message.hidden = true;
      ids["form-msg"] = message;
      roots.push(form, message);
    }

    if (adminPage) {
      adminMarker = new Element("main");
      adminMarker.setAttribute("data-admin-page", "");
      count = new Element("p");
      count.id = "admin-count";
      message = new Element("p");
      message.id = "form-msg";
      message.hidden = true;
      tbody = new Element("tbody");
      tbody.id = "admin-users";
      ids["admin-count"] = count;
      ids["form-msg"] = message;
      ids["admin-users"] = tbody;
      adminMarker.appendChild(count);
      adminMarker.appendChild(message);
      adminMarker.appendChild(tbody);
      roots.push(adminMarker);
    }

    const document = {
      querySelector(selector) {
        if (selector === "form[data-auth]") return form;
        if (selector === ".nav") return nav;
        if (selector === "[data-admin-page]") return adminMarker;
        if (selector === ".hero__kicker .blink") return kicker;
        for (const root of roots) {
          if (matches(root, selector)) return root;
          const found = root.querySelector(selector);
          if (found) return found;
        }
        return null;
      },
      querySelectorAll(selector) {
        const found = [];
        for (const root of roots) {
          if (matches(root, selector)) found.push(root);
          for (const el of descendants(root)) if (matches(el, selector)) found.push(el);
        }
        return found;
      },
      getElementById: id => ids[id] || null,
      createElement: tag => new Element(tag)
    };

    class FakeFormData {
      constructor() {
        this.fields = {
          email, nama: " Ana ", sandi: "contoh123", level: "santai", setuju: "ya", ...fields
        };
      }
      get(name) {
        const value = this.fields[name];
        if (value == null) return null;
        return Array.isArray(value) ? (value[0] ?? null) : String(value);
      }
      getAll(name) {
        const value = this.fields[name];
        if (value == null) return [];
        return Array.isArray(value) ? value.map(String) : [String(value)];
      }
    }

    const window = {
      location,
      PIXELPLAY_SUPABASE: {
        url: "https://contoh.supabase.co",
        key: "sb_publishable_contoh"
      },
      supabase: fakeSupabase
    };

    vm.runInNewContext(source, {
      document, window, localStorage, sessionStorage, FormData: FakeFormData, URL
    });
    await settle();

    return {
      location, document, nav, form, tbody, count, guestNodes, fn3, footerColumn, kicker,
      get message() { return message; },
      get error() { return message ? message.textContent : ""; },
      submit: () => form.dispatch("submit", { preventDefault() {} }),
      click: async button => { await button.dispatch("click"); await settle(); }
    };
  }

  return { open, localStorage, sessionStorage, backend };
}

async function registerUser(app, fields = {}) {
  const page = await app.open({ mode: "register", fields });
  await page.submit();
  assert.equal(page.error, "", "pendaftaran harus berhasil: " + page.error);
  assert.equal(page.location.href, "index.html");
  await logoutUser(app);
  return page;
}

async function loginUser(app, fields = {}) {
  const page = await app.open({ mode: "login", fields });
  await page.submit();
  assert.equal(page.error, "", "login harus berhasil: " + page.error);
  assert.equal(page.location.href, "index.html");
  return page;
}

async function logoutUser(app) {
  const page = await app.open();
  const button = findButton(page.nav, "Keluar");
  assert.ok(button, "tombol Keluar harus ada");
  await page.click(button);
  return page;
}

function adminRow(page, accountEmail) {
  return page.tbody.children.find(row => row.children[1].textContent === accountEmail);
}

test("validasi pendaftaran dan preferensi game tersaring sebelum dikirim", async () => {
  const app = browser();

  for (const nama of ["  ", " A "]) {
    const page = await app.open({ mode: "register", fields: { nama } });
    await page.submit();
    assert.match(page.error, /Nama/);
  }
  const shortPassword = await app.open({ mode: "register", fields: { sandi: "1234567" } });
  await shortPassword.submit();
  assert.match(shortPassword.error, /8 karakter/);
  assert.equal(app.backend.profiles.size, 0);

  const page = await app.open({
    mode: "register",
    fields: {
      email: " Ana@Example.ORG ", nama: " Ana ", sandi: "rahasia123",
      platform: ["pc", "ps5", "bukan-platform", "xbox"], genre: "action", level: "rutin",
      newsletter: "ya"
    }
  });
  await page.submit();
  assert.equal(page.error, "");
  assert.equal(page.location.href, "index.html");

  const profile = app.backend.profileByEmail(email);
  assert.equal(profile.nama, "Ana");
  assert.equal(profile.role, "admin");
  assert.equal(profile.genre, "action");
  assert.equal(profile.level, "rutin");
  assert.deepEqual(profile.platforms, ["pc", "ps5", "xbox"]);
  assert.equal("newsletter" in profile, false);
  assert.equal(app.localStorage.getItem("pixelplay_users"), null, "akun lama di localStorage tidak boleh dibuat lagi");
  assert.ok(app.sessionStorage.getItem(SESSION_KEY), "sesi bawaan disimpan di sessionStorage");
  assert.equal(app.localStorage.getItem(SESSION_KEY), null);
});

test("akun pertama admin, akun berikutnya user, email duplikat ditolak", async () => {
  const app = browser();
  await registerUser(app);

  const duplicate = await app.open({ mode: "register", fields: { email: email.toUpperCase() } });
  await duplicate.submit();
  assert.match(duplicate.error, /sudah terdaftar/);
  assert.equal(app.backend.profiles.size, 1);

  await registerUser(app, { email: "budi@example.org", nama: "Budi" });
  assert.equal(app.backend.profileByEmail(email).role, "admin");
  assert.equal(app.backend.profileByEmail("budi@example.org").role, "user");
  assert.equal(app.backend.profiles.size, 2);
});

test("login, ingat saya, tampilan beranda, tautan admin, dan keluar", async () => {
  const app = browser();
  await registerUser(app);
  await registerUser(app, { email: "budi@example.org", nama: "Budi" });

  const wrong = await app.open({ mode: "login", fields: { sandi: "keliru123" } });
  await wrong.submit();
  assert.match(wrong.error, /salah/);

  for (const ingat of ["", "ya"]) {
    await loginUser(app, { ingat });
    const used = ingat ? app.localStorage : app.sessionStorage;
    const unused = ingat ? app.sessionStorage : app.localStorage;
    assert.ok(JSON.parse(used.getItem(SESSION_KEY)).access_token);
    assert.equal(unused.getItem(SESSION_KEY), null);

    const home = await app.open();
    assert.ok(home.guestNodes.every(node => node.removed));
    assert.equal(home.footerColumn.removed, true);
    assert.equal(home.kicker.textContent, "> PLAYER 1: ANA");
    const adminLink = findLink(home.nav, "admin.html");
    assert.ok(adminLink);
    assert.equal(adminLink.getAttribute("aria-current"), null);
    assert.ok(findButton(home.nav, "Keluar"));
    assert.equal(findLink(home.nav, "form.html"), null);

    const admin = await app.open({ adminPage: true });
    assert.equal(admin.count.textContent, "2 akun · 1 admin");
    const adminNavLink = findLink(admin.nav, "admin.html");
    assert.ok(adminNavLink);
    assert.equal(adminNavLink.getAttribute("aria-current"), "page");
    assert.equal(adminRow(admin, email).children[2].textContent, "Admin");
    assert.equal(adminRow(admin, email).children[3].children[0].disabled, true);
    assert.equal(adminRow(admin, "budi@example.org").children[2].textContent, "User");

    await logoutUser(app);
    assert.equal(app.localStorage.getItem(SESSION_KEY), null);
    assert.equal(app.sessionStorage.getItem(SESSION_KEY), null);
  }

  await loginUser(app, { email: "budi@example.org" });
  const userHome = await app.open();
  assert.equal(findLink(userHome.nav, "admin.html"), null);
  assert.ok(findButton(userHome.nav, "Keluar"));
  const blocked = await app.open({ adminPage: true });
  assert.equal(blocked.location.replaced, "index.html");
  assert.equal(blocked.tbody.children.length, 0);
  await logoutUser(app);

  const guest = await app.open({ adminPage: true });
  assert.equal(guest.location.replaced, "login.html");
});

test("admin bisa promosi user; admin terakhir dilindungi di tampilan dan di server", async () => {
  const app = browser();
  await registerUser(app);
  await registerUser(app, { email: "budi@example.org", nama: "Budi" });
  await registerUser(app, { email: "citra@example.org", nama: "Citra" });

  await loginUser(app);
  let admin = await app.open({ adminPage: true });
  assert.equal(admin.count.textContent, "3 akun · 1 admin");

  const lastAdminButton = adminRow(admin, email).children[3].children[0];
  assert.equal(lastAdminButton.disabled, true);
  await admin.click(lastAdminButton);
  assert.match(admin.error, /Minimal harus ada satu admin/);
  assert.equal(app.backend.profileByEmail(email).role, "admin", "server harus menolak demosi admin terakhir");

  admin = await app.open({ adminPage: true });
  const promote = adminRow(admin, "budi@example.org").children[3].children[0];
  assert.equal(promote.textContent, "Jadikan admin");
  await admin.click(promote);
  assert.match(admin.error, /sekarang admin/);
  assert.equal(app.backend.profileByEmail("budi@example.org").role, "admin");
  assert.equal(admin.count.textContent, "3 akun · 2 admin");

  const demoteSelf = adminRow(admin, email).children[3].children[0];
  assert.equal(demoteSelf.disabled, false);
  assert.equal(demoteSelf.textContent, "Jadikan user");
  await admin.click(demoteSelf);
  assert.equal(admin.location.href, "index.html");
  assert.equal(app.backend.profileByEmail(email).role, "user");
  assert.equal(app.backend.profileByEmail("budi@example.org").role, "admin");

  const home = await app.open();
  assert.equal(findLink(home.nav, "admin.html"), null);
  await logoutUser(app);

  await loginUser(app, { email: "budi@example.org" });
  admin = await app.open({ adminPage: true });
  assert.equal(admin.count.textContent, "3 akun · 1 admin");
  assert.equal(adminRow(admin, "budi@example.org").children[3].children[0].disabled, true);
});

test("semua halaman memuat Supabase lokal, config, lalu app.js; config hanya berisi kunci publik", () => {
  const pages = ["index", "about", "berita", "form", "login", "admin"];
  for (const name of pages) {
    const html = readFileSync(path.join(root, "HTML", `${name}.html`), "utf8");
    const vendor = html.indexOf("../JS/vendor/supabase.min.js");
    const config = html.indexOf("../JS/supabase-config.js");
    const app = html.indexOf("../JS/app.js");
    assert.ok(vendor >= 0, `${name}.html harus memuat pustaka Supabase lokal`);
    assert.ok(config > vendor, `${name}.html harus memuat config setelah pustaka Supabase`);
    assert.ok(app > config, `${name}.html harus memuat app.js setelah config`);
    assert.doesNotMatch(html, /localStorage/, `${name}.html tidak boleh lagi menyebut localStorage`);
  }
  assert.ok(existsSync(path.join(root, "JS/vendor/supabase.min.js")));
  const configSource = readFileSync(path.join(root, "JS/supabase-config.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(configSource, sandbox);
  const config = sandbox.window.PIXELPLAY_SUPABASE;
  assert.ok(config && config.url && config.key, "config harus berisi url dan key");
  assert.match(config.url, /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/);
  assert.doesNotMatch(String(config.key), /service_role|sb_secret_/i);
});
