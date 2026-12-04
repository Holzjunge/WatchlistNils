// Import speichern: Bewertungen (max. 3 gleichzeitig), Staffel-/Datums-Kommentare in Blöcken (seriell, offene im
// localStorage), „Datum nachtragen“ (nur Kommentare), Watchlist bereinigen, Gesehen einmal aktualisieren.
// Fortschritt, Abbrechen, Fehlerliste, Zusammenfassung.
import { normalizeResult } from "../logic.js";
import { formatSeenComment, parseSeenComment } from "../stats.js";
import { readPending, writePending } from "../importModel.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { state, keyOf, onList, seenEntry, onSeenChanged } from "../state.js";
import { $, el, toast } from "../ui.js";
import { handleError, withDetailsList, dropManyFromWatchlistLocal } from "../actions.js";
import { seenAddedMany } from "./seen.js";

const CONCURRENCY = 3;
const DEFAULT_STARS = 6;
const CHUNK = 25; // ab so vielen offenen Kommentaren wird während des Laufs geschrieben
const REPLAY_GRACE = 10 * 60 * 1000; // so lange darf ein Titel in TMDBs Bewertungsliste noch fehlen
const SEASONS_FAILED = "Bewertungen gespeichert, aber Staffeln konnten nicht gespeichert werden.";
let run = null; // laufender Speichervorgang: {cancelled, aborted}

const num = (n) => n.toLocaleString("de-DE");
const account = () => state.settings.accountId ?? null;

/** Abmelden/Konto gewechselt: laufendes Speichern beenden, ohne danach noch etwas anzuzeigen oder zu ändern. */
export function cancelSave() {
  if (run) { run.cancelled = true; run.aborted = true; run = null; }
}

export const isSaving = () => !!run;

// ---------- Offene Staffel-Kommentare ----------

let pend = null; // {account, items: Map key → {key, mediaType, id, seasons, count}}
function pending() {
  if (!pend || pend.account !== account()) pend = { account: account(), items: new Map(readPending(account()).map((p) => [p.key, p])) };
  return pend.items;
}
const savePending = () => writePending(pend.account, [...pend.items.values()]);

/** Gesehen-Dialog speichert/entfernt selbst: einen offenen Import-Kommentar für diesen Titel verwerfen. */
export function forgetPending(key) {
  if (pending().delete(key)) savePending();
}

// Datum: aus dem offenen Eintrag, sonst aus dem Kommentar, auf dem er beruht (ältere offene Einträge ohne from/to).
const commentOf = (p) => {
  const b = "from" in p ? p : parseSeenComment(p.base);
  return formatSeenComment({ seasons: p.seasons, count: p.count, from: b.from ?? null, to: b.to ?? null });
};
const ref = (p) => ({ media_type: p.mediaType, media_id: p.id });

let chain = Promise.resolve();
/** Schreibt alle offenen Kommentare (seriell, nie zwei Läufe gleichzeitig). → {ok, failed} (Sets von keys) oder null. */
function flushPending(aborted = () => false, only = null) {
  const p = chain.then(() => sendPending(aborted, only));
  chain = p.catch(() => {});
  return p;
}

async function sendPending(aborted, only) {
  if (aborted() || state.seenCommentsFailed || !state.client) return { ok: new Set(), failed: new Set() };
  // Veraltet: Der Kommentar wurde inzwischen anders gesetzt (z. B. im Gesehen-Dialog) → verwerfen, nicht senden.
  let stale = false;
  for (const p of [...pending().values()]) {
    if ((state.seenComments[p.key] ?? null) !== p.base) { pending().delete(p.key); stale = true; }
  }
  if (stale) savePending();
  const items = [...pending().values()].filter((p) => !only || only.has(p.key));
  if (!items.length) return { ok: new Set(), failed: new Set() };
  let attempt = 0;
  const res = await withDetailsList(async (id) => {
    const fresh = attempt++ > 0; // Liste wurde neu angelegt: alles hinzufügen
    const withC = items.filter((p) => commentOf(p));
    const noC = items.filter((p) => !commentOf(p) && !fresh && p.key in state.seenComments);
    const add = withC.filter((p) => fresh || !(p.key in state.seenComments));
    // Abgelehnte Adds (schon in der Liste, ohne Kommentar) werden vom Update unten mit erledigt.
    if (add.length) await state.client.addListItemsEach(id, add.map(ref));
    const upOk = withC.length ? await state.client.updateListItemsEach(id, withC.map((p) => ({ ...ref(p), comment: commentOf(p) }))) : [];
    const rmOk = noC.length ? await state.client.removeListItemsEach(id, noC.map(ref)) : [];
    return { withC, upOk, noC, rmOk };
  });
  if (aborted()) return null; // abgemeldet: nichts mehr ändern, der Rest wird später nachgeholt
  const ok = new Set();
  const failed = new Set();
  // Inzwischen verworfen oder ersetzt (Gesehen-Dialog): dessen Stand nicht überschreiben.
  const current = (p) => pending().get(p.key) === p;
  res.withC.forEach((p, i) => {
    if (!current(p)) return;
    if (res.upOk[i]) { state.seenComments[p.key] = commentOf(p); ok.add(p.key); } else failed.add(p.key);
  });
  res.noC.forEach((p, i) => {
    if (!current(p)) return;
    if (res.rmOk[i]) { delete state.seenComments[p.key]; ok.add(p.key); } else failed.add(p.key);
  });
  for (const p of items) {
    if (!current(p)) continue;
    if (!failed.has(p.key)) ok.add(p.key);
    pending().delete(p.key);
  }
  savePending();
  return { ok, failed };
}

/** Nach Neuladen/Neuanmeldung: offene Kommentare nachholen und die betroffenen Gesehen-Einträge anpassen. */
let replaying = false;
async function replay() {
  if (run || replaying || !state.seenLoaded || state.seenFailed || state.seenCommentsFailed || !pending().size) return;
  replaying = true;
  const acc = account();
  // Veraltet (Kommentar inzwischen anders gesetzt) → verwerfen. Noch nicht bewertet → bei jungen Einträgen später erneut.
  const byKey = new Map();
  for (const p of [...pending().values()]) {
    if ((state.seenComments[p.key] ?? null) !== p.base) pending().delete(p.key);
    else if (seenEntry(p)) byKey.set(p.key, p);
    else if (Date.now() - p.at > REPLAY_GRACE) pending().delete(p.key);
  }
  savePending();
  if (!byKey.size) { replaying = false; return; }
  try {
    const res = await flushPending(() => account() !== acc || !!run, new Set(byKey.keys()));
    if (!res) return;
    const changed = [];
    state.seen = state.seen.map((s) => {
      const p = byKey.get(s.key);
      if (!p || !res.ok.has(s.key)) return s;
      const dates = "from" in p ? { from: p.from ?? null, to: p.to ?? null } : {};
      const same = s.seasons === p.seasons && (!("from" in dates) || (dates.from === (s.from ?? null) && dates.to === (s.to ?? null)));
      if (same) return s;
      const e = { ...s, seasons: s.mediaType === "tv" ? p.seasons : null, count: p.count, ...dates };
      changed.push(e);
      return e;
    });
    if (res.failed.size) toast(SEASONS_FAILED, "error");
    if (changed.length) seenAddedMany(changed);
  } catch (err) {
    if (err?.status === 401) handleError(err, "Staffeln speichern");
    else console.warn("Staffeln nachholen", err); // bleibt offen, nächster Versuch beim nächsten Laden
  } finally {
    replaying = false;
  }
}
onSeenChanged(() => { replay(); });

// ---------- Lauf ----------

/** Staffel für Gesehen: aus der Datei; bestehende Einträge behalten ihre Staffel, außer die neue ist größer. */
function seasonsFor(s, prev) {
  if (s.mediaType !== "tv") return null;
  const total = state.details.get(`tv:${s.item.id}`)?.number_of_seasons ?? getRuntimeInfo(`tv:${s.item.id}`)?.number_of_seasons;
  const fromFile = Number.isInteger(s.maxSeason) && s.maxSeason >= 1 ? s.maxSeason : null;
  const capped = fromFile != null && total && fromFile >= total ? null : fromFile; // alle Staffeln = null
  if (!prev) return capped;
  if (fromFile == null || prev.seasons == null || fromFile <= prev.seasons) return prev.seasons;
  return capped;
}

/** Gesehen-Eintrag für einen gespeicherten Titel; pending = Kommentar muss geschrieben werden. */
function record(s, stars) {
  const n = normalizeResult(s.item);
  const key = keyOf(n);
  const prev = seenEntry(n);
  const count = prev?.count ?? 1;
  // Details-Liste nicht ladbar: Staffeln/Anzahl auf dem Server nicht anfassen (wie im Gesehen-Dialog).
  const seasons = state.seenCommentsFailed ? (prev ? prev.seasons : null) : seasonsFor(s, prev);
  // Ein vorhandenes Datum bleibt erhalten (Kommentar wird mit allen Feldern neu geschrieben), sonst das aus der Datei.
  const keep = state.seenCommentsFailed || !!prev?.from;
  const from = keep ? prev?.from ?? null : s.from ?? null;
  const to = keep ? prev?.to ?? null : s.to ?? null;
  const entry = { ...n, key, userRating: stars, seasons, count, from, to };
  const write = !state.seenCommentsFailed && (prev
    ? seasons !== prev.seasons || from !== (prev.from ?? null) || to !== (prev.to ?? null)
    : seasons != null || from != null);
  const pending = write
    ? { key, mediaType: n.mediaType, id: n.id, seasons, count, from, to, base: state.seenComments[key] ?? null, at: Date.now() }
    : null;
  return { entry, prev, pending };
}

/**
 * „Datum nachtragen“ für einen schon gesehenen Titel ohne Datum: nur der Kommentar, s/n bleiben wie in
 * state.seenComments. Keine Bewertung, keine Watchlist. → {entry, prev, pending} oder null (nichts zu tun).
 */
function dated(d) {
  if (state.seenCommentsFailed || !d.from) return null;
  const n = normalizeResult(d.item);
  const key = keyOf(n);
  const prev = seenEntry(n);
  const base = state.seenComments[key] ?? null;
  const c = parseSeenComment(base);
  if (!prev || prev.from || c.from) return null; // nicht (mehr) gesehen oder schon mit Datum: nicht anfassen
  const old = pending().get(key);
  const keepOld = old && old.base === base; // noch offener Staffel-Kommentar: dessen Stand übernehmen
  const seasons = keepOld ? old.seasons : c.seasons;
  const count = keepOld ? old.count : c.count;
  const to = n.mediaType === "tv" ? d.to ?? null : null;
  return {
    entry: { ...prev, from: d.from, to },
    prev,
    pending: { key, mediaType: n.mediaType, id: n.id, seasons, count, from: d.from, to, base, at: Date.now() },
  };
}

const titles = (n) => (n === 1 ? "1 schon gesehenen Titel" : `${num(n)} schon gesehenen Titeln`);
const datesText = (n) => (n === 1 ? "1 Datum" : `${num(n)} Daten`);

/**
 * Speichert die Auswahl. api: {root, drop(ids), finish(), lock(on), retry(ids)}. ask=false: ohne Rückfrage.
 * dates: [{item, from, to}] schon gesehene Titel, bei denen nur das Datum nachgetragen wird.
 */
export async function runImport(selection, api, { ask = true, dates = [] } = {}) {
  if (run || (!selection.length && !dates.length)) return;
  const unrated = selection.filter((s) => !s.rating && !s.oldRating).length; // schon gesehen behält die bisherigen Sterne
  if (ask) {
    const q = [];
    if (selection.length) {
      q.push(`${num(selection.length)} Titel als gesehen speichern?`);
      if (unrated) q.push(`${num(unrated)} davon ohne Sterne werden mit ${DEFAULT_STARS} gespeichert.`);
    }
    if (dates.length) q.push(selection.length ? `Bei ${titles(dates.length)} wird das Datum nachgetragen.` : `Bei ${titles(dates.length)} das Datum nachtragen?`);
    if (selection.length && state.share.listId) q.push("Dein freigegebenes Profil zeigt diese Titel danach auch öffentlich.");
    if (!confirm(q.join(" "))) return;
  }
  const me = { cancelled: false, aborted: false };
  run = me;
  const root = api.root;
  let done = 0;
  let finished = false;
  root.querySelector(".import-run")?.remove();
  const text = el("p", { class: "import-run-text" });
  const stop = el("button", { type: "button", class: "btn btn-ghost btn-small", text: "Abbrechen" });
  stop.addEventListener("click", () => { me.cancelled = true; stop.disabled = true; stop.textContent = "Wird abgebrochen …"; });
  root.prepend(el("div", { class: "import-card import-run", role: "status", "aria-live": "polite" }, text, stop));
  api.lock(true);
  window.scrollTo({ top: 0 });
  const progress = () => {
    text.textContent = selection.length ? `Speichere ${num(done)} / ${num(selection.length)} …` : "Speichere Daten …";
  };
  progress();

  const recs = new Map(); // key → record
  const runKeys = new Set(); // offene Kommentare dieses Laufs (nur die werden hier geschrieben)
  const datedRecs = new Map(); // key → „Datum nachtragen“ (nur Kommentar)
  const written = new Set(); // erfolgreich geschriebene Kommentare
  const unlisted = []; // von der Watchlist entfernt (lokal erst am Ende, ein watchlistChanged)
  const failed = [];
  let authErr = null;
  let watchFailed = 0;
  let seasonsFailed = 0;
  let datesFailed = 0;
  const aborted = () => me.aborted;
  const onFlushed = (res) => {
    for (const k of res?.ok || []) written.add(k);
    for (const k of res?.failed || []) {
      const r = recs.get(k);
      if (r) {
        Object.assign(r.entry, { seasons: r.prev ? r.prev.seasons : null, from: r.prev?.from ?? null, to: r.prev?.to ?? null });
        seasonsFailed++;
      }
      if (datedRecs.delete(k)) datesFailed++;
    }
  };
  const fail401 = (err) => { authErr = authErr || err; me.cancelled = true; };
  let midFlush = null;

  try {
    // Daten nachtragen: vorab vormerken (überlebt Neuladen), geschrieben wird mit den übrigen Kommentaren.
    for (const d of dates) {
      const r = dated(d);
      if (!r) continue;
      datedRecs.set(r.pending.key, r);
      pending().set(r.pending.key, r.pending);
      runKeys.add(r.pending.key);
    }
    if (datedRecs.size) savePending();
    let next = 0;
    const worker = async () => {
      while (!me.cancelled && next < selection.length) {
        const s = selection[next++];
        const stars = s.rating || s.oldRating || DEFAULT_STARS;
        try {
          await state.client.rate(s.mediaType, s.item.id, stars);
        } catch (err) {
          if (err?.status === 401) { fail401(err); return; }
          console.warn("Import speichern", s.mediaType, s.item.id, err);
          failed.push(s);
          done++;
          if (!me.aborted) progress();
          continue;
        }
        if (me.aborted) return;
        const r = record(s, stars);
        recs.set(r.entry.key, r);
        if (r.pending) { pending().set(r.pending.key, r.pending); runKeys.add(r.pending.key); savePending(); } // vor dem Entfernen aus dem Entwurf
        if (onList(r.entry)) {
          try {
            await state.client.setWatchlist(state.settings.accountId, r.entry.mediaType, r.entry.id, false);
            unlisted.push(r.entry);
          } catch (err) {
            if (err?.status === 401) fail401(err);
            else { console.warn("Import: von Liste entfernen", err); watchFailed++; }
          }
        }
        if (me.aborted) return;
        api.drop([s.entryId]);
        done++;
        progress();
        if (!midFlush && [...runKeys].filter((k) => pending().has(k)).length >= CHUNK) {
          midFlush = flushPending(aborted, runKeys).then(onFlushed, (err) => {
            if (err?.status === 401) fail401(err); else console.warn("Import: Staffeln", err); // bleiben offen
          }).finally(() => { midFlush = null; });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, selection.length) }, worker));
    if (me.aborted) return;
    if (authErr) { handleError(authErr, "Import"); return; }

    // Staffeln und Daten schreiben: nicht mehr abbrechbar.
    text.textContent = datedRecs.size ? "Speichere Staffeln und Daten …" : "Speichere Staffeln …";
    stop.disabled = true;
    stop.textContent = "Abbrechen";
    try {
      if (midFlush) await midFlush;
      if (authErr) { handleError(authErr, "Import"); return; }
      onFlushed(await flushPending(aborted, runKeys));
    } catch (err) {
      if (me.aborted) return;
      if (err?.status === 401) { handleError(err, "Import"); return; } // offene Kommentare werden später nachgeholt
      console.warn("Import: Staffeln", err);
      for (const k of [...pending().keys()]) {
        if (recs.has(k) || datedRecs.has(k)) { pending().delete(k); onFlushed({ failed: [k] }); }
      }
      savePending();
    }
    if (me.aborted) return;
    if (seasonsFailed) toast(SEASONS_FAILED, "error");
    if (datesFailed) toast(`${datesText(datesFailed)} konnten nicht nachgetragen werden.`, "error");
    if (watchFailed) toast(`${num(watchFailed)} Titel konnten nicht von der Watchlist entfernt werden.`, "error");

    dropManyFromWatchlistLocal(unlisted);
    for (const k of [...datedRecs.keys()]) if (!written.has(k)) datedRecs.delete(k); // z. B. inzwischen im Dialog geändert
    applySeen([...recs.values(), ...datedRecs.values()]);
    // Nichts mehr übrig (auch nach spätem Abbrechen): abgeschlossen.
    const complete = !api.active() || (!me.cancelled && !failed.length);
    if (complete) api.finish();
    finished = true;
    showSummary(root, {
      count: recs.size, dates: datedRecs.size, failed, cancelled: me.cancelled, complete,
      retry: () => api.retry(new Set(failed.map((s) => s.entryId))),
    });
  } catch (err) {
    if (!me.aborted) handleError(err, "Import"); // unerwartet: melden, Vorschau wieder freigeben
  } finally {
    if (run === me) run = null;
    if (!me.aborted && !finished) { root.querySelector(".import-run")?.remove(); api.lock(false); }
    else if (finished) api.lock(false);
  }
}

/** state.seen einmal ergänzen (neue vorn, ersetzte an Ort und Stelle), dann ein seenChanged. */
function applySeen(recs) {
  if (!recs.length) return;
  // Nach dem aktuellen Stand entscheiden (Gesehen kann während des Imports neu geladen worden sein).
  const have = new Set(state.seen.map((s) => s.key));
  const replaced = new Map(recs.filter((r) => have.has(r.entry.key)).map((r) => [r.entry.key, r.entry]));
  const fresh = recs.filter((r) => !have.has(r.entry.key)).map((r) => r.entry);
  state.seen = [...fresh, ...state.seen.map((s) => replaced.get(s.key) || s)];
  seenAddedMany(recs.map((r) => r.entry));
  state.searchSyncs.forEach((fn) => fn());
}

function goSeen() {
  $("import-view").hidden = true;
  $("seen-main").hidden = false;
  window.scrollTo({ top: 0 });
}

function showSummary(root, { count, dates, failed, cancelled, complete, retry }) {
  root.querySelector(".import-run")?.remove();
  const head = count || failed.length || !dates ? [`${num(count)} Titel importiert`] : [];
  if (dates) head.push(`${datesText(dates)} nachgetragen`);
  if (failed.length) head.push(`${num(failed.length)} fehlgeschlagen`);
  const parts = [el("p", { class: "import-run-text", text: head.join(" · ") })];
  if (cancelled && !complete) parts.push(el("p", { class: "hint", text: "Abgebrochen. Die übrigen Titel bleiben in der Vorschau." }));
  if (failed.length) {
    parts.push(el("p", { class: "import-failed-head", text: "Nicht gespeichert:" }),
      el("ul", { class: "import-failed" }, ...failed.map((s) => el("li", { text: normalizeResult(s.item).title || s.name }))));
  }
  const buttons = el("div", { class: "import-buttons" });
  if (failed.length) buttons.append(el("button", { type: "button", class: "btn btn-primary", text: "Erneut versuchen", onclick: retry }));
  buttons.append(el("button", { type: "button", class: failed.length ? "btn btn-ghost" : "btn btn-primary", text: "Zu Gesehen", onclick: goSeen }));
  parts.push(buttons);
  const card = el("div", { class: "import-card import-run import-done", role: "status", "aria-live": "polite" }, ...parts);
  if (complete) root.replaceChildren(card);
  else root.prepend(card);
  card.querySelector("button")?.focus();
}
