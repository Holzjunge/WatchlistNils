import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rateQueue, clampCount, countChips, chipFor, ratingAverage, formatAverage, createRateStack, swipeDirection, MAX_COUNT,
  presetRating, tmdbScore, seenDateLabel, QUEUE_RATING,
} from "../js/rateQueue.js";

const e = (key, title, userRating, extra = {}) => ({ key, title, userRating, from: null, to: null, ...extra });

test("rateQueue: nur 6er ohne Bestätigung", () => {
  const seen = [
    e("movie:1", "Sechs", 6), e("movie:2", "Acht", 8), e("movie:3", "Bestätigt", 6, { confirmed: true }),
    e("movie:4", "Halb", 6.5), e("tv:5", "Serie", 6), e("movie:6", "Ohne", null),
  ];
  assert.deepEqual(new Set(rateQueue(seen).map((x) => x.key)), new Set(["movie:1", "tv:5"]));
});

test("rateQueue: zuletzt gesehen zuerst (bis vor von), ohne Datum hinten, dann Titel", () => {
  const seen = [
    e("a", "Zulu", 6), e("b", "Alpha", 6),
    e("c", "Alt", 6, { from: "2020-01-01" }),
    e("d", "Serie", 6, { from: "2019-01-01", to: "2024-03-01" }),
    e("e", "Neu", 6, { from: "2023-05-05" }),
    e("f", "Ärger", 6, { from: "2023-05-05" }),
  ];
  assert.deepEqual(rateQueue(seen).map((x) => x.key), ["d", "f", "e", "c", "b", "a"]);
  assert.equal(seen[0].key, "a", "Eingabe bleibt unverändert");
});

test("rateQueue: leer und fehlend", () => {
  assert.deepEqual(rateQueue([]), []);
  assert.deepEqual(rateQueue(undefined), []);
});

test("clampCount: 1–99, gerundet, Unsinn → 1", () => {
  assert.equal(clampCount(0), 1);
  assert.equal(clampCount(-3), 1);
  assert.equal(clampCount(4.4), 4);
  assert.equal(clampCount(100), MAX_COUNT);
  assert.equal(clampCount("7"), 7);
  assert.equal(clampCount("x"), 1);
  assert.equal(clampCount(NaN), 1);
  assert.equal(clampCount(Infinity), 1);
});

test("countChips und chipFor", () => {
  assert.deepEqual(countChips().map((c) => c.label), ["1×", "2×", "3×", "4×", "5×+"]);
  assert.deepEqual(countChips().map((c) => c.value), [1, 2, 3, 4, 5]);
  assert.deepEqual(countChips().map((c) => c.more), [false, false, false, false, true]);
  assert.equal(chipFor(1), 1);
  assert.equal(chipFor(4), 4);
  assert.equal(chipFor(5), 5);
  assert.equal(chipFor(42), 5);
  assert.equal(chipFor(0), 1);
});

test("ratingAverage und formatAverage", () => {
  assert.equal(ratingAverage([]), null);
  assert.equal(ratingAverage([e("a", "", null)]), null);
  assert.equal(ratingAverage([e("a", "", 6), e("b", "", 9), e("c", "", null)]), 7.5);
  assert.equal(formatAverage(7.5), "7,5");
  assert.equal(formatAverage(7), "7,0");
  assert.equal(formatAverage(7.06), "7,1");
});

test("Stapel: Speichern, Entfernen, Rückgängig, Überspringen, Ende", () => {
  const s = createRateStack([e("a", "A", 6), e("b", "B", 6), e("c", "C", 6)]);
  assert.equal(s.current().key, "a");
  assert.equal(s.next().key, "b");
  assert.equal(s.finished(), false);
  s.saved("a");
  assert.equal(s.current().key, "b");
  s.removed("b");
  assert.equal(s.current().key, "c");
  assert.deepEqual(s.stats(), { saved: 1, removed: 1, rewatch: 0, skipped: 0 });
  s.restored(e("b", "B", 6)); // Rückgängig: wieder oben
  assert.equal(s.current().key, "b");
  assert.deepEqual(s.stats(), { saved: 1, removed: 0, rewatch: 0, skipped: 0 });
  s.restored(e("b", "B", 6)); // doppelt: nichts
  assert.equal(s.size(), 2);
  s.skip("b");
  assert.equal(s.current().key, "c");
  assert.equal(s.finished(), false);
  s.skip("c");
  assert.equal(s.finished(), true, "nur noch übersprungene");
  assert.deepEqual(s.stats(), { saved: 1, removed: 0, rewatch: 0, skipped: 2 });
});

test("Stapel: Speichern scheitert → ans Ende, zählt nicht als gespeichert", () => {
  const s = createRateStack([e("a", "A", 6), e("b", "B", 6)]);
  s.saved("a");
  s.saveFailed(e("a", "A", 6));
  assert.deepEqual([s.current().key, s.next().key], ["b", "a"]);
  assert.deepEqual(s.stats(), { saved: 0, removed: 0, rewatch: 0, skipped: 0 });
  s.saved("b");
  s.saved("a");
  assert.equal(s.finished(), true);
  assert.equal(s.current(), null);
  assert.deepEqual(s.stats(), { saved: 2, removed: 0, rewatch: 0, skipped: 0 });
});

test("Stapel: Überspringen und dann Rückgängig eines übersprungenen", () => {
  const s = createRateStack([e("a", "A", 6), e("b", "B", 6)]);
  s.skip("a");
  s.removed("b");
  assert.equal(s.finished(), true);
  s.restored(e("b", "B", 6));
  assert.equal(s.finished(), false);
  assert.equal(s.current().key, "b");
  s.skip("zzz"); // unbekannt: nichts
  assert.equal(s.size(), 2);
});

test("swipeDirection: stärkere Achse, ab 90 px", () => {
  assert.equal(swipeDirection(120, 30), "right");
  assert.equal(swipeDirection(-95, 10), "left");
  assert.equal(swipeDirection(20, -140), "up");
  assert.equal(swipeDirection(-40, 100), "down");
  assert.equal(swipeDirection(89, 0), null);
  assert.equal(swipeDirection(60, 60), null);
  assert.equal(swipeDirection(100, 100), "right", "Gleichstand: waagerecht");
  assert.equal(swipeDirection(0, 0), null);
});

test("Stapel: sync ersetzt Einträge und lässt nicht mehr offene still fallen", () => {
  const s = createRateStack([e("a", "A", 6), e("b", "B", 6), e("c", "C", 6)]);
  s.skip("a");
  s.sync((x) => (x.key === "b" ? null : { ...x, count: 3 }));
  assert.deepEqual([s.current().key, s.next().key], ["c", "a"]);
  assert.equal(s.current().count, 3);
  assert.deepEqual(s.stats(), { saved: 0, removed: 0, rewatch: 0, skipped: 1 });
});

test("presetRating: gerundete TMDB-Wertung (Details vor Liste), ohne Wertung die 6", () => {
  assert.equal(presetRating({ rating: 8.2 }), 8);
  assert.equal(presetRating({ rating: 6.5 }), 7);
  assert.equal(presetRating({ rating: 6.2 }), 6);
  assert.equal(presetRating({ rating: 0.3 }), 1, "nie unter 1");
  assert.equal(presetRating({ rating: 9.8 }), 10);
  assert.equal(presetRating({ rating: 7.1 }, { vote_average: 4.6 }), 5, "Details zuerst");
  assert.equal(presetRating({ rating: 7.1 }, { vote_average: 0 }), 7, "Details ohne Wertung: Liste");
  assert.equal(presetRating({ rating: null }), QUEUE_RATING);
  assert.equal(presetRating({ rating: 0 }, { vote_average: 0 }), QUEUE_RATING);
  assert.equal(presetRating(null, null), QUEUE_RATING);
  assert.equal(tmdbScore({ rating: 8.2 }), 8.2);
  assert.equal(tmdbScore({ rating: 0 }), null);
});

test("seenDateLabel: Monat und Jahr aus bis-, sonst von-Datum", () => {
  assert.equal(seenDateLabel({ from: "2024-03-10", to: null }), "Gesehen im März 2024");
  assert.equal(seenDateLabel({ from: "2019-01-01", to: "2019-12-24" }), "Gesehen im Dezember 2019");
  assert.equal(seenDateLabel({ from: "2021" }), "Gesehen 2021");
  assert.equal(seenDateLabel({ from: "2021-13-01" }), "Gesehen 2021", "unsinniger Monat: nur das Jahr");
  assert.equal(seenDateLabel({ from: null, to: null }), null);
  assert.equal(seenDateLabel({}), null);
  assert.equal(seenDateLabel(null), null);
});

test("Stapel: Nochmal schauen zählt extra; back nimmt jede Aktion zurück (auch mehrfach)", () => {
  const s = createRateStack([e("a", "A", 6), e("b", "B", 6), e("c", "C", 6), e("d", "D", 6)]);
  s.saved("a");
  s.rewatched("b");
  s.skip("c");
  s.removed("d");
  assert.equal(s.finished(), true);
  assert.deepEqual(s.stats(), { saved: 1, removed: 1, rewatch: 1, skipped: 1 });
  s.back(e("d", "D", 6), "removed");
  assert.deepEqual([s.current().key, s.size()], ["d", 2]);
  s.back(e("c", "C", 6), "skipped"); // vom Ende wieder nach oben, nicht mehr übersprungen
  assert.deepEqual([s.current().key, s.next().key, s.size()], ["c", "d", 2]);
  s.back(e("b", "B", 6), "rewatch");
  s.back(e("a", "A", 6), "saved");
  assert.deepEqual([s.current().key, s.next().key], ["a", "b"]);
  assert.deepEqual(s.stats(), { saved: 0, removed: 0, rewatch: 0, skipped: 0 });
  assert.equal(s.finished(), false);
  s.back(e("a", "A", 6), "saved"); // schon oben: nicht doppelt, Zähler bleibt
  assert.equal(s.size(), 4);
  assert.deepEqual(s.stats(), { saved: 0, removed: 0, rewatch: 0, skipped: 0 });
});

test("Stapel: back nach gescheitertem Speichern holt die Karte vom Ende, ohne doppelt abzuziehen", () => {
  const s = createRateStack([e("a", "A", 6), e("b", "B", 6)]);
  s.saved("b");
  s.saved("a");
  s.saveFailed(e("a", "A", 6));
  assert.deepEqual(s.stats(), { saved: 1, removed: 0, rewatch: 0, skipped: 0 });
  s.back(e("a", "A", 6), "saved");
  assert.equal(s.current().key, "a");
  assert.deepEqual(s.stats(), { saved: 1, removed: 0, rewatch: 0, skipped: 0 }, "b bleibt gespeichert");
});
