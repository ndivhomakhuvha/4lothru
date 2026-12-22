import type { EvidenceRun } from "@4lothru/guide-schema";
import { deleteEvidenceRun, saveEvidenceRun } from "./evidence";
import { deleteSharedEvidenceRun, updateSharedEvidenceRun } from "./shared-evidence";
import { persistEvidenceRun, removeEvidenceRunFromRepo } from "./repo";

/** Saves a renamed run in local evidence and updates its shared file when present. */
export async function renameEvidenceRun(run: EvidenceRun, title: string): Promise<EvidenceRun> {
  const trimmed = title.trim();
  const updated: EvidenceRun = {
    ...run,
    title: trimmed.length > 0 ? trimmed : undefined,
  };
  await saveEvidenceRun(updated);
  await updateSharedEvidenceRun(updated);
  await persistEvidenceRun(updated, { force: true }).catch(() => undefined);
  window.dispatchEvent(new Event("4lothru:evidence-updated"));
  return updated;
}

/** Deletes a run from local evidence and removes its shared file when present. */
export async function removeEvidenceRun(run: EvidenceRun): Promise<void> {
  await deleteEvidenceRun(run.id);
  await deleteSharedEvidenceRun(run);
  await removeEvidenceRunFromRepo(run).catch(() => undefined);
  window.dispatchEvent(new Event("4lothru:evidence-updated"));
}
