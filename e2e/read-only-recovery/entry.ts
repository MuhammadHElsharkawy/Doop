import { maxBackupBytes } from '../../src/app/core/persistence/backup';
import { inspectStage, stageLegacy, verifiedCopy } from './stage';
import { scanLegacy } from './legacy-reader';
import { openMixed, verifiedMixedCopy } from './mixed-contract';
import { fixtureResults } from './mixed-fixture';

const place = document.querySelector<HTMLOutputElement>('output')!;
const input = document.querySelector<HTMLInputElement>('input')!;

async function readFile(file: File) {
  input.disabled = true;
  place.textContent =
    file.size > maxBackupBytes
      ? 'File exceeds normal import limits. Validating in isolated recovery.'
      : 'Validating backup in isolated recovery.';
  try {
    const name = 'doop-h7c-' + crypto.randomUUID();
    const head = await stageLegacy(file, name);
    place.textContent =
      'Verified ' +
      head.rows +
      ' records. Recovery is read-only. Original workspace unchanged.';
    return name;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error';
    place.textContent =
      'Recovery incomplete (' + reason + '). Original workspace unchanged.';
    throw error;
  } finally {
    input.disabled = false;
  }
}

input.addEventListener('change', () => {
  const file = input.files?.[0];
  if (file) void readFile(file).catch(() => undefined);
});

declare global {
  interface Window {
    doopRecovery: {
      readFile: typeof readFile;
      inspectStage: typeof inspectStage;
      stageLegacy: typeof stageLegacy;
      verifiedCopy: typeof verifiedCopy;
      scanLegacy: typeof scanLegacy;
      openMixed: typeof openMixed;
      verifiedMixedCopy: typeof verifiedMixedCopy;
      fixtureResults: typeof fixtureResults;
    };
  }
}

window.doopRecovery = {
  readFile,
  inspectStage,
  stageLegacy,
  verifiedCopy,
  scanLegacy,
  openMixed,
  verifiedMixedCopy,
  fixtureResults,
};
