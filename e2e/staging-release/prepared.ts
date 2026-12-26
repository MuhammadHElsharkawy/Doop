import '../legacy-cutover/focus-handoff-entry';

const service = window.doopPrepared;
const focus = window.doopFocusHandoff;
const button = (id: string) =>
  document.querySelector<HTMLButtonElement>('#' + id)!;
const status = document.querySelector('#admission-status')!;
const error = document.querySelector('#migration-error')!;
const input = document.querySelector<HTMLInputElement>('#migration-request')!;
const reconcile = button('settle-focus');
const cancel = button('cancel-migration');
const engage = [
  'request-migration',
  'review-focus',
  'acknowledge',
  'migrate',
  'cancel-migration',
];
let reviewed: { request: string; session: string; owner: string } | undefined;
let busy = false;

function action(id: string, fn: (request: string) => Promise<unknown>) {
  button(id).onclick = async () => {
    if (busy && id !== 'cancel-migration') return;
    error.textContent = '';
    button(id).disabled = true;
    const request = input.value.trim();
    if (id !== 'cancel-migration') busy = true;
    try {
      if (!request) throw new Error('Enter a migration request ID.');
      await fn(request);
    } catch (failure) {
      error.textContent =
        failure instanceof Error ? failure.message : 'Operation refused.';
    } finally {
      if (id !== 'cancel-migration') busy = false;
      button(id).disabled = false;
    }
  };
}

action('setup-client', async () => {
  await focus.enroll(true);
  status.textContent =
    'Disposable workspace enrolled. Join prepared clients in each tab.';
});
action('prepare-client', async () => {
  await service.attach();
  for (const id of engage) button(id).disabled = false;
  status.textContent =
    'Prepared client joined. Review and confirm this tab when asked.';
});
action('request-migration', async (request) => {
  reviewed = undefined;
  reconcile.hidden = true;
  await service.request(request);
});
action('review-focus', async (request) => {
  reviewed = undefined;
  reconcile.hidden = true;
  const result = await service.reviewOwner(request);
  if (result.disposition === 'idle')
    status.textContent = 'Focus is idle. Continue preparation.';
  if (result.disposition === 'committed-receipt' && result.owner) {
    reviewed = { request, session: result.session, owner: result.owner };
    status.textContent =
      'A committed completion was verified. You can reconcile the acknowledgement.';
    reconcile.hidden = false;
  }
});
action('settle-focus', async (request) => {
  if (!reviewed || reviewed.request !== request)
    throw new Error('Review the current Focus evidence first.');
  const evidence = reviewed;
  await focus.recoverCommitted(evidence.session, request, evidence.owner);
  reviewed = undefined;
  reconcile.hidden = true;
  status.textContent =
    'Completion acknowledgement reconciled. Review tab readiness before proceeding.';
});
action('acknowledge', (request) => service.acknowledge(request));
action('migrate', async (request) => {
  await service.prepare(request);
  const notices = window.setInterval(() => {
    if (service.phase === 'blocked')
      status.textContent =
        'Waiting for other tabs. Close them or cancel preparation.';
  }, 100);
  try {
    await service.begin(request);
  } catch (failure) {
    if (service.phase !== 'cancelled') throw failure;
  } finally {
    window.clearInterval(notices);
  }
});
action('cancel-migration', async (request) => {
  reviewed = undefined;
  reconcile.hidden = true;
  if (
    busy &&
    ['prepared', 'waiting', 'blocked', 'migrating', 'staged'].includes(
      service.phase,
    )
  ) {
    service.cancelPending(request);
    status.textContent =
      'Cancellation requested. Waiting for the storage lock to release.';
  } else {
    await service.decline(request);
  }
});
cancel.disabled = true;
