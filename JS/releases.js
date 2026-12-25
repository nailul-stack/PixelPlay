(() => {
	"use strict";
	const grid = document.getElementById("releases");
	const search = document.getElementById("game-search");
	const mobile = matchMedia("(max-width: 767px)");
	function filterGames() {
		const query = mobile.matches ? search.value.trim().toLowerCase() : "";
		let matches = 0;
		for (const item of grid.children) {
			item.hidden = !item.querySelector("h3").textContent.toLowerCase().includes(query);
			if (!item.hidden) matches++;
		}
		status.textContent = !query ? "" : matches ? `${matches} game ditemukan` : "Judul tidak ditemukan. Coba kata lain.";
	}
	if (search) {
		search.addEventListener("input", filterGames);
		mobile.addEventListener("change", () => { if (!search.disabled) filterGames(); });
	}
	const status = document.getElementById("release-status");
	const platforms = new Map(Object.entries({
		WIN: "PC", MAC: "macOS", LIN: "Linux", PS4: "PS4", PS5: "PS5",
		XBO: "Xbox One", "XBX/S": "Xbox Series X|S", NS: "Switch", NS2: "Switch 2"
	}));

	function readGames(html, month, lastDay) {
		// Isi template tetap inert. Hanya teks dari sel yang ditampilkan.
		const template = document.createElement("template");
		template.innerHTML = html;
		template.content.querySelectorAll("sup").forEach(node => node.remove());
		const games = [];
		for (const table of template.content.querySelectorAll("table.wikitable")) {
			const spans = [];
			for (const row of table.rows) {
				const cells = [];
				let page;
				let column = 0;
				for (const cell of row.cells) {
					while (spans[column]?.end > row.rowIndex) {
						cells[column] = spans[column].text;
						column++;
					}
					const text = cell.textContent.trim().replace(/\s+/g, " ");
					if (column === 1) page = cell.querySelector('a[href^="/wiki/"]')?.title;
					for (let i = 0; i < cell.colSpan; i++) {
						spans[column] = { text, page, end: row.rowIndex + cell.rowSpan };
						cells[column++] = text;
					}
				}
				const [date, title, codes, type, genre, developer, publisher] = cells;
				if (!date?.startsWith(month + " ") || !title || !codes) continue;
				const day = Number(date.slice(month.length + 1));
				if (!Number.isInteger(day) || day < 1 || day > lastDay) continue;
				const tags = codes.split(/,\s*/).map(code => platforms.get(code)).filter(Boolean);
				if (tags.length) games.push({ day, title, tags, genre, type, developer, publisher, page: spans[1]?.page });
			}
		}
		return games.sort((a, b) => b.day - a.day);
	}

	const posters = new Map();
	let activeMonth;
	let activeWeek;
	function weekStart(now = new Date()) {
		const day = new Date(now.toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" }) + "T00:00:00Z");
		day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
		return day.toISOString().slice(0, 10);
	}
	async function wikiCover(page) {
		const query = new URLSearchParams({
			action: "query", prop: "pageimages", piprop: "thumbnail", pithumbsize: "600",
			titles: page, redirects: "1", format: "json", formatversion: "2", origin: "*"
		});
		const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, {
			signal: AbortSignal.timeout(6000)
		});
		if (!response.ok) return;
		const url = (await response.json()).query.pages[0]?.thumbnail?.source;
		if (url?.startsWith("https://upload.wikimedia.org/")) return url;
	}

	async function findPoster(title) {
		const response = await fetch(`/api/poster?title=${encodeURIComponent(title)}&month=${activeMonth}`, {
			signal: AbortSignal.timeout(9000)
		});
		if (!response.ok) return;
		const id = await response.json();
		if (Number.isSafeInteger(id) && id > 0) {
			return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;
		}
	}

	async function extraCover(title) {
		const url = `/api/cover?title=${encodeURIComponent(title)}&month=${activeMonth}`;
		if (!posters.has(url)) {
			posters.set(url, fetch(url, { signal: AbortSignal.timeout(17000) })
				.then(response => response.ok ? response.json() : null).catch(() => null));
		}
		return posters.get(url);
	}

	const observer = new IntersectionObserver(entries => {
		for (const entry of entries) {
			if (!entry.isIntersecting) continue;
			const figure = entry.target;
			observer.unobserve(figure);
			const title = figure.textContent.trim().replace(/\s*\((WW|JP|NA|EU|AU|PAL)\)$/i, "");
			if (!posters.has(title)) posters.set(title, findPoster(title).catch(() => null));
			const image = new Image();
			image.alt = `Poster ${title}`;
			const base = title.replace(/(?:\s*[-–:]\s*|\s+)(Nintendo Switch 2|Deluxe|Ultimate|Definitive) Edition$/i, "");
			const sources = [() => posters.get(title), () => extraCover(title)];
			if (base !== title) sources.push(() => extraCover(base));
			if (figure.dataset.page) sources.push(() => wikiCover(figure.dataset.page));
			const next = async () => {
				while (sources.length && figure.isConnected) {
					const url = await sources.shift()().catch(() => null);
					if (url) {
						image.src = url;
						return;
					}
				}
			};
			image.onload = () => figure.replaceChildren(image);
			image.onerror = next;
			next();
		}
	}, { rootMargin: "600px" });

	function linkCard(article, archive = false) {
		const heading = article.querySelector("h3");
		const link = document.createElement("a");
		const params = new URLSearchParams({ game: heading.textContent, date: article.querySelector("time").dateTime });
		if (archive) params.set("arsip", "1");
		link.href = `berita.html?${params}`;
		link.textContent = heading.textContent;
		heading.replaceChildren(link);
	}

	function card(game, period, label) {
		const article = document.createElement("article");
		article.className = "card";
		article.innerHTML = `<figure class="card__poster"><span class="card__poster-empty" aria-hidden="true"></span></figure>
			<p class="card__date"><time><strong></strong></time></p>
			<div class="card__body"><h3></h3><ul class="tags" aria-label="Platform"></ul></div>`;
		article.querySelector(".card__poster-empty").textContent = game.title;
		const figure = article.querySelector("figure");
		if (game.page) figure.dataset.page = game.page;
		observer.observe(figure);
		const time = article.querySelector("time");
		const day = String(game.day).padStart(2, "0");
		time.dateTime = `${period}-${day}`;
		time.firstChild.textContent = day;
		time.append(" " + label.toUpperCase());
		const title = article.querySelector("h3");
		title.textContent = game.title;
		if (game.genre) {
			const genre = document.createElement("p");
			genre.textContent = game.genre;
			title.after(genre);
		}
		for (const tag of game.tags) {
			const item = document.createElement("li");
			item.textContent = tag;
			article.querySelector("ul").append(item);
		}
		linkCard(article);
		return article;
	}

	const params = new URLSearchParams(location.search);
	const detail = params.has("game") && document.getElementById("story-template");
	const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });

	async function updateNews(title) {
		const message = document.getElementById("news-status");
		const items = document.getElementById("news-items");
		try {
			const response = await fetch(`/api/news?title=${encodeURIComponent(title)}`, { signal: AbortSignal.timeout(26000) });
			if (!response.ok) throw new Error();
			const data = await response.json();
			if (data.description) document.getElementById("story-description").textContent = data.description;
			const links = document.getElementById("story-links");
			if (data.app && !links.querySelector("a")) {
				const store = document.createElement("a");
				store.href = `https://store.steampowered.com/app/${data.app}/`;
				store.textContent = "Lihat game di Steam";
				links.append(store);
			}
			if (data.unavailable) throw new Error();
			items.replaceChildren(...data.items.map(item => {
				const section = document.createElement("section");
				section.innerHTML = `<p class="muted"></p><h3><a></a></h3>`;
				section.firstChild.textContent = `${dateFormat.format(item.date * 1000)} · ${item.source}`;
				const link = section.querySelector("a");
				link.href = item.url;
				link.textContent = item.title;
				if (item.summary) {
					const text = document.createElement("p");
					text.textContent = item.summary;
					section.append(text);
				}
				return section;
			}));
			message.textContent = items.childElementCount ? "" : "Belum ada kabar yang cocok dengan judul game ini.";
		} catch {
			message.textContent = "Kabar terbaru belum bisa dimuat. Coba muat ulang halaman.";
		}
	}

	function showStory(article, game) {
		const root = document.querySelector("#main .container");
		const date = article.querySelector("time").dateTime;
		const title = params.get("game");
		const name = title.replace(/\s*\((WW|JP|NA|EU|AU|PAL)\)$/i, "");
		const platforms = new Intl.ListFormat("id").format([...article.querySelectorAll("li")].map(li => li.textContent));
		const source = document.getElementById("release-source").parentElement;
		const archiveSource = root.querySelector("details .notice");
		root.classList.add("section");
		root.replaceChildren(detail.content.cloneNode(true));
		const story = root.querySelector(".story");
		story.prepend(article.querySelector("figure"));
		story.querySelector("h1").textContent = title;
		document.title = `${title} | Berita PixelPlay`;
		const lead = document.getElementById("story-lead");
		if (game) {
			const region = { WW: " di seluruh dunia", JP: " di Jepang", NA: " di Amerika Utara", EU: " di Eropa", AU: " di Australia" }[title.match(/\((\w+)\)$/)?.[1]] || "";
			lead.textContent = `${name} dijadwalkan rilis${region} untuk ${platforms} pada ${dateFormat.format(new Date(date))}.`;
			const sentences = [];
			if (game.developer && !/^(TBA|TBD|—)$/i.test(game.developer)) {
				const publisher = game.publisher && game.publisher !== game.developer && !/^(TBA|TBD|—)$/i.test(game.publisher)
					? ` dan diterbitkan oleh ${game.publisher}` : "";
				sentences.push(`Game ini dikembangkan oleh ${game.developer}${publisher}.`);
			}
			if (game.type === "Port") sentences.push("Jadwal ini merujuk pada versi untuk platform tersebut, bukan tanggal debut game aslinya.");
			if (game.genre) sentences.push(`Genre: ${game.genre}.`);
			document.getElementById("story-info").textContent = sentences.join(" ");
		} else {
			lead.textContent = article.querySelector(".card__body p").textContent;
		}
		story.querySelector(".stack").append(game ? source : archiveSource);
		let newsWeek;
		function checkNews() {
			const week = weekStart();
			if (newsWeek === week) return;
			newsWeek = week;
			updateNews(name);
		}
		checkNews();
		setInterval(checkNews, 60000);
		document.addEventListener("visibilitychange", () => {
			if (!document.hidden) checkNews();
		});
	}

	async function load() {
		const date = params.get("date");
		const now = detail ? new Date(`${date}T00:00:00Z`) : new Date();
		if (detail) {
			document.querySelector(".page-head h1").textContent = "Berita game";
			const back = document.createElement("a");
			back.href = "berita.html";
			back.textContent = "← Kembali ke Berita";
			document.querySelector(".page-head").prepend(back);
			const archive = document.querySelector("main details");
			archive.hidden = true;
			document.getElementById("release-title").textContent = "";
			if (!/^20\d\d-\d\d-\d\d$/.test(date) || !Number.isFinite(now.getTime()) || !params.get("game")) {
				status.textContent = "Tautan berita tidak valid.";
				return;
			}
			if (params.has("arsip")) {
				const match = [...archive.querySelectorAll(".card")].find(el =>
					el.querySelector("time").dateTime === date && el.querySelector("h3").textContent === params.get("game"));
				if (match) showStory(match);
				else status.textContent = "Berita tidak ditemukan di arsip.";
				return;
			}
		}
		const options = { timeZone: "Asia/Jakarta", month: "long" };
		const month = now.toLocaleDateString("en-US", options);
		const label = now.toLocaleDateString("id-ID", { ...options, year: "numeric" });
		const period = now.toLocaleDateString("sv-SE", { ...options, month: "2-digit", year: "numeric" });
		const week = weekStart();
		if (period === activeMonth && week === activeWeek) return;
		activeMonth = period;
		activeWeek = week;
		observer.disconnect();
		posters.clear();
		grid.replaceChildren();
		if (search) search.disabled = true;
		status.textContent = "Memuat jadwal…";
		const [year, number] = period.split("-");
		const page = `List_of_video_games_released_in_${year}`;
		document.getElementById("release-title").textContent = `Rilis ${label}`;
		const source = document.getElementById("release-source");
		if (source) source.href = `https://en.wikipedia.org/wiki/${page}#${month}`;
		try {
			// Hindari mengunduh ulang tabel setahun saat pembaca membuka artikel.
			const key = `pixelplay:releases:${period}`;
			let games;
			try {
				const cached = JSON.parse(localStorage.getItem(key));
				if (cached?.week === week && Array.isArray(cached.games)) games = cached.games;
			} catch { /* Penyimpanan browser opsional. */ }
			if (!games) {
				const response = await fetch(`https://en.wikipedia.org/w/api.php?action=parse&page=${page}&prop=text&format=json&origin=*&redirects=1`, {
					signal: AbortSignal.timeout(15000)
				});
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				const data = await response.json();
				games = readGames(data.parse.text["*"], month, new Date(year, number, 0).getDate());
				try {
					localStorage.setItem(key, JSON.stringify({ week, games }));
				} catch { /* Tetap tampilkan jadwal saat penyimpanan penuh. */ }
			}
			if (period !== activeMonth) return;
			if (detail) {
				const match = games.find(game => game.title === params.get("game") && game.day === now.getUTCDate());
				if (match) showStory(card(match, period, label), match);
				else status.textContent = "Game tidak ditemukan pada tanggal ini. Periksa jadwal terbaru di Berita.";
				return;
			}
			const selected = games.slice(0, Number(grid.dataset.limit) || games.length);
			grid.replaceChildren(...selected.map(game => card(game, period, label)));
			status.textContent = games.length ? "" : `Belum ada jadwal rilis bertanggal untuk ${label}.`;
			if (search && games.length) {
				search.disabled = false;
				filterGames();
			}
		} catch {
			if (period !== activeMonth) return;
			activeMonth = null;
			status.textContent = "Jadwal belum bisa dimuat. Coba muat ulang halaman.";
		}
	}
	document.querySelectorAll("main details .card").forEach(article => linkCard(article, true));
	load();
	if (detail) return;
	setInterval(load, 60000);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) load();
	});
})();
