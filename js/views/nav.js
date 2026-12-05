// Reiter-Navigation: Meine Liste · Gesehen · Vorschläge · Freunde (die Suche legt sich darüber).
import { state, hooks } from "../state.js";
import { $ } from "../ui.js";
import { leaveSelection } from "./selection.js";

const VIEWS = ["list", "seen", "suggest", "friends", "search"];

export function showView(name) {
  leaveSelection({ focus: false }); // Reiter/Suche gewechselt: Auswahl-Modus beenden
  if (name !== "search") state.view = name;
  for (const v of VIEWS) $(`${v}-view`).hidden = v !== name;
  for (const tab of document.querySelectorAll("#tabs [data-view]")) {
    if (tab.dataset.view === name) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  if (name === "list") hooks.renderList();
  else if (name === "seen") hooks.renderSeen();
  else if (name === "suggest") hooks.renderSuggest();
  else if (name === "friends") { hooks.renderProfile(); hooks.renderFriends(); }
}
