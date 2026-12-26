import { inspect, openExisting, requireFixtureOrigin } from './browser-entry';
import { verifyV6 } from './v6-compatibility';
import {
  toIsoInstant,
  type IsoInstant,
} from '../../src/app/core/clock/local-date';
import {
  assertValidBackup,
  encodeBackup,
  validateBackupOutput,
} from '../../src/app/core/persistence/backup';

requireFixtureOrigin('/__fallback');
const status = document.querySelector<HTMLElement>('#fallback-status')!;
const retry = document.querySelector<HTMLButtonElement>('#retry-storage')!;
const summary = document.querySelector<HTMLElement>('#workspace-summary')!;
const exportButton =
  document.querySelector<HTMLButtonElement>('#export-recovery')!;

async function openFallback() {
  retry.disabled = true;
  exportButton.disabled = true;
  summary.textContent = '';
  status.textContent = 'Checking workspace storage.';
  const db = await openExisting();
  try {
    const result = await verifyV6(db, (tx) => inspect(tx, true));
    status.textContent = 'Verified v6 workspace. Recovery is read-only.';
    exportButton.disabled = false;
    summary.textContent = [...result.image.rows]
      .map(([store, rows]) => store + ' ' + rows.length)
      .join(', ');
    return result;
  } finally {
    db.close();
  }
}

const recover = async () => {
  try {
    const result = await openFallback();
    return result;
  } catch (error) {
    status.textContent =
      'Workspace could not be verified. Keep this browser profile and contact support before making changes.';
    throw error;
  } finally {
    retry.disabled = false;
  }
};

async function exportRecovery(exportedAt: IsoInstant): Promise<Blob> {
  const { workspace, image } = await recover();
  const rows = new Map(image.rows);
  const backup = {
    format: 'doop-backup',
    version: 2,
    exportedAt,
    tasks: rows.get('tasks'),
    habits: rows.get('habits'),
    schedules: rows.get('schedules'),
    completions: rows.get('completions'),
    sessions: rows.get('sessions'),
    settings: {
      preferences: workspace.preferences,
      workspace: rows.get('settings')?.[0] ?? null,
    },
  };
  assertValidBackup(backup);
  return validateBackupOutput(
    new Blob([encodeBackup(backup)], { type: 'application/json' }),
  );
}

declare global {
  interface Window {
    doopFallbackOpen: typeof recover;
    doopFallbackBackup: typeof exportRecovery;
  }
}

window.doopFallbackOpen = recover;
window.doopFallbackBackup = exportRecovery;
exportButton.addEventListener('click', () => {
  void exportRecovery(toIsoInstant(new Date()))
    .then((file) => {
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'doop-recovery-v2.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent =
        'Verified v2 portable copy requested. Local timer state and receipts stay in this profile.';
    })
    .catch(() => {
      status.textContent =
        'Portable copy unavailable. Original workspace unchanged.';
    });
});
retry.addEventListener('click', () => void recover().catch(() => undefined));
void recover().catch(() => undefined);
