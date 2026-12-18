// Dialog „Impressum & Datenschutz“ (v15.2): erreichbar über das Konto-Menü und unten auf dem Einrichtungsbildschirm,
// also auch ohne Anmeldung. Inhalt aus js/legal.js (reine Daten), hier nur textContent und el(), nie innerHTML.
// Links per setAttribute; externe Seiten öffnen in einem neuen Tab mit rel="noopener noreferrer".
// Esc und Klick auf den Hintergrund schließen (nicht: Text markieren und außerhalb loslassen); danach geht der
// Fokus zurück an den Auslöser.
import { IMPRESSUM, USAGE_URL } from "../config.js";
import { legalModel, privacySections } from "../legal.js";
import { $, el } from "../ui.js";

let opener = null; // Element, das vor dem Öffnen den Fokus hatte

function extLink(href, text) {
  const a = el("a", { class: "legal-link", text });
  a.setAttribute("href", href);
  a.setAttribute("target", "_blank");
  a.setAttribute("rel", "noopener noreferrer");
  return a;
}

function impressumSection(m) {
  const lines = el("div", { class: "legal-address" }, ...m.lines.map((t) => el("p", { text: t })));
  const section = el("section", { class: "legal-section", "aria-labelledby": "legal-impressum" },
    el("h3", { id: "legal-impressum", text: "Impressum" }),
    el("h4", { text: "Angaben gemäß § 5 DDG" }),
    lines);
  if (m.email) {
    const mail = m.mailto ? el("a", { class: "legal-link", text: m.email }) : el("span", { text: m.email });
    if (m.mailto) mail.setAttribute("href", m.mailto);
    section.append(el("p", { class: "legal-mail" }, "E-Mail: ", mail));
  }
  return section;
}

function privacySection(m) {
  const section = el("section", { class: "legal-section", "aria-labelledby": "legal-privacy" },
    el("h3", { id: "legal-privacy", text: "Datenschutz" }));
  for (const s of privacySections(m)) {
    const block = el("div", { class: "legal-block", "data-part": s.id }, el("h4", { text: s.title }));
    for (const p of s.paras) {
      block.append(typeof p === "string" ? el("p", { text: p }) : el("p", { class: "legal-more" }, extLink(p.href, p.text)));
    }
    section.append(block);
  }
  return section;
}

/** Inhalt neu aufbauen (die Angaben sind fest, daher genügt einmal beim Start). */
export function renderLegal(impressum = IMPRESSUM, usageUrl = USAGE_URL) {
  const m = legalModel(impressum, { usageUrl });
  const parts = [];
  if (m.showImpressum) parts.push(impressumSection(m));
  parts.push(privacySection(m));
  $("legal-content").replaceChildren(...parts);
}

export function openLegal() {
  const dialog = $("legal-dialog");
  if (dialog.open) return;
  opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  dialog.showModal();
  dialog.scrollTop = 0;
  $("legal-title").focus();
}

export function bindLegal() {
  renderLegal();
  const dialog = $("legal-dialog");
  $("account-legal").addEventListener("click", openLegal);
  $("setup-legal").addEventListener("click", openLegal);
  $("legal-close").addEventListener("click", () => dialog.close());
  // Hintergrund: nur wenn auch der Druck dort begann (Text markieren und außerhalb loslassen schließt nicht).
  let downOnBackdrop = false;
  dialog.addEventListener("pointerdown", (e) => { downOnBackdrop = e.target === dialog; });
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog && downOnBackdrop) dialog.close();
    downOnBackdrop = false;
  });
  dialog.addEventListener("close", () => {
    const back = opener;
    opener = null;
    // Nur zurück, wenn der Auslöser noch sichtbar ist (z. B. nicht nach einem Wechsel zur Einrichtung).
    if (back?.isConnected && back.getClientRects().length) back.focus();
  });
}
