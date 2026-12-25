import { DomUtils as dom, parseDocument } from "htmlparser2";
import { actionLink, configured, send, site, subscriptions } from "../lib/mail.mjs";

// Senin 08.00 WIB. Periksa sisa antrean tiap jam hingga 21.00 WIB.
export const config = { schedule: "0 1-14 * * 1" };
const labels = { WIN: "PC", PS5: "PS5", "XBX/S": "Xbox Series X|S", NS: "Switch", NS2: "Switch 2" };
const platforms = { pc: ["WIN"], ps5: ["PS5"], xbox: ["XBX/S"], switch: ["NS", "NS2"] };
const day = 86400000;

export function releases(html, year, start) {
  const games = [];
  const doc = parseDocument(html);
  dom.getElementsByTagName("sup", doc).forEach(dom.removeElement);
  for (const table of dom.getElementsByTagName("table", doc)) {
    if (!table.attribs.class?.split(" ").includes("wikitable")) continue;
    const spans = [];
    const rows = dom.getElementsByTagName("tr", table);
    for (const [index, row] of rows.entries()) {
      let column = 0;
      for (const cell of row.children.filter(node => ["th", "td"].includes(node.name))) {
        while (spans[column]?.end > index) column++;
        const text = dom.textContent(cell).trim().replace(/\s+/g, " ");
        for (let i = 0; i < Math.min(12, Number(cell.attribs.colspan) || 1); i++) {
          spans[column++] = { text, end: index + (Number(cell.attribs.rowspan) || 1) };
        }
      }
      const [date, title, codes, , genre] = spans.map(cell => cell.end > index ? cell.text : "");
      if (!title || !codes || !/^[A-Za-z]+ \d{1,2}$/.test(date)) continue;
      const stamp = Date.parse(`${date}, ${year} 00:00:00 GMT`);
      if (!(stamp >= start && stamp < start + 7 * day)) continue;
      const tags = codes.split(/,\s*/).filter(code => Object.hasOwn(labels, code));
      if (tags.length) games.push({ title, tags, genre, date: new Date(stamp).toISOString().slice(0, 10) });
    }
  }
  return games;
}

async function calendar(start) {
  const years = new Set([new Date(start).getUTCFullYear(), new Date(start + 6 * day).getUTCFullYear()]);
  const lists = await Promise.all([...years].map(async year => {
    const res = await fetch(`https://en.wikipedia.org/w/api.php?action=parse&page=List_of_video_games_released_in_${year}&prop=text&format=json&origin=*&redirects=1`, {
      headers: { "User-Agent": `PixelPlay/1.0 (${site})` }, signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
    return releases((await res.json()).parse.text["*"], year, start);
  }));
  return lists.flat().sort((a, b) => a.date.localeCompare(b.date));
}

export function digest(games, preferences) {
  const codes = preferences.flatMap(p => platforms[p] || []);
  const picks = games.filter(game => !codes.length || game.tags.some(code => codes.includes(code))).slice(0, 6);
  return picks.map(game => {
    const date = new Date(game.date).toLocaleDateString("id-ID", { day: "numeric", month: "long", timeZone: "UTC" });
    const params = new URLSearchParams({ game: game.title, date: game.date });
    return `${date} · ${game.title}\n${game.tags.map(tag => labels[tag]).join(", ")}${game.genre ? ` · ${game.genre}` : ""}\nBaca berita: ${site}/html/berita?${params}`;
  }).join("\n\n");
}

export default async function weekly() {
  // Netlify hanya menjalankan jadwal otomatis pada deploy produksi.
  if (!configured() || (process.env.CONTEXT && process.env.CONTEXT !== "production")) return;
  const startTime = Date.now();
  const today = new Date(startTime + 7 * 3600000);
  if (today.getUTCDay() !== 1) return;
  const week = today.toISOString().slice(0, 10);
  const store = subscriptions();
  const { blobs } = await store.list();
  let games;
  let sent = 0;
  for (const { key } of blobs) {
    if (Date.now() - startTime > 19000 || sent >= 250) break;
    const record = await store.getWithMetadata(key, { type: "json" });
    const user = record?.data;
    if (user?.state === "pending" && startTime - user.requested >= day) {
      await store.setJSON(key, { state: "off" }, { onlyIfMatch: record.etag });
    }
    if (user?.state !== "active") continue;
    if (user.week === week) { sent++; continue; }
    games ??= await calendar(Date.parse(week));
    const body = digest(games, user.platforms);
    if (!body) continue;
    const stop = actionLink("stop", key, user.token);
    const claim = await store.setJSON(key, { ...user, week }, { onlyIfMatch: record.etag });
    if (!claim.modified) continue;
    try {
      await send(user.email, `PixelPlay · Rilis game pekan ${week}`,
        `Berikut pilihan game yang dijadwalkan rilis minggu ini. Buka tautan tiap game untuk membaca kabar terbaru.\n\n${body}\n\nJadwal bisa berubah. Sumber: Wikipedia (CC BY-SA 4.0).\nSemua berita: ${site}/html/berita\n\nBerhenti berlangganan: ${stop}`, stop);
    } catch (error) {
      // Hanya buka kembali antrean jika Brevo secara eksplisit menolak kiriman.
      if (error.message.startsWith("Brevo HTTP")) {
        await store.setJSON(key, user, { onlyIfMatch: claim.etag });
      }
      console.error("Pengiriman ringkasan gagal:", error.message);
      if (error.message !== "Brevo HTTP 400") throw error;
    }
    sent++;
  }
}
