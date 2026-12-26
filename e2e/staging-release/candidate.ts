import { requireFixtureOrigin } from '../legacy-cutover/browser-entry';
import { PreparedCutover } from '../legacy-cutover/prepared-cutover';
import { focusControls } from '../compatible-service/focus-controls';
import { load, type Snapshot } from '../compatible-service/workspace';

requireFixtureOrigin('/candidate/h8f.1/');
const authority = new PreparedCutover(async () => {
  throw new Error('This candidate entry opens committed workspaces only.');
});
const status = document.querySelector('#candidate-status')!;
const error = document.querySelector('#candidate-error')!;
const retry = document.querySelector<HTMLButtonElement>('#candidate-check')!;
const probe = document.querySelector<HTMLButtonElement>('#candidate-probe')!;
const request = new URL(location.href).searchParams.get('request');
let snapshot: Snapshot | undefined;
const focus = request
  ? focusControls(request, {
      source: () =>
        snapshot && { head: snapshot.head, tasks: snapshot.model.base.tasks },
      saved: () => {
        void check();
      },
    })
  : undefined;
async function check() {
  probe.disabled = true;
  retry.disabled = true;
  error.textContent = '';
  status.textContent = 'Checking committed workspace.';
  try {
    if (!request)
      throw new Error(
        'Open the candidate with the verified migration request ID.',
      );
    await authority.verify(request);
    snapshot = await load(request);
    focus?.mount(document.querySelector<HTMLElement>('#candidate-focus')!);
    status.textContent = 'Committed version 6 workspace verified.';
    probe.disabled = false;
  } catch {
    snapshot = undefined;
    document.querySelector('#candidate-focus')?.replaceChildren();
    status.textContent = 'Workspace unavailable.';
    error.textContent =
      'This workspace does not have compatible committed migration evidence.';
  } finally {
    retry.disabled = false;
  }
}
probe.onclick = async () => {
  probe.disabled = true;
  try {
    await authority.writerProbe();
    status.textContent = 'Staging receipt committed.';
  } catch {
    status.textContent = 'Workspace authority changed.';
    error.textContent =
      'No staging receipt was written. Check workspace compatibility again.';
  }
};
retry.onclick = check;
void check();
