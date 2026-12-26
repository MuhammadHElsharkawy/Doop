import { backupFixture, inputFile } from './fixtures';
import {
  browserPicker,
  disposableName,
  ProtectedReplaceHarness,
} from './harness';

async function prepareExternalFile(): Promise<void> {
  const button = document.querySelector('button');
  const feedback = document.querySelector('output');
  if (!button || !feedback) throw new Error('Missing test controls');
  const capability = globalThis as typeof globalThis & {
    showSaveFilePicker?: unknown;
  };
  if (
    !globalThis.isSecureContext ||
    typeof capability.showSaveFilePicker !== 'function'
  ) {
    feedback.textContent =
      'External file picker unavailable. No file was written.';
    return;
  }

  const workspace = await ProtectedReplaceHarness.open(disposableName());
  const source = backupFixture('external-safety-source');
  await workspace.edit(
    (await workspace.view()).stamp,
    'tasks',
    source.tasks[0],
  );
  const plan = await workspace.prepare(inputFile());
  feedback.textContent = 'Synthetic snapshot ready.';
  button.disabled = false;
  button.addEventListener('click', () => {
    button.disabled = true;
    feedback.textContent = 'Waiting for a verified file write.';
    // Use the real browser picker directly from this trusted click.
    void workspace
      .verifySafetyFile(plan, browserPicker)
      .then(() => {
        feedback.textContent =
          'External write, close and byte readback verified.';
      })
      .catch((error: unknown) => {
        feedback.textContent =
          error instanceof DOMException && error.name === 'AbortError'
            ? 'File selection canceled. No verified safety file.'
            : 'File write or readback could not be verified.';
      })
      .finally(() => {
        button.disabled = false;
      });
  });
}

void prepareExternalFile().catch(() => {
  const feedback = document.querySelector('output');
  if (feedback)
    feedback.textContent = 'Could not prepare the synthetic snapshot.';
});
