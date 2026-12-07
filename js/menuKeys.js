// Tastatur-Modell der Menüs (js/views/menu.js), ohne DOM: welcher Eintrag bekommt nach einer Taste den Fokus?
// usable[i] = Eintrag i ist sichtbar und nicht gesperrt.

function firstFrom(usable, start, step) {
  const n = usable.length;
  for (let k = 0; k < n; k++) {
    const i = (((start + step * k) % n) + n) % n;
    if (usable[i]) return i;
  }
  return null;
}

/** Ziel im offenen Menü: ArrowDown/ArrowUp (mit Umlauf), Home, End; sonst null. current -1 = keiner. */
export function menuTarget(usable, current, key) {
  if (!usable.length) return null;
  const n = usable.length;
  if (key === "Home") return firstFrom(usable, 0, 1);
  if (key === "End") return firstFrom(usable, n - 1, -1);
  if (key === "ArrowDown") return firstFrom(usable, current < 0 ? 0 : current + 1, 1);
  if (key === "ArrowUp") return firstFrom(usable, current < 0 ? n - 1 : current - 1, -1);
  return null;
}

/** Erster Fokus beim Öffnen: ArrowUp → letzter Eintrag, sonst der markierte (checked) oder der erste nutzbare. */
export function openTarget(usable, key, checked = -1) {
  if (key === "ArrowUp") return firstFrom(usable, usable.length - 1, -1);
  if (checked >= 0 && usable[checked]) return checked;
  return usable.length ? firstFrom(usable, 0, 1) : null;
}
