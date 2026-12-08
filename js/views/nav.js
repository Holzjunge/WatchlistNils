// Reiter-Navigation: Meine Liste · Gesehen · Vorschläge · Freunde (die Suche legt sich darüber).
import { state, hooks } from "../state.js";
import { $, el } from "../ui.js";
import { icon } from "../icons.js";
import { leaveSelection } from "./selection.js";

const VIEWS = ["list", "seen", "suggest", "friends", "search"];

const TAB_ICONS = { list: "list", seen: "eye", suggest: "sparkle", friends: "users" };
const TAB_SHORT = { list: "Liste" }; // Handy: kurzes Wort unter dem Icon, der volle Name bleibt der Name des Reiters

/** Reiter einmalig aufbauen: Icon (nur Handy sichtbar) über dem Wort; Text aus index.html, kein innerHTML. */
export function setupTabs() {
  for (const tab of document.querySelectorAll("#tabs [data-view]")) {
    if (tab.querySelector(":scope > svg.icon")) continue;
    const name = tab.textContent.trim();
    const short = TAB_SHORT[tab.dataset.view];
    if (short) tab.setAttribute("aria-label", name);
    tab.replaceChildren(icon(TAB_ICONS[tab.dataset.view], "tab-icon"),
      el("span", { class: "tab-word" }, el("span", { class: short ? "tab-long" : null, text: name }),
        short ? el("span", { class: "tab-short", text: short }) : null));
  }
}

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
