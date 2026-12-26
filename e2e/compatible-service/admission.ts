import { wrap } from 'idb';
import type { Head, Receipt, Witness } from '../portable-v3/candidate-layout';

export const continuationKey = 'receipt:h8g-service-head';
export const cutoverKey = (request: string) => 'receipt:cutover:' + request;
export const authorityData = (head: Head): Witness => ({
  incarnation: head.incarnation,
  generation: head.generation,
  revision: head.revision,
});
function continuedIntent(request: string, root: number, head: Head) {
  return JSON.stringify({ request, root, workspace: head.data.workspace });
}
export function continuation(
  request: string,
  root: number,
  head: Head,
): Receipt {
  return {
    intent: continuedIntent(request, root, head),
    witness: authorityData(head),
  };
}
export const sameAuthority = (a: Witness, b: Witness) =>
  a.incarnation === b.incarnation &&
  a.generation === b.generation &&
  a.revision === b.revision;

export async function serviceRoot(
  tx: IDBTransaction,
  request: string,
  head: Head,
) {
  const store = tx.objectStore('deviceLocal');
  const seal = (await wrap(store.get(cutoverKey(request)))) as
    Receipt | undefined;
  const original =
    seal &&
    (JSON.parse(seal.intent) as {
      request: string;
      workspace: Head['data']['workspace'];
    });
  const current = head.data.workspace;
  if (
    !original ||
    !seal ||
    original.request !== request ||
    seal.witness?.incarnation !== head.incarnation ||
    seal.witness?.generation !== head.generation ||
    !Number.isSafeInteger(seal.witness.revision) ||
    seal.witness.revision < 1 ||
    seal.witness.revision > head.revision ||
    original.workspace?.lineageId !== current.lineageId ||
    original.workspace.sourceRevision +
      head.revision -
      seal.witness.revision !==
      current.sourceRevision
  )
    throw new Error('Committed admission receipt or authority differs.');
  if (seal.witness.revision === head.revision) {
    if (seal.intent !== JSON.stringify({ request, workspace: current }))
      throw new Error('Committed admission receipt or authority differs.');
  } else {
    const tail = (await wrap(store.get(continuationKey))) as
      Receipt | undefined;
    if (
      !tail?.witness ||
      !sameAuthority(head, tail.witness) ||
      tail.intent !== continuedIntent(request, seal.witness.revision, head) ||
      original.workspace.snapshotId === current.snapshotId
    )
      throw new Error('Compatible service continuation is missing or stale.');
  }
  return seal.witness.revision;
}
