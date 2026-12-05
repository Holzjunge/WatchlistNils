// Gesehen löschen/wiederherstellen für Dialog und Karten: verdrahtet seenRemoveCore mit App-Zustand und Ansichten.
import { createSeenRemover } from "./seenRemoveCore.js";
import { state } from "./state.js";
import { $, toast } from "./ui.js";
import { handleError, pooled, withDetailsList } from "./actions.js";
import { renderSeen, seenUpdated, seenAddedMany } from "./views/seen.js";
import { forgetPending } from "./views/importSave.js";
import { syncDetailToggle } from "./views/detail.js";

const syncSearch = () => state.searchSyncs.forEach((fn) => fn());

const remover = createSeenRemover({
  state, pooled, withDetailsList, forgetPending, handleError, toast,
  render() {
    if (!$("seen-view").hidden) renderSeen();
    syncDetailToggle();
    syncSearch();
  },
  removed() {
    seenUpdated(null); // rendert und feuert seenChanged einmal
    syncDetailToggle();
    syncSearch();
  },
  restored(entries) {
    seenAddedMany(entries); // rendert, lädt Laufzeiten, feuert seenChanged einmal
    syncSearch();
  },
});

/**
 * removeSeen(items, {onProgress(done, total), optimistic = true}) → Promise<{ok, failed, snapshots, error, aborted}>, mit .snapshots sofort.
 * restoreSeen(snapshots, {onProgress}) → Promise<{ok, failed, commentFailed, error, aborted}>.
 * 401 meldet beides selbst (Abmelden); andere Fehler stehen in error, die Meldung macht der Aufrufer.
 */
export const { removeSeen, restoreSeen } = remover;
