import { expect, test, type Page } from '@playwright/test';
import { habitMessages } from '../src/app/core/localization/habit-messages';
import { openSettings } from './shell-actions';

test.use({ timezoneId: 'America/New_York' });

async function createHabit(
  page: Page,
  name: string,
  language: 'en' | 'ar' = 'en',
) {
  const text = habitMessages[language];
  await page.getByRole('button', { name: text.add }).click();
  const form = page.getByRole('dialog', { name: text.add });
  await form.getByLabel(text.name).fill(name);
  await form.getByLabel(text.start).fill('2026-03-06');
  await form.getByRole('button', { name: text.save }).click();
  await expect(form).toBeHidden();
}

test('opens full-page Details, preserves list context, and corrects the tested DST weekend', async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-09T04:30:00Z'));
  await page.goto('/habits');
  await createHabit(page, 'Read after breakfast');
  await page.getByLabel('Choose date').fill('2026-03-07');
  await page.getByRole('tab', { name: 'All habits' }).click();
  const origin = page.getByRole('link', {
    name: 'Open habit details: Read after breakfast',
  });
  await origin.press('Enter');
  const heading = page.getByRole('heading', { name: 'Read after breakfast' });
  await expect(heading).toBeFocused();
  const url = page.url();
  const day = (date: string) =>
    page.locator('.history-day[data-date="' + date + '"]');
  const streak = (name: string) =>
    page
      .locator('dl div')
      .filter({ has: page.getByText(name, { exact: true }) })
      .locator('dd');
  await expect(day('2026-03-05')).toHaveAttribute(
    'data-state',
    'beforeTracking',
  );
  await expect(day('2026-03-10')).toHaveAttribute('data-state', 'futureDate');
  await day('2026-03-10').click();
  await expect(
    page.getByRole('button', { name: 'Complete', exact: true }),
  ).toHaveCount(0);

  await day('2026-03-07').click();
  await day('2026-03-07').press('ArrowRight');
  await expect(day('2026-03-08')).toBeFocused();
  await page
    .getByRole('button', { name: 'Complete', exact: true })
    .press('Enter');
  await expect(day('2026-03-08')).toHaveAttribute('data-state', 'done');
  await expect(streak('Current streak')).toHaveText('1');
  await day('2026-03-07').click();
  await page
    .getByRole('button', { name: 'Complete', exact: true })
    .press('Enter');
  await expect(streak('Longest streak')).toHaveText('2');

  const peer = await context.newPage();
  await peer.clock.setFixedTime(new Date('2026-03-09T04:30:00Z'));
  await peer.goto(url);
  await expect(
    peer.getByRole('heading', { name: 'Read after breakfast' }),
  ).toBeVisible();
  await expect(
    peer.locator('.history-day[data-date="2026-03-07"]'),
  ).toHaveAttribute('data-state', 'done');
  await page.bringToFront();
  await page
    .getByRole('button', { name: 'Undo completion', exact: true })
    .press('Enter');
  await expect(streak('Longest streak')).toHaveText('1');
  await expect(
    peer.locator('.history-day[data-date="2026-03-07"]'),
  ).toHaveAttribute('data-state', 'incompleteDate');

  await page.getByRole('button', { name: 'Back to Habits' }).press('Enter');
  await expect(origin).toBeFocused();
  await page.getByRole('tab', { name: 'Today', exact: true }).click();
  await expect(page.getByLabel('Choose date')).toHaveValue('2026-03-07');
  await page.goForward();
  await expect(heading).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Choose date')).toHaveValue('2026-03-07');
  await peer.close();
});

test('shows an unavailable direct link and returns to Habits', async ({
  page,
}) => {
  await page.goto('/habits/missing-id');
  await expect(
    page.getByText('This habit is unavailable.', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back to Habits' }).press('Enter');
  await expect(page).toHaveURL(/\/habits$/);
  await expect(
    page.getByRole('heading', { name: 'Habits', exact: true }),
  ).toBeFocused();
});

test('honors persisted week start and handles month and year keyboard navigation', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-31T17:00:00Z'));
  await page.goto('/habits');
  await createHabit(page, 'Year boundary');
  await page.getByRole('tab', { name: 'All habits' }).click();
  await page
    .getByRole('link', { name: 'Open habit details: Year boundary' })
    .press('Enter');
  await expect(page.getByText('December 2026', { exact: true })).toBeVisible();
  await openSettings(page);
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByLabel('Week starts').selectOption('1');
  await expect(
    settings.getByText('Settings saved.', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.month-calendar .weekday').first()).toHaveText(
    'Mon',
  );
  await page.locator('.history-day[data-date="2026-12-31"]').press('PageDown');
  await expect(page.getByText('January 2027', { exact: true })).toBeVisible();
  await expect(
    page.locator('.history-day[data-date="2027-01-31"]'),
  ).toBeFocused();
  await page.getByRole('button', { name: 'Previous month' }).press('Enter');
  await expect(
    page.locator('.history-day[data-date="2026-12-31"]'),
  ).toHaveAttribute('aria-current', 'date');
});

for (const [width, language, appearance] of [
  [320, 'ar', 'dark'],
  [390, 'en', 'light'],
] as const) {
  test(`Habit Details fits ${width}px in ${language} ${appearance}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'chromium-desktop', 'Mobile viewport case');
    await page.setViewportSize({ width, height: 740 });
    await page.clock.setFixedTime(new Date('2026-03-09T14:00:00Z'));
    await page.addInitScript(
      ({ language, appearance }) => {
        localStorage.setItem(
          'doop.preferences',
          JSON.stringify({ language, appearance, theme: 'emerald' }),
        );
      },
      { language, appearance },
    );
    await page.goto('/habits');
    const name = 'Mixed long habit ABC 123 long word repeated for wrapping';
    await createHabit(page, name, language);
    const text = habitMessages[language];
    await page.getByRole('tab', { name: text.library }).click();
    await page
      .getByRole('link', { name: text.openHabitDetails + ': ' + name })
      .press('Enter');
    await expect(page.locator('.month-calendar')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute(
      'dir',
      language === 'ar' ? 'rtl' : 'ltr',
    );
    await expect(page.locator('html')).toHaveAttribute(
      'data-appearance',
      appearance,
    );
    for (const name of [text.archive, text.remove]) {
      const control = page.getByRole('button', { name, exact: true });
      await expect(control).toBeVisible();
      expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
        24,
      );
    }
    const selected = page.locator('.history-day[aria-pressed="true"]');
    await selected.press(language === 'ar' ? 'ArrowRight' : 'ArrowLeft');
    await expect(
      page.locator('.history-day[data-date="2026-03-08"]'),
    ).toBeFocused();
    const viewport = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(viewport.content).toBeLessThanOrEqual(viewport.width);
    const box = await selected.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
    await page.screenshot({ path: info.outputPath('habit-details.png') });
  });
}

test('keeps a pre-archive date editable and closes Details for a deleted habit', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-09T14:00:00Z'));
  await page.goto('/habits');
  await createHabit(page, 'Archived routine');
  await page.getByRole('tab', { name: 'All habits' }).click();
  const action = page.getByRole('button', {
    name: /^Actions.*Archived routine$/,
  });
  const details = page.getByRole('link', {
    name: 'Open habit details: Archived routine',
  });
  await action.press('Enter');
  await page.getByRole('menuitem', { name: /^Archive/ }).press('Enter');
  await expect(details).toBeHidden();
  await page.getByRole('button', { name: /^Archived/ }).press('Enter');
  await details.press('Enter');
  await expect(page).toHaveURL(/\/habits\/[^/]+$/);
  const url = page.url();
  const archived = page.locator('.history-day[data-date="2026-03-09"]');
  await expect(archived).toHaveAttribute('data-state', 'inactiveDate');
  await expect(
    page.getByRole('button', { name: 'Complete', exact: true }),
  ).toHaveCount(0);
  await page.locator('.history-day[data-date="2026-03-08"]').click();
  await page
    .getByRole('button', { name: 'Complete', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('button', { name: 'Undo completion', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back to Habits' }).press('Enter');
  await expect(details).toBeFocused();
  await action.press('Enter');
  await page.getByRole('menuitem', { name: /^Delete/ }).press('Enter');
  const confirmation = page.getByRole('dialog', { name: 'Delete habit?' });
  await confirmation
    .getByRole('button', { name: 'Delete', exact: true })
    .press('Enter');
  await expect(confirmation).toBeHidden();
  await page.goto(url);
  await expect(
    page.getByText('This habit is unavailable.', { exact: false }),
  ).toBeVisible();
});

test('Details lifecycle keeps history, supports immediate Undo and refreshes open peer views', async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-09T14:00:00Z'));
  await page.goto('/habits');
  await createHabit(page, 'Lifecycle routine');
  await page.getByRole('tab', { name: 'All habits' }).click();
  await page
    .getByRole('link', { name: 'Open habit details: Lifecycle routine' })
    .press('Enter');
  await expect(page).toHaveURL(/\/habits\/[^/]+$/);
  const route = page.url();
  const complete = page.getByRole('button', { name: 'Complete', exact: true });
  const previous = page.locator('.history-day[data-date="2026-03-08"]');
  await previous.click();
  await complete.press('Enter');
  await expect(previous).toHaveAttribute('data-state', 'done');

  const peer = await context.newPage();
  await peer.clock.setFixedTime(new Date('2026-03-09T14:00:00Z'));
  await peer.goto(route);
  await expect(
    peer.getByRole('heading', { name: 'Lifecycle routine' }),
  ).toBeVisible();
  await page.bringToFront();
  await page
    .getByRole('button', { name: 'Archive', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('status').getByText('Habit archived.'),
  ).toBeVisible();
  const today = peer.locator('.history-day[data-date="2026-03-09"]');
  await expect(today).toHaveAttribute('data-state', 'inactiveDate');
  await peer.bringToFront();
  await peer
    .getByRole('button', { name: 'Restore', exact: true })
    .press('Enter');
  await expect(
    peer.getByText('Habit restored.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('.history-day[data-date="2026-03-09"]'),
  ).toHaveAttribute('data-state', 'incompleteDate');

  await page.bringToFront();
  const remove = page.getByRole('button', { name: 'Delete', exact: true });
  await remove.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete habit?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(remove).toBeFocused();
  await remove.press('Enter');
  await dialog
    .getByRole('button', { name: 'Delete', exact: true })
    .press('Enter');
  await expect(dialog).toBeHidden();
  await expect(
    peer.getByText('This habit is unavailable.', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Undo deletion' }).press('Enter');
  await expect(page.getByText('Habit deletion undone.')).toBeVisible();
  await expect(page).toHaveURL(route);
  await expect(previous).toHaveAttribute('data-state', 'done');
  await expect(
    peer.getByRole('heading', { name: 'Lifecycle routine' }),
  ).toBeVisible();
  await peer.close();
});
test('keeps a failed delete open for an explicit retry and restores the habit on Undo', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-09T14:00:00Z'));
  await page.goto('/habits');
  await createHabit(page, 'Retry lifecycle');
  await page.getByRole('tab', { name: 'All habits' }).click();
  await page
    .getByRole('link', { name: 'Open habit details: Retry lifecycle' })
    .press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Retry lifecycle' }),
  ).toBeVisible();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (
      value: unknown,
      key?: IDBValidKey,
    ) {
      const record =
        value && typeof value === 'object' && 'value' in value
          ? value.value
          : value;
      if (
        this.name === 'habits' &&
        record &&
        typeof record === 'object' &&
        'deletedAt' in record &&
        record.deletedAt !== null
      ) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException('Test quota failure', 'QuotaExceededError');
      }
      return original.call(this, value, key);
    };
  });
  await page
    .getByRole('button', { name: 'Delete', exact: true })
    .press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete habit?' });
  const confirm = dialog.getByRole('button', { name: 'Delete', exact: true });
  await confirm.press('Enter');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo deletion' })).toHaveCount(
    0,
  );
  await confirm.press('Enter');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Undo deletion' }).press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Retry lifecycle' }),
  ).toBeVisible();
});
