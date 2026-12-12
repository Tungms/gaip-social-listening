import type { IncidentCase, WorkflowStateStore } from '../types.ts'

const chains = new WeakMap<object, Map<string, Promise<unknown>>>()

/**
 * Applies `mutate` to the stored case read at the moment of writing, never to a copy read before a
 * slow step (AI drafting, a radar scan, a webhook call). Without this, saving the result of a slow
 * step wrote the whole old copy back and undid status or person-in-charge edits made meanwhile.
 *
 * Calls for the same case run one after another inside this process. Hosts that run several
 * instances against one Firestore or BigQuery store still have a window of one read-write pair.
 *
 * @returns the saved case, or `undefined` when the case no longer exists (it is not re-created).
 */
export async function updateCaseAtomically(
  workflow: WorkflowStateStore,
  caseId: string,
  mutate: (fresh: IncidentCase) => IncidentCase | Promise<IncidentCase>,
): Promise<IncidentCase | undefined> {
  let perStore = chains.get(workflow)
  if (!perStore) {
    perStore = new Map()
    chains.set(workflow, perStore)
  }
  const previous = perStore.get(caseId) ?? Promise.resolve()
  const run = previous
    .catch(() => undefined)
    .then(async (): Promise<IncidentCase | undefined> => {
      const fresh = await workflow.getCase(caseId)
      if (!fresh) return undefined
      const next = await mutate(fresh)
      return workflow.upsertCase(next)
    })
  perStore.set(caseId, run)
  try {
    return await run
  } finally {
    if (perStore.get(caseId) === run) perStore.delete(caseId)
  }
}
