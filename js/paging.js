// Blättern über TMDB-Seiten: Seite 1 lesen (total_pages), dann Seiten 2..N gleichzeitig (höchstens `concurrency`).
// Ergebnis in Seitenreihenfolge, also wie beim seriellen Blättern. 429 behandelt request() in tmdb.js.

export const PAGE_CONCURRENCY = 6; // TMDB erlaubt etwa 40 Anfragen/s

/**
 * fetchPage(page) → Promise<data mit total_pages>. stop(data) → true beendet früh: keine neuen Seiten mehr,
 * laufende werden abgewartet (alle Seiten vor der stoppenden sind dann vollständig). Ein Fehler lehnt ab und
 * startet keine weiteren Seiten. → Promise<[data Seite 1, data Seite 2, …]> (ohne nicht geladene Seiten).
 */
export async function fetchAllPages(fetchPage, { concurrency = PAGE_CONCURRENCY, stop = () => false } = {}) {
  const first = await fetchPage(1);
  const pages = [first];
  const total = Math.max(1, Number(first?.total_pages) || 1);
  if (total === 1 || stop(first)) return pages;
  let next = 2;
  let halted = false;
  async function worker() {
    while (!halted && next <= total) {
      const page = next++;
      try {
        pages[page - 1] = await fetchPage(page);
      } catch (err) {
        halted = true;
        throw err;
      }
      if (stop(pages[page - 1])) halted = true;
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, total - 1) }, worker));
  // Bei stop(): nur der lückenlose Anfang zählt (wie seriell bis zur stoppenden Seite).
  const end = pages.findIndex((p) => p === undefined);
  return end === -1 ? pages : pages.slice(0, end);
}
