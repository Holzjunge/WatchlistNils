// Import-Vorschau: eine Zeile (Sterne, „übernehmen“, anderer Treffer, Aufteilen) und die Titelsuche.
import { normalizeResult } from "../logic.js";
import { pickMatch, splitGroup } from "../importParse.js";
import { chooseMatch, coreItem, itemKey, makeEntry, mergeDuplicates, yieldToConfident } from "../importModel.js";
import { state } from "../state.js";
import { el, posterImg, toast } from "../ui.js";
import { pooled, handleError } from "../actions.js";

/** TMDB-Suche über den gemeinsamen Pool. 401 wird geworfen, andere Fehler → {failed: true}. */
export async function searchTitle(name, isCancelled = () => false) {
  try {
    const results = await pooled(() => {
      if (isCancelled()) throw Object.assign(new Error("abgebrochen"), { cancelled: true });
      return state.client.search(name);
    });
    return { results, failed: false };
  } catch (err) {
    if (err?.status === 401 || err?.cancelled) throw err;
    console.warn("Import-Suche", name, err);
    return { results: [], failed: true };
  }
}

function srcLine(e) {
  const g = e.group;
  const parts = [`aus Datei: ${g.name}`];
  if (g.maxSeason != null) parts.push(`bis Staffel ${g.maxSeason}`);
  if (g.kind === "tv") parts.push(g.episodes === 1 ? "1 Folge" : `${g.episodes.toLocaleString("de-DE")} Folgen`);
  else if (g.episodes > 1) parts.push(`${g.episodes.toLocaleString("de-DE")} Einträge`);
  return parts.join(" · ");
}

function setStars(box, n) {
  [...box.children].forEach((b, i) => {
    b.classList.toggle("on", i < n);
    b.setAttribute("aria-pressed", String(i + 1 === n));
    b.tabIndex = i + 1 === (n || 1) ? 0 : -1;
  });
}

function starsFor(e, ctx) {
  const box = el("div", { class: "stars import-stars", role: "group", "aria-label": `Sterne für ${normalizeResult(e.item).title}` });
  const rate = (n, focus) => {
    e.rating = n === e.rating ? 0 : n; // derselbe Stern noch einmal = leeren
    setStars(box, e.rating);
    if (focus) box.children[(e.rating || n) - 1].focus();
    ctx.changed();
  };
  box.append(...Array.from({ length: 10 }, (_, i) =>
    el("button", { type: "button", class: "star", "aria-label": `${i + 1} von 10 Sternen`, text: "★", onclick: () => rate(i + 1) })));
  box.addEventListener("keydown", (ev) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    const n = Math.min(10, Math.max(1, (e.rating || 0) + step));
    e.rating = 0; // rate() setzt n (kein Leeren beim Blättern)
    rate(n, true);
  });
  setStars(box, e.rating);
  return box;
}

/**
 * Zeile für einen Eintrag. ctx: {session(), seenOf(e), included(e), backfills(e), changed(), relist(keepId?)}.
 * relist(keepId): Liste neu aufbauen; die Zeile keepId bleibt sichtbar (Filter, Seite).
 */
export function rowFor(e, ctx) {
  const flags = el("p", { class: "import-flags" });
  const li = el("li", { class: "import-row", "data-id": String(e.id) });
  if (e.item) {
    const n = normalizeResult(e.item);
    const seen = ctx.seenOf(e);
    if (!e.confident) flags.append(el("span", { class: "flag flag-warn", text: "unsicher" }));
    if (seen) flags.append(el("span", { class: "flag", text: seen.userRating ? `schon gesehen ★ ${seen.userRating}` : "schon gesehen" }));
    const dateFlag = el("span", { class: "flag flag-date", text: "Datum wird nachgetragen" });
    dateFlag.hidden = !ctx.backfills(e);
    if (seen) flags.append(dateFlag);
    const box = el("input", { type: "checkbox" });
    box.checked = ctx.included(e);
    box.addEventListener("change", () => {
      e.include = box.checked;
      li.classList.toggle("off", !box.checked);
      dateFlag.hidden = !ctx.backfills(e);
      ctx.changed();
    });
    li.classList.toggle("off", !box.checked);
    li.append(
      el("div", { class: "import-top" },
        posterImg(n.poster, "import-poster"),
        el("div", { class: "import-text" },
          el("p", { class: "import-title" }, el("span", { text: n.title }),
            n.year ? el("span", { class: "import-year", text: ` ${n.year}` }) : null,
            el("span", { class: "type-badge", text: n.mediaType === "tv" ? "Serie" : "Film" })),
          el("p", { class: "import-src", text: srcLine(e) }),
          flags.childElementCount ? flags : null)),
      starsFor(e, ctx),
      el("div", { class: "import-actions" },
        el("label", { class: "check import-check" }, box, "übernehmen"),
        el("button", { type: "button", class: "btn btn-quiet btn-small import-other", "aria-expanded": "false", text: "Anderer Treffer",
          onclick: () => togglePanel(e, li, ctx) }),
        e.group.via === "prefix" && !e.group.truncated && e.group.members?.length > 1 ? splitButton(e, ctx) : null));
  } else {
    li.classList.add("missing");
    flags.append(el("span", { class: "flag flag-warn", text: e.failed ? "Suche fehlgeschlagen" : "nicht gefunden" }));
    li.append(el("div", { class: "import-top" },
      posterImg(null, "import-poster"),
      el("div", { class: "import-text" },
        el("p", { class: "import-title" }, el("span", { text: e.group.name })),
        el("p", { class: "import-src", text: srcLine(e) }), flags)));
    li.append(panel(e, ctx));
  }
  return li;
}

function splitButton(e, ctx) {
  const n = e.group.members.length;
  const label = `Aufteilen (${n})`;
  const btn = el("button", { type: "button", class: "btn btn-quiet btn-small", text: label, title: `In ${n} einzelne Titel aufteilen` });
  btn.addEventListener("click", () => splitEntry(e, btn, label, ctx));
  return btn;
}

/** Sucht Einträge mit fehlgeschlagener Suche erneut (gemeinsamer Pool). 401 wird geworfen. → Anzahl gefundener. */
export async function researchFailed(entries) {
  let found = 0;
  await Promise.all(entries.map(async (e) => {
    const { results, failed } = await searchTitle(e.group.name);
    if (failed) return;
    const m = makeEntry(e.group, pickMatch(results, e.group));
    Object.assign(e, { item: m.item, confident: m.confident, alternatives: m.alternatives, failed: false });
    if (e.item) found++;
  }));
  return found;
}

// ---------- Anderer Treffer ----------

const lastSearch = new WeakMap(); // Eintrag → {query, results} der letzten eigenen Suche (übersteht Neuaufbau)

/** Nach Auswahl/Aufteilen: Fokus auf die (neue) Zeile statt auf body. */
function focusRow(id) {
  const li = document.querySelector(`.import-row[data-id="${id}"]`);
  // „.import-other, input, button“ träfe in Dokumentreihenfolge den ersten Stern → erst „Anderer Treffer“ suchen.
  (li?.querySelector(".import-other") || li?.querySelector("input, button")
    || document.querySelector(".import-list button, .import-list input"))?.focus();
}

function matchButton(e, r, ctx) {
  const n = normalizeResult(r);
  return el("li", {}, el("button", { type: "button", class: "match-row", onclick: () => choose(e, r, ctx) },
    posterImg(n.poster, "match-poster"),
    el("span", { class: "match-text" },
      el("span", { class: "match-title", text: n.title }),
      el("span", { class: "match-stars", text: [n.mediaType === "tv" ? "Serie" : "Film", n.year].filter(Boolean).join(", ") }))));
}

/** Panel mit Alternativen und eigener Suche. query: vorher eingetippter Text (nach Neuaufbau). */
function panel(e, ctx, query) {
  const list = el("ul", { class: "match-list" });
  const hint = el("p", { class: "hint", "aria-live": "polite" });
  const input = el("input", { type: "search", "aria-label": "Titel bei TMDB suchen", enterkeyhint: "search" });
  input.value = query ?? e.group.name;
  const show = (results) => {
    const own = e.item ? itemKey(e.item) : null;
    const items = results.map(coreItem).filter((r) => r && itemKey(r) !== own).slice(0, 8);
    list.replaceChildren(...items.map((r) => matchButton(e, r, ctx)));
    hint.textContent = items.length ? "" : "Keine weiteren Treffer.";
  };
  const run = async (q) => {
    hint.textContent = "Suche läuft …";
    const itemBefore = e.item;
    try {
      const { results, failed } = await searchTitle(q);
      if (e.item !== itemBefore) return; // inzwischen ein Treffer gewählt: alte Suche verwerfen
      if (!list.isConnected) { // Liste inzwischen neu aufgebaut: Ergebnis in die lebende Zeile bringen
        if (failed || ctx.session()?.entries.find((x) => x.id === e.id) !== e) return;
        lastSearch.set(e, { query: q, results });
        const alt = document.querySelector(`.import-row[data-id="${e.id}"] .import-alt`);
        if (!alt) return;
        const input = alt.querySelector("input");
        const fresh = panel(e, ctx, input?.value ?? q);
        const hadFocus = alt.contains(document.activeElement);
        alt.replaceWith(fresh);
        if (hadFocus) fresh.querySelector("input")?.focus();
        return;
      }
      if (failed) { hint.textContent = "Die Suche hat nicht geklappt. Versuche es noch einmal."; return; }
      lastSearch.set(e, { query: q, results });
      show(results);
    } catch (err) {
      hint.textContent = "";
      handleError(err, "Suche");
    }
  };
  const form = el("form", { class: "import-search" }, input,
    el("button", { type: "submit", class: "btn btn-ghost btn-small", text: "Suchen" }));
  form.addEventListener("submit", (ev) => { ev.preventDefault(); if (input.value.trim()) run(input.value.trim()); });
  const last = lastSearch.get(e);
  if (last) {
    if (query == null) input.value = last.query;
    show(last.results);
  } else if (e.item) {
    if (e.alternatives.length) show(e.alternatives);
    else run(e.group.name);
  }
  return el("div", { class: "import-alt" }, list, hint, form);
}

/** Öffnet/schließt „Anderer Treffer“. query gesetzt = nach Neuaufbau wieder öffnen (ohne Fokus). */
export function togglePanel(e, li, ctx, query) {
  const btn = li.querySelector(".import-other");
  const open = li.querySelector(".import-alt");
  if (open) { open.remove(); btn?.setAttribute("aria-expanded", "false"); return; }
  btn?.setAttribute("aria-expanded", "true");
  li.append(panel(e, ctx, query));
  if (query === undefined) li.querySelector(".import-alt input").focus();
}

/** Nach Neuaufbau: Suchtext eines immer offenen Panels (nicht gefunden) zurücksetzen. */
export function restoreQuery(li, query) {
  const input = li.querySelector(".import-alt input");
  if (input) input.value = query;
}

/** Hinweis für Einträge, die den gewählten Treffer abgeben mussten (sie waren nur automatisch erkannt). */
export function bumpedHint(bumped) {
  if (bumped.length > 1) return `${bumped.length} andere Einträge hatten denselben Treffer nur automatisch – bitte prüfen.`;
  const x = bumped[0];
  return x.item
    ? `„${x.group.name}“ (aus der Datei) zeigt jetzt „${normalizeResult(x.item).title}“ – bitte prüfen.`
    : `„${x.group.name}“ (aus der Datei) ist jetzt „nicht gefunden“.`;
}

function choose(e, r, ctx) {
  const session = ctx.session();
  if (!session) return;
  const { entries, kept, bumped, merged } = chooseMatch(session.entries, e, r);
  session.entries = entries;
  lastSearch.delete(e);
  const title = normalizeResult(kept.item).title;
  ctx.relist(kept.id); // bleibt sichtbar, auch unter „Nicht gefunden“ oder hinter der aktuellen Seite
  toast(merged ? `Mit dem vorhandenen Eintrag „${title}“ zusammengeführt.` : `„${title}“ übernommen.`);
  if (bumped.length) toast(bumpedHint(bumped));
  focusRow(kept.id);
}

async function splitEntry(e, btn, label, ctx) {
  const parts = splitGroup(e.group);
  if (parts.length > 10 && !confirm(`In ${parts.length} einzelne Titel aufteilen? Jeder wird einzeln bei TMDB gesucht.`)) return;
  const session = ctx.session();
  btn.disabled = true;
  btn.textContent = "Wird aufgeteilt …";
  let made;
  try {
    made = await Promise.all(parts.map(async (p) => {
      const { results, failed } = await searchTitle(p.name);
      return makeEntry(p, pickMatch(results, p), failed);
    }));
  } catch (err) {
    btn.disabled = false;
    btn.textContent = label;
    handleError(err, "Aufteilen");
    return;
  }
  // Inzwischen neu begonnen oder Eintrag verschwunden: nichts tun.
  if (!session || ctx.session() !== session) return;
  const i = session.entries.indexOf(e);
  if (i < 0) { btn.disabled = false; btn.textContent = label; return; }
  for (const m of made) m.rating = e.rating; // gesetzte Sterne gelten für alle Teile
  session.entries.splice(i, 1, ...made);
  const bumped = yieldToConfident(session.entries); // eine manuelle Wahl wird nicht still verschluckt
  session.entries = mergeDuplicates(session.entries);
  ctx.relist();
  if (bumped.length) toast(bumpedHint(bumped));
  const first = made.find((m) => session.entries.includes(m)) || made[0];
  if (first) focusRow(first.id);
}
