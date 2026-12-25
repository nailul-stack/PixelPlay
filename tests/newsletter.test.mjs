import test from "node:test";
import assert from "node:assert/strict";
import { releases, digest } from "../netlify/functions/weekly.mjs";
import { handleNewsletter } from "../netlify/functions/newsletter.mjs";
import { actionLink } from "../netlify/lib/mail.mjs";

test("periode Senin–Minggu dan platform pelanggan", () => {
  const rows = [["December 6", "Lama", "WIN"], ["December 7", "Game A", "PS5"],
    ["December 13", "Game B", "NS2, WIN"], ["December 14", "Besok", "PS5"]];
  const html = `<table class="wikitable">${rows.map(row => `<tr><td>${row.join("</td><td>")}</td></tr>`).join("")}</table>`;
  const games = releases(html, 2026, Date.parse("2026-12-07"));
  assert.equal(games.length, 2);
  assert.match(digest(games, ["switch"]), /Game B/);
  assert.doesNotMatch(digest(games, ["ps5"]), /Game B/);
  assert.match(digest(games, []), /Game A.*Game B/s);
  assert.equal(digest(games, ["xbox"]), "");
});

test("email dari sesi, konfirmasi POST, pembatasan kirim dan berhenti tanpa login", async t => {
  process.env.BREVO_API_KEY = "mock";
  process.env.BREVO_SENDER_EMAIL = "test@example.org";
  const id = crypto.randomUUID();
  let record = null;
  const store = {
    getWithMetadata: async () => record,
    async setJSON(key, data, options) {
      assert.equal(key, id);
      assert.equal(options.onlyIfMatch, record?.etag);
      record = { data, etag: crypto.randomUUID() };
      return { modified: true, etag: record.etag };
    }
  };
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/auth/v1/user")) return Response.json({ id, email: "member@example.org" });
    if (url.includes("/rest/v1/profiles")) return Response.json([{ platforms: ["ps5"] }]);
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    sent.push(JSON.parse(init.body));
    return Response.json({});
  });
  const call = (url, method = "POST", headers = {}) => handleNewsletter(new Request(url, { method, headers }), () => store);
  const url = "https://pixelplayid.netlify.app/api/newsletter?mode=subscribe&email=other@example.org";
  const headers = { Authorization: "Bearer test" };
  assert.equal((await call(url)).status, 401);
  await call(url, "POST", headers);
  assert.deepEqual(sent[0].to, [{ email: "member@example.org" }]);
  assert.equal((await call(url, "POST", headers)).status, 429);
  assert.equal(sent.length, 1);
  const link = sent[0].textContent.match(/https:\S+/)[0];
  await call(link, "GET");
  await call(link + "x");
  assert.equal(record.data.state, "pending");
  await call(link);
  assert.equal(record.data.state, "active");
  await call(actionLink("stop", id, record.data.token));
  await call(link);
  assert.deepEqual(record.data, { state: "off" });
});
