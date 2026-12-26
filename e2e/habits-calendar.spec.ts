import { expect, test } from '@playwright/test';
import { openSettings } from './shell-actions';

test.use({ timezoneId: 'Africa/Cairo' });

test('tracks the selected civil date, refreshes a peer, and keeps future dates read only', async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-08T22:30:00Z'));
  await page.goto('/habits');
  const picker = page.getByLabel('Choose date');
  await expect(picker).toHaveValue('2026-03-09');
  await page.getByRole('button', { name: 'Add habit' }).click();
  const form = page.getByRole('dialog', { name: 'Create habit' });
  await form.getByLabel('Habit name').fill('Calendar habit');
  await form.locator('summary').click();
  await form.getByLabel('Start date').fill('2026-03-08');
  await form.getByRole('button', { name: 'Create Habit' }).click();
  await expect(form).toBeHidden();

  const peer = await context.newPage();
  await peer.clock.setFixedTime(new Date('2026-03-08T22:30:00Z'));
  await peer.goto('/habits');
  await peer.getByLabel('Choose date').fill('2026-03-08');
  await page.bringToFront();
  await picker.fill('2026-03-08');
  const chosen = page.locator('[data-date="2026-03-08"]');
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  const complete = page.getByRole('button', {
    name: /^Complete.*Calendar habit$/,
  });
  const undo = page.getByRole('button', {
    name: /^Undo completion.*Calendar habit$/,
  });
  await expect(
    peer.getByRole('button', { name: /^Complete.*Calendar habit$/ }),
  ).toBeVisible();
  await complete.press('Enter');
  await expect(undo).toBeFocused();
  await expect(chosen).toHaveAttribute('data-state', 'allDone');
  await expect(
    peer.getByRole('button', { name: /^Undo completion.*Calendar habit$/ }),
  ).toBeVisible();
  await peer.goto('/progress');
  const progressCount = peer
    .getByRole('region', { name: 'Habits', exact: true })
    .locator('dt')
    .filter({ hasText: 'Completed scheduled occurrences' })
    .locator('..')
    .locator('dd');
  await expect(progressCount).toHaveText('1');
  await page.bringToFront();
  await undo.press('Enter');
  await expect(progressCount).toHaveText('0');
  await expect(complete).toBeFocused();
  await expect(chosen).toHaveAttribute('data-state', 'incomplete');

  await picker.fill('2026-03-10');
  await expect(page.getByText('Future dates are view only.')).toBeVisible();
  await expect(
    page
      .getByRole('tabpanel', { name: 'Today' })
      .getByText('Calendar habit', { exact: true }),
  ).toBeVisible();
  await expect(complete).toHaveCount(0);
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(picker).toHaveValue('2026-03-09');
  const strip = page.getByRole('group', { name: 'Habit dates' });
  await strip.getByRole('button').first().press('ArrowRight');
  await expect(strip.getByRole('button').nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(picker).toHaveValue('2026-03-08');
});

test('regroups the strip after changing the persisted week start', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-09T10:00:00Z'));
  await page.goto('/habits');
  const dates = page.locator('.date-strip button');
  await expect(dates.first()).toHaveAttribute('data-date', '2026-03-07');
  await openSettings(page);
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByLabel('Week starts').selectOption('1');
  await expect(
    settings.getByText('Settings saved.', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dates.first()).toHaveAttribute('data-date', '2026-03-09');
  await expect(dates.first()).toHaveAttribute('aria-current', 'date');
  await page.reload();
  await expect(dates.first()).toHaveAttribute('data-date', '2026-03-09');
});

for (const [width, language, appearance] of [
  [320, 'ar', 'dark'],
  [390, 'en', 'light'],
] as const) {
  test(`fits the date strip and mirrors keyboard navigation at ${width}px in ${language} ${appearance}`, async ({
    page,
  }, info) => {
    test.skip(
      info.project.name === 'chromium-desktop',
      'Mobile viewport matrix',
    );
    await page.setViewportSize({ width, height: 740 });
    await page.addInitScript(
      ({ language, appearance }) => {
        localStorage.setItem(
          'doop.preferences',
          JSON.stringify({ language, appearance, theme: 'emerald' }),
        );
      },
      { language, appearance },
    );
    await page.clock.setFixedTime(new Date('2026-03-09T10:00:00Z'));
    await page.goto('/habits');
    const selectedDate = page.getByRole('tabpanel').locator('time.page-date');
    await expect(page.locator('html')).toHaveAttribute(
      'dir',
      language === 'ar' ? 'rtl' : 'ltr',
    );
    await expect(page.locator('html')).toHaveAttribute(
      'data-appearance',
      appearance,
    );
    const buttons = page.locator('.date-strip button');
    await expect(buttons).toHaveCount(7);
    await buttons.first().press(language === 'ar' ? 'ArrowLeft' : 'ArrowRight');
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(selectedDate).toHaveAttribute('datetime', '2026-03-08');
    await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(buttons.nth(2)).toHaveAttribute('aria-current', 'date');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    for (const button of await buttons.all()) {
      const box = await button.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
    }
    await page.screenshot({ path: info.outputPath('habits-date-strip.png') });
  });
}

test('bridges only a rest day between completed dates in the displayed week', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-12T10:00:00Z'));
  await page.goto('/habits');
  const picker = page.getByLabel('Choose date');
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(picker).toHaveValue('2026-03-05');
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(picker).toHaveValue('2026-03-12');

  await page.getByRole('button', { name: 'Add habit' }).click();
  const form = page.getByRole('dialog', { name: 'Create habit' });
  await form.getByLabel('Habit name').fill('Weekday practice');
  await form.locator('summary').click();
  await form.getByLabel('Start date').fill('2026-03-09');
  await form.getByRole('radio', { name: 'Custom' }).check();
  await form.getByRole('radio', { name: 'Selected weekdays' }).check();
  for (const day of ['Monday', 'Wednesday']) {
    await form.getByRole('checkbox', { name: day }).check();
  }
  await form.getByRole('button', { name: 'Create Habit' }).click();
  await expect(form).toBeHidden();

  const monday = page.locator('[data-date="2026-03-09"]');
  const tuesday = page.locator('[data-date="2026-03-10"]');
  const wednesday = page.locator('[data-date="2026-03-11"]');
  const complete = page.getByRole('button', {
    name: /^Complete.*Weekday practice$/,
  });
  const undo = page.getByRole('button', {
    name: /^Undo completion.*Weekday practice$/,
  });

  await monday.click();
  await complete.click();
  await expect(monday).toHaveAttribute('data-state', 'allDone');
  await expect(monday).not.toHaveClass(/joined/);
  await tuesday.click();
  await expect(tuesday).toHaveAttribute('data-state', 'rest');
  await expect(page.getByText('Nothing scheduled on this date.')).toBeVisible();
  await expect(complete).toHaveCount(0);
  await wednesday.click();
  await complete.click();
  await expect(wednesday).toHaveAttribute('data-state', 'allDone');
  await expect(monday).toHaveClass(/joined/);
  await expect(tuesday).toHaveClass(/joined/);
  await undo.click();
  await expect(wednesday).toHaveAttribute('data-state', 'incomplete');
  await expect(monday).not.toHaveClass(/joined/);
});
