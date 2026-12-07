// Gel-Kacheln auf Meine Liste und Gesehen im Stil der Rückblick-Start-Kachel (js/views/insightsCards.js):
// Poster-Fächer im Duoton für „Was schaue ich heute?“ und der geteilte Balken Filme/Serien der Gesehen-Kachel.
import { duo, tmdbImage } from "./recapFrame.js";

const FAN = 3;

/**
 * Fächer aus bis zu 3 Duoton-Postern der Watchlist (Grundreihenfolge: zuletzt hinzugefügt zuerst) in der Kachel
 * tile (#tonight-btn). Ohne Poster bleibt die Gel-Fläche mit Korn (Klasse no-media). Baut nur bei Änderung neu.
 */
export function tonightFan(tile, items) {
  const fan = tile.querySelector(".tonight-fan");
  const urls = items.map((it) => tmdbImage(it.poster, "w185")).filter(Boolean).slice(0, FAN);
  const sig = urls.join("|");
  if (fan.dataset.sig === sig) return;
  fan.dataset.sig = sig;
  const sync = () => {
    const n = fan.children.length;
    fan.style.setProperty("--n", String(n));
    [...fan.children].forEach((d, i) => d.style.setProperty("--i", String(i)));
    tile.classList.toggle("has-media", n > 0);
    tile.classList.toggle("no-media", n === 0);
  };
  fan.replaceChildren(...urls.map((u) => {
    const d = duo(u, { cls: "tonight-poster-duo", eager: true, onFail: () => { d.remove(); sync(); } });
    return d;
  }));
  sync();
}

/** Geteilter Balken: Anteile Filme/Serien (Minuten); eine Art mit 0 Minuten verschwindet. */
export function splitBar(bar, movieMinutes, showMinutes) {
  const total = movieMinutes + showMinutes;
  const [movie, tv] = bar.children;
  movie.hidden = !(movieMinutes > 0);
  tv.hidden = !(showMinutes > 0);
  movie.style.setProperty("--w", total ? (movieMinutes / total).toFixed(4) : "0");
  tv.style.setProperty("--w", total ? (showMinutes / total).toFixed(4) : "0");
  bar.hidden = !(total > 0);
}
