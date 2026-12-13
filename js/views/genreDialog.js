// „…“-Menü der Vorschläge: „Genres ausblenden …“ (Dialog mit Umschalt-Chips, Filme und Serien nach Namen
// zusammengeführt) und „Ausgeblendete Titel zurücksetzen“ (mit Rückfrage). Speichern: js/mySuggestPrefs.js.
import { state } from "../state.js";
import { $, el, toast } from "../ui.js";
import { handleError } from "../actions.js";
import { icon } from "../icons.js";
import { bindMenu } from "./menu.js";
import { mergeGenreLists } from "../suggestPrefs.js";
import { loadGenres, hiddenGenres, setHiddenGenres, dislikedKeys, resetDislikes } from "../mySuggestPrefs.js";

let saving = false;
let openSeq = 0;
let chips = []; // [{name, ids}]

function chip(g, on) {
  const b = el("button", { type: "button", class: "chip genre-chip", "aria-pressed": String(on), "data-ids": g.ids.join(",") },
    icon("eye-off"), el("span", { text: g.name }));
  b.addEventListener("click", () => b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")));
  return b;
}

function renderChips(failed = false) {
  const hidden = new Set(hiddenGenres());
  const box = $("genres-options");
  if (!chips.length) {
    box.replaceChildren(el("p", { class: "hint", text: failed ? "Die Genres konnten nicht geladen werden. Versuche es später noch einmal." : "Genres werden geladen …" }));
  } else box.replaceChildren(...chips.map((g) => chip(g, g.ids.some((id) => hidden.has(id)))));
  $("genres-save").disabled = saving || !chips.length;
}

export async function openGenreDialog() {
  const seq = ++openSeq;
  saving = false;
  $("genres-save").textContent = "Speichern";
  $("genres-cancel").disabled = false;
  renderChips();
  if (!$("genres-dialog").open) $("genres-dialog").showModal();
  let failed = false;
  try {
    const g = await loadGenres();
    chips = mergeGenreLists(g.movie, g.tv);
    failed = !chips.length;
  } catch (err) {
    if (err?.status === 401) { $("genres-dialog").close(); handleError(err, "Genres laden"); return; }
    console.warn("Genres laden", err);
    failed = true;
  }
  if (seq !== openSeq || !$("genres-dialog").open) return;
  const focusFirst = !$("genres-options").querySelector(".genre-chip");
  renderChips(failed);
  if (focusFirst) $("genres-options").querySelector(".genre-chip")?.focus();
}

async function save() {
  if (saving || !chips.length) return;
  const shownIds = new Set(chips.flatMap((g) => g.ids));
  const keep = hiddenGenres().filter((id) => !shownIds.has(id)); // gerade nicht in der Liste: bleibt
  const on = [...$("genres-options").querySelectorAll('.genre-chip[aria-pressed="true"]')]
    .flatMap((b) => b.dataset.ids.split(",").map(Number));
  const ids = [...keep, ...on];
  saving = true;
  $("genres-save").disabled = true;
  $("genres-cancel").disabled = true;
  $("genres-save").textContent = "Wird gespeichert …";
  const sid = state.settings.sessionId;
  const res = await setHiddenGenres(ids);
  saving = false;
  if (state.settings.sessionId !== sid) return;
  $("genres-dialog").close();
  const n = on.length ? new Set(chips.filter((g) => g.ids.some((id) => on.includes(id))).map((g) => g.name)).size : 0;
  if (res.synced) { toast(n ? `${n === 1 ? "1 Genre" : `${n} Genres`} ausgeblendet.` : "Alle Genres werden wieder vorgeschlagen."); return; }
  if (res.error?.status === 401) { handleError(res.error, "Genres speichern"); return; }
  console.warn("Genres speichern", res.error);
  toast("Nur auf diesem Gerät gespeichert – wird beim nächsten Start zu TMDB übertragen.", "error");
}

async function resetTitles() {
  const n = dislikedKeys().size;
  if (!n) return;
  if (!confirm(n === 1 ? "Den ausgeblendeten Titel wieder vorschlagen?" : `Alle ${n} ausgeblendeten Titel wieder vorschlagen?`)) return;
  const res = await resetDislikes();
  if (res.synced) toast("Ausgeblendete Titel werden wieder vorgeschlagen.");
  else if (res.error?.status === 401) handleError(res.error, "Zurücksetzen");
  else toast("Nur auf diesem Gerät zurückgesetzt – wird beim nächsten Start zu TMDB übertragen.", "error");
}

export function bindGenreDialog() {
  bindMenu($("suggest-more"), $("suggest-more-menu"));
  $("suggest-genres").addEventListener("click", openGenreDialog);
  $("suggest-reset").addEventListener("click", resetTitles);
  $("genres-form").addEventListener("submit", (e) => { e.preventDefault(); save(); });
  $("genres-cancel").addEventListener("click", () => { if (!saving) $("genres-dialog").close(); });
  $("genres-dialog").addEventListener("cancel", (e) => { if (saving) e.preventDefault(); });
  $("genres-dialog").addEventListener("click", (e) => { if (e.target === $("genres-dialog") && !saving) $("genres-dialog").close(); });
}
