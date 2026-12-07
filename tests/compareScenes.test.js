// Freunde-Vergleich (compareScenes.js): fremde Daten bleiben Text, Poster nur von TMDB (fremde URLs laden nie).
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./helpers/fakeDom.js";

installFakeDom();
const { headTile, cardsRow, commonText } = await import("../js/views/compareScenes.js");
const { tasteMatch } = await import("../js/compare.js");

const walk = (n, out = []) => { out.push(n); for (const c of n.children || []) walk(c, out); return out; };
const imgs = (root) => walk(root).filter((n) => n.tagName === "IMG").map((n) => n.src);
const tags = (root) => walk(root).map((n) => n.tagName);
const OK = "https://image.tmdb.org/t/p/w342/ok.jpg";
const EVIL = "https://evil.example/p.jpg";
const NAME = "<img src=x onerror=alert(1)>Lena";

test("headTile: Collage aus den bestbewerteten Titeln des Freundes, fremde Poster-URL lädt nie, Name bleibt Text", () => {
  const entries = [
    { key: "movie:1", rating: 10, item: { poster: EVIL } },
    { key: "movie:2", rating: 9, item: { poster: OK } },
    { key: "movie:3", rating: 8, item: { poster: "javascript:alert(1)" } },
  ];
  const tile = headTile({ friend: NAME, m: tasteMatch([], entries), entries });
  assert.deepEqual(imgs(tile), [OK]);
  const name = walk(tile).find((n) => n.className === "compare-name");
  assert.equal(name.textContent, NAME);
});

test("headTile: ohne Daten nur der Titel, keine Collage", () => {
  const tile = headTile({ friend: "Freund", m: null });
  assert.deepEqual(imgs(tile), []);
  assert.ok(tile.className.includes("compare-start-plain"));
});

test("cardsRow: Favorit, Streitfall, Gemeinsam; fremde Poster fallen weg, fremder Name als Text", () => {
  const mine = [
    { key: "a", title: "<b>A</b>", userRating: 9, poster: EVIL, mediaType: "movie", id: 1 },
    { key: "b", title: "B", userRating: 2, poster: OK, mediaType: "movie", id: 2 },
  ];
  const m = tasteMatch(mine, [{ key: "a", rating: 9 }, { key: "b", rating: 9 }]);
  const row = cardsRow(m, NAME, () => {});
  const ids = row.children[1].children.map((c) => c.id);
  assert.deepEqual(ids, ["compare-fav", "compare-fight", "compare-shared"]);
  assert.ok(imgs(row).every((u) => u === OK), JSON.stringify(imgs(row)));
  assert.equal(imgs(row).length, 2); // Streitfall-Poster + 1 Kachel der Wand
  const texts = walk(row).map((n) => n.textContent).join("|");
  assert.ok(texts.includes("<b>A</b>") && texts.includes(`${NAME} ★ 9`));
  assert.ok(!tags(row).includes("B"));
});

test("cardsRow: ohne gemeinsame Titel null, ohne Streitfall nur Favorit und Gemeinsam", () => {
  assert.equal(cardsRow(tasteMatch([], []), "Lena", () => {}), null);
  const m = tasteMatch([{ key: "a", title: "A", userRating: 8 }], [{ key: "a", rating: 9 }]);
  assert.deepEqual(cardsRow(m, "Lena", () => {}).children[1].children.map((c) => c.id), ["compare-fav", "compare-shared"]);
});

test("commonText: nennt die Prozent-Basis, wenn nicht alle gemeinsam gesehenen bewertet sind", () => {
  const mk = (key, r) => ({ key, userRating: r, title: key });
  const all = tasteMatch([mk("a", 5), mk("b", 6), mk("c", 7)], [{ key: "a", rating: 5 }, { key: "b", rating: 6 }, { key: "c", rating: 7 }]);
  assert.equal(commonText(all), "3 gemeinsam gesehen");
  const part = tasteMatch([mk("a", 5), mk("b", 6), mk("c", 7), mk("d", null), mk("e", 8)],
    [{ key: "a", rating: 5 }, { key: "b", rating: 6 }, { key: "c", rating: 7 }, { key: "d", rating: 9 }, { key: "e", rating: null }]);
  assert.equal(commonText(part), "5 gemeinsam gesehen · 3 davon von beiden bewertet");
});
