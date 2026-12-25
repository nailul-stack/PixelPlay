import { subscriptions, configured, send, actionLink, site } from "../lib/mail.mjs";

export const config = { path: "/api/newsletter" };
const supabase = "https://eyvuchsyadtfnhwtrnum.supabase.co";
const apikey = "sb_publishable_A_5XYnZAgzGW4XDEh4Fo7g_z1ni2E5z";
const day = 86400000;
const json = (status, code = 200) => Response.json({ status }, {
  status: code, headers: { "Cache-Control": "no-store" }
});

function page(message, button = "") {
  return new Response(`<!doctype html><html lang="id"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Email mingguan | PixelPlay</title><link rel="stylesheet" href="/CSS/style.css">
    <main class="container section stack"><h1>PixelPlay</h1><p>${message}</p>
    ${button ? `<form method="post"><button class="btn">${button}</button></form>` : ""}
    <a href="${site}/html/">Kembali ke PixelPlay</a></main></html>`, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'" }
  });
}

async function emailAction(req, params, store) {
  const id = params.get("id");
  const confirm = params.get("action") === "confirm";
  const invalid = () => page("Tautan tidak berlaku. Masuk ke PixelPlay untuk mengatur langganan.");
  if (!/^[a-f0-9-]{36}$/.test(id) || !params.get("token")) return invalid();
  const record = await store.getWithMetadata(id, { type: "json" });
  const data = record?.data;
  if (!data || data.token !== params.get("token")) return invalid();
  if (confirm && (data.state !== "pending" || Date.now() - data.requested >= day)) return invalid();
  if (!confirm && (params.get("action") !== "stop" || data.state !== "active")) return invalid();
  // Pemindai tautan di aplikasi email tidak boleh mengubah langganan lewat GET.
  if (req.method === "GET") return confirm
    ? page("Terima ringkasan game sesuai platform setiap Senin?", "Konfirmasi langganan")
    : page("Berhenti menerima ringkasan game mingguan?", "Berhenti berlangganan");
  const next = confirm
    ? { ...data, state: "active", confirmed: Date.now(), token: crypto.randomUUID() }
    : { state: "off" };
  const saved = await store.setJSON(id, next, { onlyIfMatch: record.etag });
  if (!saved.modified) return invalid();
  return page(confirm ? "Langganan aktif. Sampai jumpa hari Senin!" : "Langganan sudah dihentikan.");
}

export default function newsletter(req) {
  return handleNewsletter(req, subscriptions);
}

export async function handleNewsletter(req, openStore) {
  if (!["GET", "POST"].includes(req.method)) return json("invalid", 405);
  const params = new URL(req.url).searchParams;
  if (params.has("action")) return emailAction(req, params, openStore());
  if (req.method === "GET" && params.get("mode") === "available") return json(configured() ? "ready" : "disabled");
  if (!configured()) return json("disabled", 503);
  const Authorization = req.headers.get("Authorization");
  if (!Authorization?.startsWith("Bearer ")) return json("login", 401);
  const headers = { apikey, Authorization };
  const auth = await fetch(`${supabase}/auth/v1/user`, { headers });
  if (!auth.ok) return json("login", 401);
  const { id, email } = await auth.json();
  if (!id || !email) return json("login", 401);
  const store = openStore();
  const record = await store.getWithMetadata(id, { type: "json" });
  const data = record?.data;
  const expired = data?.state === "pending" && Date.now() - data.requested >= day;
  const state = data?.email === email && !expired ? data.state : "off";
  if (req.method === "GET") return json(state);
  const condition = record ? { onlyIfMatch: record.etag } : { onlyIfNew: true };
  if (params.get("mode") === "stop") {
    const result = await store.setJSON(id, { state: "off", requested: data?.requested }, condition);
    return result.modified ? json("off") : json("retry", 409);
  }
  if (params.get("mode") !== "subscribe") return json("invalid", 400);
  if (state === "active") return json(state);
  if (data?.requested && Date.now() - data.requested < 3600000) return json("wait", 429);
  const profile = await fetch(`${supabase}/rest/v1/profiles?select=platforms&id=eq.${id}`, { headers });
  if (!profile.ok) return json("retry", 502);
  const [row] = await profile.json();
  if (!row) return json("login", 401);
  const platforms = ["pc", "ps5", "switch", "xbox"].filter(p => row.platforms.includes(p));
  const token = crypto.randomUUID();
  const saved = await store.setJSON(id, {
    state: "pending", email, platforms, requested: Date.now(), token
  }, condition);
  if (!saved.modified) return json("retry", 409);
  try {
    await send(email, "Konfirmasi langganan PixelPlay",
      `Ingin menerima ringkasan rilis game setiap Senin? Konfirmasi dalam 24 jam:\n\n${actionLink("confirm", id, token)}\n\nJika kamu tidak meminta email ini, abaikan saja. Kamu tidak akan berlangganan.`);
    return json("pending");
  } catch {
    await store.setJSON(id, { state: "off" }, { onlyIfMatch: saved.etag });
    return json("retry", 502);
  }
}
