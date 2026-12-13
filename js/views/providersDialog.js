// Dialog „Meine Dienste“ (Button in der Filterzeile der Watchlist): Checkboxen mit Logos der DE-Anbieter von TMDB,
// Dienste von der eigenen Watchlist oben. Speichern → Listenbeschreibung (Freunde bleiben erhalten) + localStorage.
import { state, onMyProvidersChanged } from "../state.js";
import { $, el, toast, safeHttps } from "../ui.js";
import { handleError, readDetailsMeta } from "../actions.js";
import { mergeCatalog, orderCatalog, readCatalogCache, writeCatalogCache } from "../providerPrefs.js";
import {
  myProviderIds, saveMyProviders, resetMyProviders, beginProvidersRead, applyProvidersDescription, retryPendingProviders,
} from "../myProviders.js";

let catalog = null; // [{id, name, logo, prio}] für diese Sitzung
let catalogPromise = null;
let catalogFailed = false;
let saving = false;
let openSeq = 0;

async function loadCatalog() {
  if (catalog) return catalog;
  if (!catalogPromise) {
    catalogPromise = Promise.all([state.client.getWatchProviders("movie"), state.client.getWatchProviders("tv")])
      .then(([movie, tv]) => {
        catalog = mergeCatalog(movie, tv);
        writeCatalogCache(catalog); // leere Liste wird nicht gecacht
        return catalog;
      })
      .finally(() => { catalogPromise = null; });
  }
  return catalogPromise;
}

function option(p, checked) {
  const logo = safeHttps(p.logo);
  return el("label", { class: "provider-option" },
    el("input", { type: "checkbox", value: String(p.id), checked: checked ? "" : null }),
    logo ? el("img", { class: "logo", src: logo, alt: "", loading: "lazy" }) : el("span", { class: "logo logo-empty", "aria-hidden": "true" }),
    el("span", { class: "provider-option-name", text: p.name }));
}

function group(title, list, selected) {
  if (!list.length) return null;
  return el("fieldset", { class: "provider-options" },
    el("legend", { text: title }),
    el("div", { class: "provider-option-grid" }, ...list.map((p) => option(p, selected.has(p.id)))));
}

/** keep: re-render while open – current ticks and focus stay (the catalog can arrive late). */
function renderOptions({ keep = false } = {}) {
  const box = $("providers-options");
  const ticks = new Map();
  let focused = null;
  if (keep) {
    for (const c of box.querySelectorAll("input[type=checkbox]")) ticks.set(Number(c.value), c.checked);
    if (box.contains(document.activeElement) && document.activeElement.matches("input[type=checkbox]")) focused = document.activeElement.value;
  }
  const selected = new Set(myProviderIds());
  for (const [id, on] of ticks) { if (on) selected.add(id); else selected.delete(id); }
  const { onList, others } = orderCatalog(catalog || [], state.items);
  const groups = [group("Auf deiner Liste", onList, selected), group(onList.length ? "Weitere Dienste" : "Dienste", others, selected)].filter(Boolean);
  if (!groups.length) {
    box.replaceChildren(el("p", { class: "hint", text: catalogFailed ? "" : "Dienste werden geladen …" }));
  } else box.replaceChildren(...groups);
  $("providers-status").className = catalogFailed ? "hint error" : "hint";
  $("providers-status").textContent = catalogFailed ? "Die Liste aller Dienste konnte nicht geladen werden. Es stehen nur die Dienste von deiner Liste zur Auswahl." : "";
  $("providers-save").disabled = saving || (!groups.length && !catalogFailed);
  if (focused != null) box.querySelector(`input[value="${CSS.escape(focused)}"]`)?.focus();
}

export async function openProvidersDialog() {
  const seq = ++openSeq;
  saving = false;
  catalogFailed = false;
  $("providers-save").textContent = "Speichern";
  $("providers-cancel").disabled = false;
  if (!catalog) catalog = readCatalogCache(); // synchron vor dem ersten Aufbau: kein späteres Neu-Zeichnen
  renderOptions();
  if (!$("providers-dialog").open) $("providers-dialog").showModal();
  if (catalog) return;
  try {
    await loadCatalog();
  } catch (err) {
    if (err?.status === 401) { $("providers-dialog").close(); handleError(err, "Dienste laden"); return; }
    console.warn("Dienste laden", err);
    catalogFailed = true;
  }
  if (seq === openSeq && $("providers-dialog").open) renderOptions({ keep: true });
}

async function save() {
  if (saving) return;
  const shown = [...$("providers-options").querySelectorAll("input[type=checkbox]")];
  const shownIds = new Set(shown.map((c) => Number(c.value)));
  // Gewählte Dienste, die gerade nicht in der Auswahl stehen (Katalog nicht geladen), bleiben erhalten.
  const keep = myProviderIds().filter((id) => !shownIds.has(id));
  const ids = [...keep, ...shown.filter((c) => c.checked).map((c) => Number(c.value))];
  saving = true;
  $("providers-save").disabled = true;
  $("providers-cancel").disabled = true;
  $("providers-save").textContent = "Wird gespeichert …";
  const sid = state.settings.sessionId;
  const res = await saveMyProviders(ids);
  saving = false;
  if (state.settings.sessionId !== sid) return; // abgemeldet
  $("providers-dialog").close();
  if (res.synced) { toast(ids.length ? "Meine Dienste gespeichert." : "Gespeichert – es gelten alle Dienste."); return; }
  if (res.error?.status === 401) { handleError(res.error, "Meine Dienste speichern"); return; }
  console.warn("Meine Dienste speichern", res.error);
  toast("Nur auf diesem Gerät gespeichert – wird beim nächsten Start zu TMDB übertragen.", "error");
}

function syncButton() {
  const n = myProviderIds().length;
  const btn = $("providers-btn");
  btn.textContent = n ? `Meine Dienste (${n})` : "Meine Dienste";
  btn.setAttribute("aria-label", n ? `Meine Dienste, ${n} gewählt` : "Meine Dienste wählen");
}

/**
 * App start: local selection at once, then the list description if the list exists (never creates it).
 * A selection that could not be saved before (offline) is saved again. onDescription(description): the same read
 * serves other fields of the description (suggestion settings).
 */
export async function initMyProviders({ onDescription = null } = {}) {
  resetMyProviders();
  syncButton();
  const token = beginProvidersRead();
  try {
    const meta = await readDetailsMeta();
    if (meta) applyProvidersDescription(meta.description, token);
    if (meta) onDescription?.(meta.description); // weitere Felder derselben Beschreibung (Vorschläge)
  } catch (err) {
    if (err?.status === 401) { handleError(err, "Meine Dienste laden"); return; }
    console.warn("Meine Dienste laden", err); // lokaler Stand bleibt
  }
  if (token.account !== state.settings.accountId) return;
  const retry = retryPendingProviders();
  if (!retry) return;
  const res = await retry;
  if (!res.synced && res.error?.status === 401) handleError(res.error, "Meine Dienste speichern");
  else if (!res.synced) console.warn("Meine Dienste erneut speichern", res.error); // bleibt pending
}

export function bindProvidersDialog() {
  $("providers-btn").addEventListener("click", openProvidersDialog);
  $("providers-form").addEventListener("submit", (e) => { e.preventDefault(); save(); });
  $("providers-cancel").addEventListener("click", () => { if (!saving) $("providers-dialog").close(); });
  $("providers-dialog").addEventListener("cancel", (e) => { if (saving) e.preventDefault(); });
  $("providers-dialog").addEventListener("click", (e) => { if (e.target === $("providers-dialog") && !saving) $("providers-dialog").close(); });
  onMyProvidersChanged(syncButton);
}
