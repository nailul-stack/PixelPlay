import test from "node:test";
import assert from "node:assert/strict";
import handler from "../netlify/functions/game.mjs";

const get = path => handler(new Request(`https://pixelplayid.netlify.app/api/${path}`));

test("berita Netlify menyaring aplikasi lain dan cache berganti Senin WIB", async t => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-27T16:59:00Z"));
  t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("storesearch")) return Response.json({ items: [{ name: "Game A", type: "app", id: 12 }] });
    if (url.includes("appdetails")) return Response.json({ 12: { data: { short_description: "<b>Halo</b>" } } });
    return new Response(`<rss><channel>${[12, 123].map(id => `<item>
      <title>Patch ${id}</title><link>https://store.steampowered.com/news/app/${id}/view/1</link>
      <pubDate>Fri, 18 Dec 2026 08:38:39 +0000</pubDate>
      <description><![CDATA[<p>Kabar</p>]]></description></item>`).join("")}</channel></rss>`);
  });
  const response = await get("news?title=Game+A");
  assert.match(response.headers.get("Netlify-CDN-Cache-Control"), /s-maxage=60$/);
  const data = await response.json();
  assert.equal(data.description, "Halo");
  assert.deepEqual(data.items.map(i => [i.title, i.summary]), [["Patch 12", "Kabar"]]);
  assert.equal((await get("poster?title=+++")).status, 400);
});
