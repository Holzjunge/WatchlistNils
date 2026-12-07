import { test } from "node:test";
import assert from "node:assert/strict";
import { providerLink, hasSearch } from "../js/providerLinks.js";

const JW = "https://www.justwatch.com/de/film/dune";

test("Such-URLs der bekannten Dienste, Titel kodiert", () => {
  const t = "Dune: Part Two & mehr/?#";
  const enc = encodeURIComponent(t);
  const cases = {
    8: `https://www.netflix.com/search?q=${enc}`,
    9: `https://www.amazon.de/s?k=${enc}&i=instant-video`,
    119: `https://www.amazon.de/s?k=${enc}&i=instant-video`,
    337: `https://www.disneyplus.com/search?q=${enc}`,
    350: `https://tv.apple.com/de/search?term=${enc}`,
    30: `https://www.wowtv.de/suche?q=${enc}`,
    298: `https://plus.rtl.de/suche?q=${enc}`,
    304: `https://www.joyn.de/suche?q=${enc}`,
    531: `https://www.paramountplus.com/de/search/?q=${enc}`,
    178: `https://web.magentatv.de/suche?q=${enc}`,
    219: `https://www.ardmediathek.de/suche/${enc}`,
    537: `https://www.zdf.de/suche?q=${enc}`,
  };
  for (const [id, url] of Object.entries(cases)) {
    const l = providerLink({ id: Number(id), name: "Dienst" }, t, JW);
    assert.equal(l.href, url, id);
    assert.equal(l.direct, true);
    assert.equal(l.label, `${t} bei Dienst suchen`);
    assert.ok(hasSearch(id));
  }
  assert.ok(!cases[8].includes("&mehr") && !cases[8].includes("#"));
});

test("Unbekannter Dienst → JustWatch-Link, nur https", () => {
  const l = providerLink({ id: 29, name: "Sky Go" }, "Dune", JW);
  assert.deepEqual(l, { href: JW, label: "Dune: Angebote bei JustWatch ansehen (Sky Go)", direct: false });
  assert.equal(providerLink({ id: 29, name: "Sky Go" }, "Dune", "http://www.justwatch.com/x"), null);
  assert.equal(providerLink({ id: 29, name: "Sky Go" }, "Dune", "javascript:alert(1)"), null);
  assert.equal(providerLink({ id: 29, name: "Sky Go" }, "Dune", null), null);
  assert.equal(providerLink(null, "Dune", null), null);
});

test("Leerer Titel → JustWatch statt leerer Suche", () => {
  assert.equal(providerLink({ id: 8, name: "Netflix" }, "  ", JW).href, JW);
  assert.equal(providerLink({ id: 8, name: "Netflix" }, "", null), null);
});

test("ID als Text wird erkannt", () => {
  assert.equal(providerLink({ id: "8", name: "Netflix" }, "X", null).href, "https://www.netflix.com/search?q=X");
});
