// Dialog „Meine Dienste“ (Button in der Filterzeile der Watchlist): Checkboxen mit Logos der DE-Anbieter von TMDB,
// Dienste von der eigenen Watchlist oben. Speichern → Listenbeschreibung (Freunde bleiben erhalten) + localStorage.
import { state, onMyProvidersChanged } from "../state.js";
import { $, el, toast, safeHttps } from "../ui.js";
import { handleError, findDetailsList } from "../actions.js";
import { mergeCatalog, orderCatalog, readCatalogCache, writeCatalogCache } from "../providerPrefs.js";
import { myProviderIds, saveMyProviders, resetMyProviders } from "../myProviders.js";
import { loadFriends } from "./share.js";

let catalog = null; // [{id, name, logo, prio}] für diese Sitzung
let catalogPromise = null;
let catalogFailed = false;
let saving = false;
let openSeq = 0;

async function loadCatalog() {
  if (catalog) return catalog;
  const cached = readCatalogCache();
  if (cached) { catalog = cached; return catalog; }
  if (!catalogPromise) {
    catalogPromise = Promise.all([state.client.getWatchProviders("movie"), state.client.getWatchProviders("tv")])
      .then(([movie, tv]) => {
        catalog = mergeCatalog(movie, tv);
        writeCatalogCache(catalog);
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

function renderOptions() {
  const selected = new Set(myProviderIds());
  const { onList, others } = orderCatalog(catalog || [], state.items);
  const groups = [group("Auf deiner Liste", onList, selected), group(onList.length ? "Weitere Dienste" : "Dienste", others, selected)].filter(Boolean);
  const box = $("providers-options");
  if (!groups.length) {
    box.replaceChildren(el("p", { class: "hint", text: catalogFailed ? "" : "Dienste werden geladen …" }));
  } else box.replaceChildren(...groups);
  $("providers-status").className = catalogFailed ? "hint error" : "hint";
  $("providers-status").textContent = catalogFailed ? "Die Liste aller Dienste konnte nicht geladen werden. Es stehen nur die Dienste von deiner Liste zur Auswahl." : "";
  $("providers-save").disabled = saving || (!groups.length && !catalogFailed);
}

export async function openProvidersDialog() {
  const seq = ++openSeq;
  saving = false;
  catalogFailed = false;
  $("providers-save").textContent = "Speichern";
  $("providers-cancel").disabled = false;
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
  if (seq === openSeq && $("providers-dialog").open) renderOptions();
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
  toast("Nur auf diesem Gerät gespeichert – TMDB war nicht erreichbar.", "error");
}

function syncButton() {
  const n = myProviderIds().length;
  const btn = $("providers-btn");
  btn.textContent = n ? `Meine Dienste (${n})` : "Meine Dienste";
  btn.setAttribute("aria-label", n ? `Meine Dienste, ${n} gewählt` : "Meine Dienste wählen");
}

/** App start: local selection at once, then the list description (shared with the friend list) if the list exists. */
export async function initMyProviders() {
  resetMyProviders();
  syncButton();
  try {
    if (await findDetailsList()) await loadFriends();
  } catch (err) {
    if (err?.status === 401) { handleError(err, "Meine Dienste laden"); return; }
    console.warn("Meine Dienste laden", err); // lokaler Stand bleibt
  }
}

export function bindProvidersDialog() {
  $("providers-btn").addEventListener("click", openProvidersDialog);
  $("providers-form").addEventListener("submit", (e) => { e.preventDefault(); save(); });
  $("providers-cancel").addEventListener("click", () => { if (!saving) $("providers-dialog").close(); });
  $("providers-dialog").addEventListener("cancel", (e) => { if (saving) e.preventDefault(); });
  onMyProvidersChanged(syncButton);
}
