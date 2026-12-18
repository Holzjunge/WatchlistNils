// Impressum & Datenschutz (js/legal.js): was angezeigt wird, Säubern der Felder, E-Mail/mailto, Datenschutztext.
import test from "node:test";
import assert from "node:assert/strict";
import { legalModel, privacySections, cleanField, isEmail, GITHUB_PRIVACY, TMDB_PRIVACY } from "../js/legal.js";
import { IMPRESSUM } from "../js/config.js";

const FULL = { name: "Max Muster", street: "Beispielweg 1", city: "12345 Musterstadt", email: "max@example.org" };
const textOf = (sections) => sections.flatMap((s) => [s.title, ...s.paras.map((p) => (typeof p === "string" ? p : p.text))]).join("\n");

test("config.js: IMPRESSUM mit den vier Feldern, im Repo leer", () => {
  assert.deepEqual(Object.keys(IMPRESSUM).sort(), ["city", "email", "name", "street"]);
  assert.equal(legalModel(IMPRESSUM).showImpressum, IMPRESSUM.name.trim() !== "");
});

test("leerer Name → kein Impressum, Verantwortlicher neutral", () => {
  for (const imp of [{}, null, undefined, { name: "", street: "Weg 1", city: "12345 Ort", email: "a@b.de" }, { name: "   " }, { name: 42 }]) {
    const m = legalModel(imp);
    assert.equal(m.showImpressum, false);
    assert.deepEqual(m.lines, []);
    assert.equal(m.responsible, "der Betreiber dieser App");
  }
});

test("Name gesetzt → Zeilen Name, Straße, PLZ/Ort und mailto", () => {
  const m = legalModel(FULL);
  assert.equal(m.showImpressum, true);
  assert.deepEqual(m.lines, ["Max Muster", "Beispielweg 1", "12345 Musterstadt"]);
  assert.equal(m.email, "max@example.org");
  assert.equal(m.mailto, "mailto:max@example.org");
  assert.equal(m.responsible, "Max Muster");
});

test("leere Felder fallen weg", () => {
  assert.deepEqual(legalModel({ name: "Max Muster", street: "", city: "12345 Musterstadt" }).lines, ["Max Muster", "12345 Musterstadt"]);
  assert.deepEqual(legalModel({ name: "Max Muster", street: "  ", city: null }).lines, ["Max Muster"]);
  const m = legalModel({ name: "Max Muster" });
  assert.equal(m.email, "");
  assert.equal(m.mailto, null);
});

test("Whitespace getrimmt und zusammengefasst, Steuerzeichen entfernt", () => {
  const m = legalModel({ name: "  Max \t Muster \n", street: " Beispielweg\u202e 1 ", city: "\u000012345  Musterstadt", email: "  max@example.org  " });
  assert.deepEqual(m.lines, ["Max Muster", "Beispielweg 1", "12345 Musterstadt"]);
  assert.equal(m.mailto, "mailto:max@example.org");
  assert.equal(cleanField("x".repeat(500)).length, 200);
  assert.equal(cleanField(undefined), "");
});

test("E-Mail-Prüfung: nur plausible Adressen bekommen einen mailto-Link", () => {
  for (const ok of ["max@example.org", "max.muster+app@mail.example.co.uk", "a_b-c@x-y.de"]) assert.equal(isEmail(ok), true, ok);
  for (const bad of ["", "max", "max@", "@example.org", "max@example", "max@@example.org", "max @example.org",
    "max@example.org?subject=x", "max@example.org&cc=a@b.de", "javascript:alert(1)@x.de", "<max@example.org>", "max@-x.de", "max@x.d"]) {
    assert.equal(isEmail(bad), false, bad);
  }
  const m = legalModel({ name: "Max Muster", email: "max@example.org?bcc=spam@x.de" });
  assert.equal(m.mailto, null);
  assert.equal(m.email, "max@example.org?bcc=spam@x.de", "Text bleibt sichtbar, nur ohne Link");
});

test("HTML bleibt reiner Text (keine Interpretation nötig)", () => {
  const m = legalModel({ name: "<b>Max</b>", street: "<img src=x onerror=alert(1)>", email: "x@y.de" });
  assert.deepEqual(m.lines, ["<b>Max</b>", "<img src=x onerror=alert(1)>"]);
  assert.equal(typeof m.lines[0], "string");
});

test("Datenschutz: Abschnitte, Links, Verantwortlicher", () => {
  const plain = privacySections(legalModel({}));
  assert.deepEqual(plain.map((s) => s.id), ["verantwortlich", "hosting", "tmdb", "geraet", "tracking", "rechte"]);
  const text = textOf(plain);
  assert.match(text, /ist der Betreiber dieser App\./);
  assert.doesNotMatch(text, /Impressum/);
  assert.doesNotMatch(text, /Cloudflare/, "ohne USAGE_URL keine Nutzungsübersicht");
  assert.match(text, /GitHub Pages/);
  assert.match(text, /Art\. 15 bis 21 DSGVO/);
  assert.match(text, /Aufsichtsbehörde/);
  const links = plain.flatMap((s) => s.paras.filter((p) => typeof p === "object"));
  assert.deepEqual(links.map((l) => l.href), [GITHUB_PRIVACY, TMDB_PRIVACY]);
  assert.ok(links.every((l) => l.href.startsWith("https://")));
  assert.doesNotMatch(text, /→/, "keine Pfeile");
});

test("Datenschutz mit Impressum und USAGE_URL: Nutzungsübersicht mit Feldern und Löschen per E-Mail", () => {
  const s = privacySections(legalModel(FULL, { usageUrl: "https://usage.example.workers.dev/" }));
  assert.deepEqual(s.map((x) => x.id), ["verantwortlich", "hosting", "tmdb", "nutzung", "geraet", "tracking", "rechte"]);
  const text = textOf(s);
  assert.match(text, /ist Max Muster\. Die Kontaktdaten stehen oben im Impressum\./);
  const usage = textOf(s.filter((x) => x.id === "nutzung"));
  for (const f of ["einmal am Tag", "Cloudflare Inc.", "TMDB-Konto-ID", "TMDB-Benutzername", "Gerätetyp", "ersten Meldung", "letzten Meldung", "nur der Betreiber"]) {
    assert.ok(usage.includes(f), f);
  }
  assert.match(usage, /per E-Mail an max@example\.org/);
  const noMail = textOf(privacySections(legalModel({ name: "Max Muster" }, { usageUrl: "https://u.example" })).filter((x) => x.id === "nutzung"));
  assert.match(noMail, /Auf Anfrage löscht er deinen Eintrag\./);
  assert.equal(legalModel({}, { usageUrl: "   " }).usage, false);
});

test("Datenschutz deckt sich mit dem Code: Abmelden, Import, Links, Rechtsgrundlagen", () => {
  const s = privacySections(legalModel(FULL, { usageUrl: "https://u.example" }));
  const part = (id) => textOf(s.filter((x) => x.id === id));
  // Abmelden (app.js showSetup → clearDataCaches, store.js clearSession) leert nur Cache Storage, nicht den localStorage
  assert.match(part("geraet"), /TMDB-Antworten und Bilder im Cache/);
  assert.match(part("geraet"), /Zwischenspeicher .*angefangener Import/);
  assert.doesNotMatch(part("geraet"), /an TMDB gehen nur/);
  // Import (importSave.js): Suche, Bewertung und Gesehen-Kommentar mit Staffel und Datum
  assert.match(part("geraet"), /Titelnamen für die Suche/);
  assert.match(part("geraet"), /Bewertung sowie Staffel und Datum/);
  // Externe Links außer Streamingdiensten: Trailer (ui.js trailerUrl), JustWatch (index.html)
  assert.match(part("tracking"), /YouTube/);
  assert.match(part("tracking"), /JustWatch/);
  assert.match(part("hosting"), /Art\. 6 Abs\. 1 lit\. f DSGVO/);
  assert.match(part("nutzung"), /Art\. 6 Abs\. 1 lit\. f DSGVO/);
});
