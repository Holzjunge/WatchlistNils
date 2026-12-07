// Hilfen und Checks für die Start-Kachel und die Duoton-Karten der Statistik-Seite (von tests/e2e-insights.mjs genutzt).

/** Nur Bilder vom TMDB-Bildserver (mit Größenangabe). */
export const tmdbOnly = (urls) => urls.length > 0 && urls.every((u) => /^https:\/\/image\.tmdb\.org\/t\/p\/\w+\//.test(u));

export function recapHelpers(page) {
  // Start-Kachel: Titel, Poster der Collage, Button
  const tile = () => page.evaluate(() => ({
    title: document.querySelector(".recap-start .intro-title")?.textContent.trim() ?? "",
    posters: [...document.querySelectorAll(".recap-start .intro-poster img")].map((i) => i.getAttribute("src")),
    play: document.querySelector(".recap-start .recap-play")?.textContent.trim() ?? "",
    icon: !!document.querySelector(".recap-start .recap-play svg path"),
    first: document.querySelector("#insights-body")?.firstElementChild?.classList.contains("recap-start"),
  }));
  // Duoton-Karte (per Beschriftung gefunden): Bild (TMDB, graustufig) oder Gel-Fläche ohne Bild; Text auf dem Boden unter dem Bild
  const duo = (label) => page.$$eval(".recap-card", (cards, l) => {
    const c = cards.find((x) => x.querySelector(".recap-label")?.textContent.trim() === l);
    if (!c) return null;
    const img = c.querySelector(".scene-media img, .mosaic img");
    const body = c.querySelector(".scene-body").getBoundingClientRect();
    const media = c.querySelector(".scene-media, .mosaic")?.getBoundingClientRect();
    const text = c.querySelector(".recap-label").getBoundingClientRect();
    return { cls: c.className, src: img?.getAttribute("src") ?? null, filter: img ? getComputedStyle(img).filter : "",
      wall: [...c.querySelectorAll(".mosaic img")].map((i) => i.getAttribute("src")),
      floor: body.bottom >= c.getBoundingClientRect().bottom - 1 && (!media || text.top > media.top + 40) };
  }, label);
  return { tile, duo };
}

/** Karten 2026 je Art (v10): Lieblingsfilm mit Detail-Button, geteilter Stunden-Balken, Jahrzehnt und Länder mit Filmen/Serien. */
export async function typeChecks(page, check) {
  const { duo } = recapHelpers(page);
  const texts = (sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));
  const card = (l, part) => page.$$eval(".recap-card", (cards, [lab, p]) =>
    cards.find((x) => x.querySelector(".recap-label")?.textContent.trim() === lab)?.querySelector(`.recap-${p}`)?.textContent.trim() ?? "", [l, part]);
  let d = await duo("Lieblingsfilm");
  check("2026: Lieblingsfilm-Karte im Duoton (Oppenheimer, gold, Text auf dem Boden)", d && /has-media/.test(d.cls) && /gel-gold/.test(d.cls) && d.src.endsWith("/movie1.jpg") && d.floor, JSON.stringify(d));
  check("2026: Lieblingsfilm Oppenheimer ★ 9/10 (Gleichstand mit Anatomie, 2× gesehen)", (await card("Lieblingsfilm", "name")) === "Oppenheimer"
    && (await page.textContent(".scene-movie .movie-meta")) === "★ 9/10" + "2023 · 2× gesehen", await page.textContent(".scene-movie .movie-meta"));
  check("2026: Lieblingsfilm-Poster ist der Detail-Button", (await page.getAttribute(".scene-movie .recap-poster", "aria-label")) === "Details zu Oppenheimer"
    && (await page.getAttribute(".scene-movie .recap-poster", "data-fid")) === "card-movie-movie:1");
  check("2026: Stunden geteilt: Balken und „16 Std. Filme · 37 Std. Serien“", (await texts(".scene-hours .type-legend li")).join(" · ") === "16 Std. Filme · 37 Std. Serien"
    && (await page.$$eval(".scene-hours .split-bar span", (x) => x.map((e) => e.style.getPropertyValue("--w")).join())) === "0.3019,0.6981",
  (await texts(".scene-hours .type-legend li")).join(" · "));
  check("2026: Jahrzehnt 2010er mit „3 Serien“, gestapelte Säulen, Legende Filme · Serien", (await card("Lieblingsjahrzehnt", "figure")) === "2010er"
    && (await page.textContent(".scene-decade .decade-count")) === "3 Serien" && (await texts(".scene-decade .type-legend li")).join() === "Filme,Serien"
    && (await page.$$eval(".scene-decade .decade-cols span.on i", (x) => x.map((e) => e.className).join())) === "type-tv", await page.textContent(".scene-decade .decade-count"));
  check("2026: Land-Stempel mit Filmen und Serien, der große auch mit Stunden", (await texts(".scene-country .stamp-1 span")).join("|") === "🇩🇪|Deutschland|41 Std.|3 Filme · 3 Serien",
    (await texts(".scene-country .stamp span")).join("|"));
  await page.click(".scene-movie .recap-poster");
  await page.waitForSelector("#detail[open]");
  check("2026: Lieblingsfilm-Poster öffnet die Detailansicht", (await page.textContent("#detail-title")).trim() === "Oppenheimer", await page.textContent("#detail-title"));
  await page.click("#detail-close");
  // Karten einzeln nur zur Durchsicht: STORY_REVIEW_DIR=/pfad node tests/e2e.mjs
  const review = process.env.STORY_REVIEW_DIR;
  for (const name of review ? ["hours", "genreMovie", "genreTv", "movie", "decade", "country"] : []) {
    await page.evaluate((n) => document.querySelector(`.recap-card[data-scene="${n}"]`).scrollIntoView({ block: "center", inline: "center" }), name);
    await page.waitForTimeout(250);
    await page.locator(`.recap-card[data-scene="${name}"]`).screenshot({ path: `${review}/card-${name}.png` });
  }
  await page.evaluate(() => { document.querySelector(".recap-track").scrollLeft = 0; window.scrollTo(0, 0); }); // Screenshot danach: Leiste am Anfang
}

/**
 * Randfälle der Aufteilung Filme/Serien (v10), direkt über die Renderer: Genre-Szene je Art erst ab 2 Titeln, Rückfall auf
 * das Gesamt-Genre, Stunden-Balken nur mit beiden Arten, Lieblingsfilm (8,5, einmal gesehen), Land und Jahrzehnt je Art.
 */
async function typeSceneChecks(page, check) {
  const r = await page.evaluate(async () => {
    const { SCENES, SAY } = await import("./js/views/recapScenes.js");
    const G = (name, share, posters = []) => ({ id: 1, name, value: share * 1000, share, posters });
    const genres = { all: { hours: [G("Drama", 0.5)] }, movie: { hours: [G("Action", 0.6), G("Drama", 0.4)] }, tv: { hours: [G("Krimi", 1)] } };
    const base = { minutes: 600, movies: 2, shows: 1, episodes: 4, genres, decades: [], countries: [], oldest: null, topShows: [], actors: [], rewatchChamps: [] };
    const data = (s) => ({ s: { ...base, ...s }, year: 2026 });
    const names = (s) => Object.entries(SCENES).filter(([, f]) => f(data(s), { size: "story" })).map(([k]) => k).join();
    const one = (scene, s, size = "card") => SCENES[scene](data(s), { size });
    const txt = (n, q) => [...n.querySelectorAll(q)].map((e) => e.textContent).join("|");
    const out = {};
    out.both = names({ genreKnown: { movie: 2, tv: 2 } });
    out.movieOnly = names({ genreKnown: { movie: 3, tv: 1 } });
    out.fallback = names({ genreKnown: { movie: 1, tv: 1 } });
    let n = one("genreTv", { genreKnown: { movie: 2, tv: 2 } }, "story");
    out.tv = { cls: n.className, scene: n.dataset.scene, label: txt(n, ".recap-label"), sub: txt(n, ".recap-sub"), say: SAY.genreTv(data({})) };
    n = one("genreMovie", { genreKnown: { movie: 2, tv: 2 } });
    out.movie = { cls: n.className, label: txt(n, ".recap-label"), legend: txt(n, ".share-legend li"), say: SAY.genreMovie(data({})) };
    n = one("genre", { genreKnown: { movie: 1, tv: 1 } });
    out.all = { label: txt(n, ".recap-label"), scene: n.dataset.scene };
    out.hoursOne = !!one("hours", { minutesByType: { movie: 0, tv: 600 } }).querySelector(".split-bar");
    out.hoursOld = !!one("hours", {}).querySelector(".hours-split");
    out.sayHours = SAY.hours(data({ minutesByType: { movie: 240, tv: 360 } }));
    const fav = { key: "movie:7", id: 7, mediaType: "movie", title: "Heat", poster: null, year: null, rating: 8.5, count: 1, minutes: 170 };
    n = one("movie", { favoriteMovie: fav });
    out.fav = { cls: n.className, meta: txt(n, ".movie-meta span"), button: !!n.querySelector(".recap-poster"), say: SAY.movie(data({ favoriteMovie: fav })) };
    out.noFav = one("movie", { favoriteMovie: null }) === null;
    const C = (iso, name, movies, shows) => ({ iso, name, flag: "", minutes: 120, titles: movies + shows, movies, shows });
    n = one("country", { countries: [C("DE", "Deutschland", 4, 2), C("FR", "Frankreich", 0, 3), C("US", "USA", 1, 0)] });
    out.stamps = txt(n, ".stamp-meta");
    out.sayCountry = SAY.country(data({ countries: [C("DE", "Deutschland", 4, 2)] }));
    const D = (decade, m, t, movies, shows) => ({ decade, label: `${decade}er`, minutes: m + t, titles: movies + shows, movieMinutes: m, tvMinutes: t, movies, shows, posters: [] });
    n = one("decade", { decades: [D(1990, 100, 0, 1, 0), D(2010, 300, 200, 4, 2)] });
    out.decade = { count: txt(n, ".decade-count"), segs: [...n.querySelectorAll(".decade-cols span")].map((x) => [...x.children].map((i) => `${i.className}:${i.style.getPropertyValue("--f")}`).join("+") || "-").join(" "),
      legend: txt(n, ".type-legend li"), say: SAY.decade(data({ decades: [D(1990, 100, 0, 1, 0), D(2010, 300, 200, 4, 2)] })) };
    return out;
  });
  const j = JSON.stringify;
  check("Genre je Art: beide ab 2 Titeln mit Genre, ohne Gesamt-Szene", r.both === "hours,genreMovie,genreTv", r.both);
  check("Genre je Art: Serien unter 2 Titeln → nur die Film-Szene", r.movieOnly === "hours,genreMovie", r.movieOnly);
  check("Genre: beide Arten unter 2 Titeln → Rückfall auf die Gesamt-Szene „Lieblingsgenre“", r.fallback === "hours,genre"
    && r.all.label === "Lieblingsgenre" && r.all.scene === "genre", `${r.fallback} ${j(r.all)}`);
  check("Genre Serien: violet, „Lieblingsgenre bei Serien“, Satz mit Serien-Stunden", /gel-violet/.test(r.tv.cls) && /scene-genre\b/.test(r.tv.cls) && r.tv.scene === "genreTv"
    && r.tv.label === "Lieblingsgenre bei Serien" && r.tv.sub === "deiner Serien-Stunden – 17 Std." && r.tv.say === "Lieblingsgenre bei Serien: Krimi, 100 % deiner Serien-Stunden", j(r.tv));
  check("Genre Filme: plum, Streifen mit Legende, Ansage mit Platz 2", /gel-plum/.test(r.movie.cls) && r.movie.label === "Lieblingsgenre bei Filmen" && r.movie.legend === "Action 60 %|Drama 40 %"
    && r.movie.say === "Lieblingsgenre bei Filmen: Action, 60 % deiner Film-Stunden; danach Drama, 40 %", j(r.movie));
  check("Stunden: nur eine Art oder ohne Aufteilung → kein Balken; Ansage mit Aufteilung", !r.hoursOne && !r.hoursOld && r.sayHours === "10 Stunden geschaut, davon 4 Std. Filme und 6 Std. Serien", j(r));
  check("Lieblingsfilm: ★ 8,5/10, ohne Jahr und einmal gesehen nur die Bewertung; ohne Bewertung keine Szene", /gel-gold/.test(r.fav.cls) && r.fav.meta === "★ 8,5/10" && !r.fav.button
    && r.fav.say === "Lieblingsfilm: Heat, deine Bewertung 8,5 von 10" && r.noFav, j(r.fav));
  check("Land: jeder Stempel mit Filmen und Serien, leere Teile fallen weg", r.stamps === "4 Filme · 2 Serien|3 Serien|1 Film"
    && r.sayCountry === "Top-Land: Deutschland, 2 Std., 4 Filme und 2 Serien", `${r.stamps} / ${r.sayCountry}`);
  check("Jahrzehnt: „4 Filme · 2 Serien“, Säulen gestapelt (Filme, Serien), Legende", r.decade.count === "4 Filme · 2 Serien" && r.decade.segs === "type-movie:100.0 - type-movie:300.0+type-tv:200.0"
    && r.decade.legend === "Filme|Serien" && r.decade.say === "Lieblingsjahrzehnt: 2010er, 8 Std., 4 Filme und 2 Serien", j(r.decade));
}

/** „Rückblick ansehen“: sichtbarer Tastatur-Fokus direkt nach den Jahr-Chips, Ereignis recap:play, Story übernimmt (Task C2). */
export async function playChecks(page, check, year) {
  await sceneChecks(page, check);
  await typeSceneChecks(page, check);
  // Karte mit Detail-Button, aber ohne TMDB-Poster: Button bleibt (leere Ebene), Beschriftung und data-fid wie mit Poster
  const bare = await page.evaluate(async () => {
    const { show } = await import("./js/views/recapScenes.js");
    const c = show({ s: { topShows: [{ key: "tv:200", title: "Ohne Poster", minutes: 90, poster: null }] } }, { size: "card", onOpen: () => {} });
    const b = c.querySelector(".recap-poster");
    return { cls: c.className, label: b?.getAttribute("aria-label"), fid: b?.dataset.fid, img: !!c.querySelector("img") };
  });
  check("Karte ohne Poster behält den Detail-Button", /no-media/.test(bare.cls) && bare.label === "Details zu Ohne Poster" && bare.fid === "card-show-tv:200" && !bare.img, JSON.stringify(bare));
  check("Statistik: Hinweis „Titel ohne Datum“ steht unter der Kartenreihe", await page.evaluate(() =>
    document.querySelector("#insights-body > .recap")?.nextElementSibling?.id === "insights-note"));
  await page.focus("#insights-years .chip:last-child");
  await page.keyboard.press("Tab");
  const focus = await page.evaluate(() => ({ fid: document.activeElement?.dataset.fid, outline: getComputedStyle(document.activeElement).outlineStyle }));
  check("Start-Kachel: Tab von den Jahr-Chips erreicht „Rückblick ansehen“, Fokus sichtbar", focus.fid === "recap-play" && focus.outline !== "none", JSON.stringify(focus));
  await page.evaluate(() => {
    window.__plays = [];
    document.addEventListener("recap:play", (e) => window.__plays.push({ year: e.detail.data.year, trigger: e.detail.trigger?.dataset.fid,
      hours: e.detail.data.s.minutes > 0, taken: e.defaultPrevented }), { once: true });
  });
  await page.keyboard.press("Enter");
  await page.waitForSelector("dialog.story[open]");
  const r = await page.evaluate(() => window.__plays);
  check("Start-Kachel: „Rückblick ansehen“ löst recap:play aus (Jahr, Auslöser, Daten), die Story übernimmt", r.length === 1 && r[0].year === year
    && r[0].trigger === "recap-play" && r[0].hours && r[0].taken, JSON.stringify(r));
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog.story", { state: "detached" });
  check("Start-Kachel: nach Esc Fokus wieder auf „Rückblick ansehen“", await page.evaluate(() => document.activeElement?.dataset.fid === "recap-play"));
}

/**
 * Randfälle der Szenen Genre, Jahrzehnt und Land (recapScenesMore.js), direkt über die Renderer mit eigenen Daten:
 * Mosaik ohne Poster und mit ausfallenden Postern, Zeitstrahl mit Lücken, 1/2/3+ Länder, historischer Code ohne Flagge.
 */
export async function sceneChecks(page, check) {
  page.expectPosterCorsErrors = true; // 404 der „kaputt“-Poster landet als Konsolenfehler
  const r = await page.evaluate(async () => {
    const { SCENES, SAY } = await import("./js/views/recapScenes.js");
    const PO = (n) => `https://image.tmdb.org/t/p/original/rand${n}.jpg`;
    const G = (name, share, posters) => ({ id: 1, name, value: share * 1000, share, posters });
    const D = (decade, minutes, posters = []) => ({ decade, label: `${decade}er`, minutes, titles: minutes ? 1 : 0, posters });
    const C = (iso, name, flag, minutes) => ({ iso, name, flag, minutes, titles: 2 });
    const base = { genres: { all: { hours: [] } }, decades: [], countries: [], oldest: null };
    const render = (scene, s, size = "card") => SCENES[scene]({ s: { ...base, ...s }, year: 2026 }, { size });
    const say = (scene, s) => SAY[scene]({ s: { ...base, ...s }, year: 2026 });
    const txt = (n, q) => [...n.querySelectorAll(q)].map((e) => e.textContent);
    const out = {};
    // Genre
    let n = render("genre", { genres: { all: { hours: [G("Doku", 1, [])] } } });
    out.genreBare = { cls: n.className, wall: !!n.querySelector(".mosaic"), bar: !!n.querySelector(".share-bar"), sub: txt(n, ".recap-sub").join() };
    n = render("genre", { genres: { all: { hours: [G("Doku", 1, [PO(1), "http://fremd.example/x.jpg", PO(2)])] } } });
    out.genreOne = { cls: n.className, srcs: [...n.querySelectorAll(".mosaic img")].map((i) => i.getAttribute("src")), bar: !!n.querySelector(".share-bar") };
    const hours = [G("Drama", 0.4, [PO(1), PO(2)]), G("Krimi", 0.25), G("Western", 0.15), G("Mystery", 0.1), G("Familie", 0.06), G("Musik", 0.04)];
    n = render("genre", { genres: { all: { hours } } }, "story");
    out.genreFull = { bar: [...n.querySelectorAll(".share-bar span")].map((x) => `${x.className}:${x.style.getPropertyValue("--w")}`).join(),
      legend: txt(n, ".share-legend li").join(" | "), head: txt(n, ".genre-head p").join(" "), srcs: [...n.querySelectorAll(".mosaic img")].map((i) => i.getAttribute("src")) };
    out.sayGenre = [say("genre", { genres: { all: { hours } } }), say("genre", { genres: { all: { hours: [G("Doku", 1, [])] } } })];
    // Ausfall: eines von drei Postern lädt nicht → neu verteilt; alle kaputt → Gel-Fläche
    const stage = document.body.appendChild(Object.assign(document.createElement("ul"), { className: "recap-track" }));
    stage.style.cssText = "position:fixed;left:0;top:0;width:300px;opacity:0;pointer-events:none;z-index:-1";
    const wait = (img) => new Promise((ok) => { img.addEventListener("error", ok); img.addEventListener("load", ok); setTimeout(ok, 3000); });
    const BAD = "https://image.tmdb.org/t/p/w342/kaputt.jpg";
    n = stage.appendChild(render("genre", { genres: { all: { hours: [G("Doku", 1, [PO(1), BAD, PO(2)])] } } }));
    await Promise.all([...n.querySelectorAll("img")].map(wait));
    const wall = n.querySelector(".mosaic");
    out.genreFail = { cls: n.className, n: wall?.dataset.n, i: [...(wall?.children || [])].map((d) => d.style.getPropertyValue("--i")).join() };
    n = stage.appendChild(render("decade", { decades: [D(2010, 90, [BAD])] }));
    await Promise.all([...n.querySelectorAll("img")].map(wait));
    stage.remove();
    out.decadeFail = { cls: n.className, film: !!n.querySelector(".mosaic") };
    // Jahrzehnt: Lücken (1980er, 1990er fehlen), ältester Titel aus einem anderen Jahrzehnt
    const dec = { decades: [D(1970, 100), D(2000, 50), D(2010, 300, [PO(1), PO(2), PO(3), PO(4)])], oldest: { title: "Alien", year: 1979, poster: null } };
    n = render("decade", dec);
    out.decadeGap = { cols: [...n.querySelectorAll(".decade-cols span")].map((x) => `${x.className || "-"}:${x.style.getPropertyValue("--h")}`).join(),
      axis: txt(n, ".decade-axis span").join(" "), sub: txt(n, ".recap-sub").join(), film: n.querySelectorAll(".mosaic img").length };
    out.sayDecade = say("decade", dec);
    n = render("decade", { decades: [D(2010, 300)], oldest: { title: "Dark", year: 2017, poster: null } });
    out.decadeOne = { line: !!n.querySelector(".decade-line"), sub: txt(n, ".recap-sub").join(), cls: n.className };
    n = render("decade", { decades: Array.from({ length: 10 }, (_, i) => D(1920 + i * 10, i === 7 ? 500 : 10)) });
    out.decadeMany = txt(n, ".decade-axis span").join(" ");
    // Land: 1, 2, 5 Länder; historischer Code ohne Flagge
    const lands = [C("DE", "Deutschland", "🇩🇪", 600), C("SU", "Sowjetunion", "", 300), C("US", "Vereinigte Staaten", "🇺🇸", 200), C("FR", "Frankreich", "🇫🇷", 100), C("AT", "Österreich", "🇦🇹", 50)];
    out.lands = [1, 2, 4, 5].map((k) => {
      const c = render("country", { countries: lands.slice(0, k) });
      return { n: c.querySelector(".stamps").dataset.n, stamps: c.querySelectorAll(".stamp").length, sub: txt(c, ".recap-sub").join(),
        name: txt(c, ".recap-name").join(), first: txt(c, ".stamp-1 span").join("|") };
    });
    n = render("country", { countries: lands.slice(0, 3) });
    out.historic = { code: n.querySelector(".stamp-2 .stamp-code")?.textContent, flag: !!n.querySelector(".stamp-2 .stamp-flag"), name: n.querySelector(".stamp-2 .stamp-name")?.textContent,
      meta: n.querySelectorAll(".stamp-hours").length, list: n.querySelector(".stamps").tagName + ":" + n.querySelector(".stamps").getAttribute("aria-label") };
    out.sayCountry = [say("country", { countries: lands }), say("country", { countries: lands.slice(0, 1) })];
    return out;
  });
  await page.waitForTimeout(200); // Konsolenmeldung des 404 kommt verzögert
  page.expectPosterCorsErrors = false;
  const j = JSON.stringify;
  check("Genre ohne Poster: Gel-Fläche, ein Genre → kein Streifen, Satz mit Stunden", /no-media/.test(r.genreBare.cls) && !r.genreBare.wall && !r.genreBare.bar
    && r.genreBare.sub.startsWith("deiner Stunden – "), j(r.genreBare));
  check("Genre: nur TMDB-Poster (fremde URL fällt weg), Karten in w342", /has-media/.test(r.genreOne.cls) && r.genreOne.srcs.length === 2
    && r.genreOne.srcs.every((u) => /^https:\/\/image\.tmdb\.org\/t\/p\/w342\//.test(u)) && !r.genreOne.bar, j(r.genreOne));
  check("Genre Story: w500-Poster, Streifen Top 4 + Rest, Legende Top 3", r.genreFull.srcs.every((u) => u.includes("/w500/"))
    && r.genreFull.bar === "share-0:0.4000,share-1:0.2500,share-2:0.1500,share-3:0.1000,share-4:0.1000"
    && r.genreFull.legend === "Drama 40 % | Krimi 25 % | Western 15 %" && r.genreFull.head === "Drama 40 %", j(r.genreFull));
  check("Genre: Ansage mit Platz 2", r.sayGenre[0] === "Lieblingsgenre Drama, 40 % deiner Stunden; danach Krimi, 25 %"
    && r.sayGenre[1] === "Lieblingsgenre Doku, 100 % deiner Stunden", j(r.sayGenre));
  check("Genre: ausgefallenes Poster → Raster neu verteilt (2 Poster, --i 0,1)", /has-media/.test(r.genreFail.cls) && r.genreFail.n === "2" && r.genreFail.i === "0,1", j(r.genreFail));
  check("Jahrzehnt: einziges Poster fällt aus → Filmstreifen weg, Gel-Fläche", /no-media/.test(r.decadeFail.cls) && !r.decadeFail.film, j(r.decadeFail));
  check("Jahrzehnt: Zeitstrahl lückenlos 70–10 (80er/90er = 0), Top creme, höchstens 3 Poster", r.decadeGap.cols === "-:0.333,-:0.000,-:0.000,-:0.167,on:1.000"
    && r.decadeGap.axis === "70 80 90 00 10" && r.decadeGap.film === 3, j(r.decadeGap));
  check("Jahrzehnt: „Dein ältester Titel: Alien (1979)“, auch in der Ansage", r.decadeGap.sub === "Dein ältester Titel: Alien (1979)"
    && r.sayDecade === "Lieblingsjahrzehnt: 2010er, 5 Std.; dein ältester Titel: Alien (1979)", `${r.decadeGap.sub} / ${r.sayDecade}`);
  check("Jahrzehnt: nur ein Jahrzehnt → kein Zeitstrahl, Titel und Stunden statt ältestem Titel", !r.decadeOne.line && r.decadeOne.sub === "1 Titel · 5 Std."
    && /no-media/.test(r.decadeOne.cls), j(r.decadeOne));
  check("Jahrzehnt: über 8 Jahrzehnte nur jedes zweite beschriftet (Top immer)", r.decadeMany === "20  40  60  80 90 00 ", j(r.decadeMany));
  check("Land: 1/2/4/5 Länder → 1/2/3/3 Stempel, „+ 1 weiteres Land“ / „+ 2 weitere Länder“", j(r.lands.map((x) => [x.n, x.stamps, x.sub]))
    === j([["1", 1, ""], ["2", 2, ""], ["3", 3, "+ 1 weiteres Land"], ["3", 3, "+ 2 weitere Länder"]]) && r.lands.every((x) => x.name === "Deutschland"), j(r.lands));
  check("Land: großer Stempel mit Flagge, Name, Stunden und Titeln (ohne Aufteilung je Art)", r.lands[0].first === "🇩🇪|Deutschland|10 Std.|2 Titel", r.lands[0].first);
  check("Land: historischer Code ohne Flagge → Code im Stempel, Liste „Länder“, nur ein Stempel mit Stunden", r.historic.code === "SU" && !r.historic.flag
    && r.historic.name === "Sowjetunion" && r.historic.meta === 1 && r.historic.list === "UL:Länder", j(r.historic));
  check("Land: Ansage mit weiteren Ländern", r.sayCountry[0] === "Top-Land: Deutschland, 10 Std., 2 Titel, dazu 4 weitere Länder" && r.sayCountry[1] === "Top-Land: Deutschland, 10 Std., 2 Titel", j(r.sayCountry));
}
