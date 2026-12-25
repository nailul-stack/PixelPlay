import { parseDocument, DomUtils as dom } from "htmlparser2";

export const config = { path: ["/api/poster", "/api/cover", "/api/news"] };
const store = "https://store.steampowered.com";
const normalize = value => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

async function request(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function steamId(title) {
  const query = new URLSearchParams({ term: title, l: "english", cc: "id" });
  const { items } = await (await request(`${store}/api/storesearch/?${query}`)).json();
  return items.find(item => item.type === "app" && normalize(item.name) === normalize(title))?.id ?? null;
}

async function cover(title) {
  const query = new URLSearchParams({ page: "1", query: title, type: "games" });
  const response = await request(`https://backloggd.com/search/results.turbo_stream?${query}`).catch(() => null);
  if (response) {
    const doc = parseDocument(await response.text());
    for (const { attribs } of dom.getElementsByTagName("img", doc)) {
      if (normalize(attribs.alt || "") === normalize(title) &&
          /^https:\/\/images\.igdb\.com\/igdb\/image\/upload\/t_cover_big\/co\w+\.jpg$/.test(attribs.src)) {
        return attribs.src;
      }
    }
  }
  const id = await steamId(title);
  if (!id) return null;
  const { data } = await (await request(`https://api.steamcmd.net/v1/info/${id}`)).json();
  const capsule = data?.[id]?.common?.library_assets_full?.library_capsule;
  const path = capsule?.image2x?.english || capsule?.image?.english;
  return /^[a-f0-9]+\/library_capsule(?:_2x)?\.jpg$/.test(path)
    ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/${path}` : null;
}

function excerpt(html, length) {
  const text = dom.textContent(parseDocument(html.replace(/<[^>]*>/g, " "))).replace(/\s+/g, " ").trim();
  return text.length > length ? text.slice(0, length - 1) + "…" : text;
}

async function headlines(title, app) {
  const query = new URLSearchParams({ q: `"${title}" game when:365d`, hl: "en-US", gl: "US", ceid: "US:en" });
  const url = app ? `${store}/feeds/news/app/${app}/?l=english` : `https://news.google.com/rss/search?${query}`;
  const xml = await (await request(url)).text();
  const feed = parseDocument(xml, { xmlMode: true });
  const rows = [];
  for (const item of dom.getElementsByTagName("item", feed)) {
    const field = key => dom.textContent(dom.getElementsByTagName(key, item)).trim();
    const link = field("link");
    const headline = field("title");
    const date = Date.parse(field("pubDate")) / 1000;
    if (!headline || !Number.isFinite(date)) continue;
    if (app ? !link.startsWith(`${store}/news/app/${app}/`)
      : !link.startsWith("https://news.google.com/") || !normalize(headline).includes(normalize(title))) continue;
    rows.push({
      title: headline, date, url: link, source: app ? "Steam" : field("source") || "Google News",
      summary: app ? excerpt(field("description"), 280) : ""
    });
  }
  return rows.sort((a, b) => b.date - a.date).slice(0, 3);
}

async function news(title) {
  const app = await steamId(title).catch(() => null);
  const [details, updates] = app ? await Promise.all([
    request(`${store}/api/appdetails?appids=${app}&cc=id&l=indonesian`).then(r => r.json()).catch(() => null),
    headlines(title, app).catch(() => [])
  ]) : [null, []];
  const items = updates.length ? updates : await headlines(title).catch(() => null);
  const description = excerpt(details?.[app]?.data?.short_description || "", 600);
  return { app, description, items: items || [], unavailable: !items };
}

export default async function handler(req) {
  const url = new URL(req.url);
  const title = url.searchParams.get("title")?.trim();
  if (req.method !== "GET") return new Response(null, { status: 405 });
  if (!title || title.length > 160 || !normalize(title)) return new Response(null, { status: 400 });
  const lookup = { "/api/poster": steamId, "/api/cover": cover, "/api/news": news }[url.pathname];
  if (!lookup) return new Response(null, { status: 404 });
  try {
    const result = await lookup(title);
    // Senin pukul 00.00 WIB, termasuk ketika minggu melintasi pergantian tahun.
    const now = new Date(Date.now() + 7 * 3600000);
    const monday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7 - (now.getUTCDay() + 6) % 7);
    const ttl = lookup === news ? Math.ceil((monday - now.getTime()) / 1000) : 86400;
    return Response.json(result, { headers: {
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${result?.unavailable ? 60 : ttl}`,
      "Netlify-Vary": "query=title|month"
    } });
  } catch {
    return new Response(null, { status: 502 });
  }
}
