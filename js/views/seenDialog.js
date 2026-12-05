// Gesehen-Dialog: Sterne (Pflicht), bei Serien „Bis Staffel …“, „Wie oft gesehen?“, „Gesehen am“ (Serien: von/bis), Speichern/Entfernen.
import { formatSeenComment, parseSeenComment, isoDate } from "../stats.js";
import { TmdbError } from "../tmdb.js";
import { state, keyOf, onList, seenEntry } from "../state.js";
import { $, el, toast } from "../ui.js";
import { handleError, fetchDetails, withDetailsList, dropFromWatchlistLocal, today } from "../actions.js";
import { seenUpdated } from "./seen.js";
import { forgetPending } from "./importSave.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { syncDetailToggle } from "./detail.js";

const MAX_COUNT = 99;
let current = null; // { item, prev, rating, count, seq }
let openSeq = 0;
let busy = false;

function stars() {
  return [...$("seen-stars").children];
}

function setRating(n, focus = false) {
  if (!current) return;
  current.rating = n;
  stars().forEach((b, i) => {
    b.classList.toggle("on", i < n);
    b.setAttribute("aria-pressed", String(i + 1 === n));
    b.tabIndex = i + 1 === (n || 1) ? 0 : -1;
  });
  if (focus && n) stars()[n - 1].focus();
  const hint = $("seen-stars-hint");
  hint.classList.remove("error");
  hint.textContent = n ? `${n} von 10 Sternen` : "Tippe auf einen Stern.";
}

function setCount(n) {
  if (!current) return;
  current.count = Math.min(MAX_COUNT, Math.max(1, n));
  $("seen-count-value").textContent = `${current.count}×`;
  const locked = state.seenCommentsFailed;
  $("seen-minus").disabled = locked || current.count <= 1;
  $("seen-plus").disabled = locked || current.count >= MAX_COUNT;
}

function fillSeasons(total, selected) {
  const sel = $("seen-seasons");
  const opts = [];
  for (let i = 1; i <= (total || 0); i++) opts.push(el("option", { value: String(i), text: String(i) }));
  // Gespeicherte Staffel behalten, auch wenn TMDB inzwischen weniger meldet.
  if (selected != null && selected > (total || 0)) opts.push(el("option", { value: String(selected), text: String(selected) }));
  opts.push(el("option", { value: "all", text: "alle" }));
  sel.replaceChildren(...opts);
  sel.value = selected == null ? "all" : String(selected);
}

/** Datum vorbelegen: gespeichert, bei neuem Eintrag heute, bei bestehendem ohne Datum leer. */
function fillDates(prev, isTv) {
  const from = $("seen-from");
  const to = $("seen-to");
  const locked = state.seenCommentsFailed; // nicht speicherbar: leer und gesperrt
  from.value = locked ? "" : prev ? prev.from ?? "" : today();
  to.value = isTv && !locked ? prev?.to ?? "" : "";
  from.setAttribute("aria-label", isTv ? "Gesehen von" : "Gesehen am");
  $("seen-from-label").hidden = !isTv;
  $("seen-to-wrap").hidden = !isTv;
  $("seen-date-hint").textContent = isTv
    ? "Leer lassen, wenn du es nicht mehr weißt. Ohne „bis“ gilt ein Tag."
    : "Leer lassen, wenn du es nicht mehr weißt.";
  from.disabled = to.disabled = locked;
  // keine neuen Daten in der Zukunft; ein schon gespeichertes späteres Datum darf das Speichern nicht blockieren
  from.max = to.max = [today(), from.value, to.value].filter(Boolean).sort().pop();
}

function setBusy(on) {
  busy = on;
  for (const id of ["seen-save", "seen-remove", "seen-cancel"]) $(id).disabled = on;
}

export async function openSeenDialog(item) {
  const seq = ++openSeq;
  const prev = seenEntry(item);
  current = { item, prev, rating: 0, count: 1, seq };
  $("seen-title").textContent = item.title;
  $("seen-save").textContent = prev ? "Bewertung ändern" : "Speichern";
  $("seen-remove").hidden = !prev;
  setBusy(false);
  $("seen-details-hint").hidden = !state.seenCommentsFailed;
  setRating(prev?.userRating ? Math.round(prev.userRating) : 0);
  setCount(prev?.count || 1);
  const isTv = item.mediaType === "tv";
  fillDates(prev, isTv);
  $("seen-seasons-row").hidden = !isTv;
  if (isTv) {
    const known = state.details.get(keyOf(item))?.number_of_seasons ?? getRuntimeInfo(keyOf(item))?.number_of_seasons;
    fillSeasons(known, prev?.seasons ?? null);
    $("seen-seasons").disabled = !known || state.seenCommentsFailed;
  }
  if (!$("seen-dialog").open) $("seen-dialog").showModal();
  (prev?.userRating ? stars()[Math.round(prev.userRating) - 1] : stars()[0]).focus();
  if (isTv && !state.details.has(keyOf(item))) {
    try {
      const d = await fetchDetails(item);
      if (seq !== openSeq) return;
      const chosen = $("seen-seasons").value;
      fillSeasons(d.number_of_seasons, chosen === "all" ? null : Number(chosen));
    } catch (err) {
      if (seq !== openSeq) return;
      if (err?.status === 401) { handleError(err, "Details laden"); return; }
      console.warn("Staffeln", err);
    }
    $("seen-seasons").disabled = state.seenCommentsFailed;
  }
}

function closeAll(closeDetail) {
  if ($("seen-dialog").open) $("seen-dialog").close();
  if (closeDetail && $("detail").open) $("detail").close();
}

async function save() {
  if (!current || busy) return;
  const { item, prev, rating, count } = current;
  if (!rating) {
    const hint = $("seen-stars-hint");
    hint.textContent = "Bitte wähle zuerst eine Bewertung.";
    hint.classList.add("error");
    stars()[0].focus();
    return;
  }
  const key = keyOf(item);
  const seasonsVal = $("seen-seasons").value;
  const seasons = item.mediaType === "tv" && seasonsVal !== "all" ? Number(seasonsVal) : null;
  // Leeres Feld = ohne Datum; leeres „bis“ = gleicher Tag wie „von“.
  const from = isoDate($("seen-from").value);
  const to = item.mediaType === "tv" ? isoDate($("seen-to").value) : null;
  setBusy(true);
  try {
    await state.client.rate(item.mediaType, item.id, rating);
  } catch (err) {
    setBusy(false);
    handleError(err, "Bewertung speichern");
    return;
  }

  // Staffeln/Anzahl/Datum in der privaten Liste; die Sterne bleiben auch, wenn das scheitert.
  const comment = formatSeenComment({ seasons, count, from, to });
  const dates = parseSeenComment(comment); // aufgeräumt (getauscht, bis = von entfällt)
  const kept = { seasons: prev?.seasons ?? null, count: prev?.count ?? 1, from: prev?.from ?? null, to: prev?.to ?? null };
  forgetPending(key); // ein offener Import-Kommentar darf diese Eingabe nicht überschreiben
  let saved = { seasons, count, from: dates.from, to: dates.to };
  try {
    // Konnten die Details nicht geladen werden, bleiben Staffeln/Anzahl/Datum auf dem Server unangetastet.
    if (state.seenCommentsFailed) saved = kept;
    else if (comment) await withDetailsList((id) => state.client.setListItem(id, item.mediaType, item.id, comment));
    else if (state.seenComments[key]) await withDetailsList((id) => state.client.removeListItem(id, item.mediaType, item.id));
    if (!state.seenCommentsFailed) {
      if (comment) state.seenComments[key] = comment;
      else delete state.seenComments[key];
    }
  } catch (err) {
    if (err?.status === 401) { setBusy(false); handleError(err, "Gesehen speichern"); return; }
    console.warn("Gesehen-Details", err);
    saved = kept;
    toast("Bewertung gespeichert, aber Staffeln, Anzahl und Datum konnten nicht gespeichert werden.", "error");
  }

  if (onList(item)) {
    try {
      await state.client.setWatchlist(state.settings.accountId, item.mediaType, item.id, false);
      dropFromWatchlistLocal(item);
    } catch (err) {
      handleError(err, "Von Liste entfernen");
      if (err?.status === 401) { setBusy(false); return; }
    }
  }

  const base = prev || {
    id: item.id, mediaType: item.mediaType, title: item.title, year: item.year,
    poster: item.poster, rating: item.rating, overview: item.overview, key,
  };
  const tv = item.mediaType === "tv";
  const entry = {
    ...base, userRating: rating, seasons: tv ? saved.seasons : null, count: saved.count,
    from: saved.from, to: tv ? saved.to : null,
  };
  if (prev) state.seen = state.seen.map((s) => (s.key === key ? entry : s));
  else state.seen.unshift(entry);
  setBusy(false);
  closeAll(true);
  seenUpdated(entry);
  state.searchSyncs.forEach((fn) => fn());
  syncDetailToggle();
  toast(prev ? `Bewertung für „${item.title}“ geändert.` : `„${item.title}“ als gesehen gespeichert (★ ${rating}).`);
}

async function remove() {
  if (!current || busy || !current.prev) return;
  const { item } = current;
  const key = keyOf(item);
  setBusy(true);
  try {
    await state.client.deleteRating(item.mediaType, item.id);
  } catch (err) {
    setBusy(false);
    handleError(err, "Aus Gesehen entfernen");
    return;
  }
  forgetPending(key);
  // Immer versuchen, den Listeneintrag zu löschen (auch wenn die Kommentare nicht geladen wurden).
  try {
    await withDetailsList((id) => state.client.removeListItem(id, item.mediaType, item.id));
  } catch (err) {
    if (err?.status === 401) { setBusy(false); handleError(err, "Aus Gesehen entfernen"); return; }
    // „Nicht in der Liste“ (abgelehntes Element oder 404) ist in Ordnung.
    if (!(err instanceof TmdbError && (err.status === 422 || err.status === 404))) {
      console.warn("Gesehen-Details entfernen", err);
      toast("Bewertung entfernt, aber der Listeneintrag mit Staffeln, Anzahl und Datum konnte nicht gelöscht werden.", "error");
    }
  }
  delete state.seenComments[key];
  state.seen = state.seen.filter((s) => s.key !== key);
  setBusy(false);
  closeAll(false);
  seenUpdated(null);
  syncDetailToggle();
  toast(`„${item.title}“ aus Gesehen entfernt.`);
}

export function bindSeenDialog() {
  const box = $("seen-stars");
  box.replaceChildren(...Array.from({ length: 10 }, (_, i) =>
    el("button", { type: "button", class: "star", "aria-label": `${i + 1} von 10 Sternen`, "aria-pressed": "false",
      text: "★", onclick: () => setRating(i + 1) })));
  box.addEventListener("keydown", (e) => {
    if (!current) return;
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    let n = null;
    if (step) n = Math.min(10, Math.max(1, (current.rating || 0) + step));
    else if (e.key === "Home") n = 1;
    else if (e.key === "End") n = 10;
    if (n == null) return;
    e.preventDefault();
    setRating(n, true);
  });
  $("seen-minus").addEventListener("click", () => setCount(current.count - 1));
  $("seen-plus").addEventListener("click", () => setCount(current.count + 1));
  $("seen-form").addEventListener("submit", (e) => { e.preventDefault(); save(); });
  $("seen-remove").addEventListener("click", remove);
  $("seen-cancel").addEventListener("click", () => { if (!busy) $("seen-dialog").close(); });
  const dialog = $("seen-dialog");
  dialog.addEventListener("cancel", (e) => { if (busy) e.preventDefault(); });
  dialog.addEventListener("click", (e) => { if (e.target === dialog && !busy) dialog.close(); });
  dialog.addEventListener("close", () => { openSeq++; current = null; });
}
