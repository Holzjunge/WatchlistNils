// CSV lesen (kein DOM, kein fetch). Dateiinhalte sind fremde Eingaben: tolerant parsen, nie werfen.

function detectDelimiter(text) {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inQ = !inQ;
    else if (!inQ && (c === "\n" || c === "\r")) break;
    else if (!inQ && c in counts) counts[c]++;
  }
  let best = ",";
  for (const d of [";", "\t"]) if (counts[d] > counts[best]) best = d;
  return best;
}

/** CSV-Text → Zeilen. Trennzeichen (, ; Tab) aus der ersten Zeile, BOM weg, leere Zeilen weg. */
export function parseCsv(text) {
  if (typeof text !== "string") return [];
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!text) return [];
  const delim = detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = "";
  let inQ = false;
  let qStart = -1; // Position des offenen Anführungszeichens
  let qRows = 0;
  let qRow = null;
  const endRow = () => {
    row.push(field);
    field = "";
    if (row.some((f) => f.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
      if (inQ && i === text.length - 1) {
        // Nie geschlossen: danach kommt kein '"' mehr. Zurück und als Zeichen lesen.
        rows.length = qRows;
        row = qRow;
        field = '"';
        inQ = false;
        i = qStart;
      }
    } else if (c === '"' && field === "") {
      inQ = true;
      qStart = i;
      qRows = rows.length;
      qRow = row.slice();
      if (i === text.length - 1) { field = '"'; inQ = false; }
    } else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\r") { if (text[i + 1] === "\n") i++; endRow(); }
    else if (c === "\n") endRow();
    else field += c;
  }
  if (field !== "" || row.length) endRow();
  return rows;
}
