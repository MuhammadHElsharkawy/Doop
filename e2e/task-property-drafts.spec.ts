import { commitInlineDate } from './task-native';
import { expect, test, type Page } from '@playwright/test';

const name = 'Property draft rehearsal';
const details = (page: Page) => page.locator('app-task-details');
const button = (page: Page, label: string) =>
  details(page).getByRole('button', { name: label, exact: true });
const review = (page: Page, label: string) =>
  details(page).getByRole('region', {
    name: 'Recover draft · ' + label,
    exact: true,
  });

declare global {
  interface Window {
    propertyDraftFault: boolean;
  }
}

async function prepare(page: Page, arabic = false) {
  await page.addInitScript(() => {
    window.propertyDraftFault = false;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (window.propertyDraftFault && this.name === 'tasks')
        throw new DOMException(
          'Injected task write failure',
          'QuotaExceededError',
        );
      return put.call(this, value, key);
    };
  });
  await page.goto('/tasks');
  const add = arabic ? 'إضافة مهمة' : 'Add task';
  await page.getByRole('button', { name: add, exact: true }).click();
  const create = page.getByRole('dialog', { name: add });
  await create.getByLabel(arabic ? 'عنوان المهمة' : 'Task title').fill(name);
  await create
    .getByLabel(arabic ? 'تاريخ الاستحقاق' : 'Due date')
    .fill('2030-03-14');
  await create.getByRole('button', { name: add }).click();
  const item = page.getByRole('link', { name, exact: true });
  const url = await item.getAttribute('href');
  await item.click();
  await expect(details(page).locator('.detail-title')).toHaveText(name);
  return url!;
}

function fault(page: Page) {
  return page.evaluate(() => {
    window.propertyDraftFault = true;
  });
}

test.beforeEach(({ page }) => {
  page.on('dialog', async (dialog) => await dialog.accept());
});

for (const property of [
  { label: 'Due date', staged: 'Not set', saved: 'Due date saved.' },
  { label: 'Priority', staged: 'High', saved: 'Priority saved.' },
  {
    label: 'Expected focus sessions',
    staged: '7',
    saved: 'Expected focus sessions saved.',
  },
] as const) {
  test(
    property.label +
      ' recovers a failed save after refresh and consumes the draft only on Apply',
    async ({ page }) => {
      await prepare(page);
      await fault(page);
      await button(page, 'Edit ' + property.label.toLowerCase()).click();
      if (property.label === 'Due date')
        await button(page, 'Clear due date').click();
      else if (property.label === 'Priority')
        await details(page)
          .getByRole('combobox', { name: 'Priority' })
          .selectOption('high');
      else {
        await details(page)
          .getByRole('textbox', { name: property.label })
          .fill('7');
        await button(page, 'Apply estimate').click();
      }
      await expect(
        details(page).getByRole('alert').filter({ hasText: /save/ }),
      ).toBeVisible();
      await expect(
        details(page).getByText('Draft kept on this device.'),
      ).toBeVisible();
      await page.reload();
      const card = review(page, property.label);
      await expect(
        card.getByText('Uncommitted value · ' + property.staged),
      ).toBeVisible();
      await card.getByRole('button', { name: 'Restore draft' }).press('Enter');
      const control = details(page).getByLabel(property.label, { exact: true });
      await expect(control).toBeFocused();
      await expect(
        details(page).getByText(property.saved, { exact: true }),
      ).toHaveCount(0);
      await control.press('Tab');
      if (property.label === 'Due date') {
        await expect(control).toHaveValue('');
        await expect(details(page).locator('time')).toHaveAttribute(
          'datetime',
          '2030-03-14',
        );
      }
      await button(
        page,
        property.label === 'Expected focus sessions'
          ? 'Apply estimate'
          : 'Apply draft',
      ).click();
      await expect(
        details(page).getByText(property.saved, { exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(card).toHaveCount(0);
      if (property.label === 'Due date')
        await expect(details(page).locator('time')).toHaveCount(0);
      if (property.label === 'Expected focus sessions')
        await expect(
          details(page)
            .getByText('Linked focus sessions', { exact: true })
            .locator('..')
            .locator('dd'),
        ).toHaveText('0');
    },
  );
}

test('a title and three properties coexist across tabs, and discarding one preserves the others', async ({
  page,
  context,
}) => {
  const url = await prepare(page);
  await fault(page);
  await button(page, 'Edit due date').click();
  await commitInlineDate(
    details(page).getByLabel('Due date', { exact: true }),
    '2030-05-20',
  );
  await button(page, 'Edit priority').click();
  await details(page)
    .getByRole('combobox', { name: 'Priority' })
    .selectOption('low');
  await button(page, 'Edit expected focus sessions').click();
  await details(page)
    .getByRole('textbox', { name: 'Expected focus sessions' })
    .fill('0');
  await button(page, 'Edit task title').click();
  await details(page)
    .getByRole('textbox', { name: 'Task title' })
    .fill('Recovered title');
  await expect(
    details(page).getByText('Title draft kept on this device.'),
  ).toBeVisible();
  await expect(
    details(page).getByText('Draft kept on this device.', { exact: true }),
  ).toHaveCount(3);
  await page.close();
  const next = await context.newPage();
  await next.goto(url);
  await expect(
    details(next).getByRole('region', { name: 'Recover title draft' }),
  ).toBeVisible();
  const due = review(next, 'Due date');
  const priority = review(next, 'Priority');
  const estimate = review(next, 'Expected focus sessions');
  await expect(due).toBeVisible();
  await expect(priority).toBeVisible();
  await expect(estimate.getByText('Uncommitted value · 0')).toBeVisible();
  await priority.getByRole('button', { name: 'Discard draft' }).click();
  await expect(button(next, 'Edit priority')).toBeFocused();
  await expect(priority).toHaveCount(0);
  await due.getByRole('button', { name: 'Restore draft' }).click();
  await estimate.getByRole('button', { name: 'Restore draft' }).click();
  await expect(
    details(next).getByRole('textbox', { name: 'Expected focus sessions' }),
  ).toHaveValue('0');
  await button(next, 'Apply estimate').click();
  await expect(
    details(next).getByRole('textbox', { name: 'Expected focus sessions' }),
  ).toHaveAttribute('aria-invalid', 'true');
  await button(next, 'Apply draft').click();
  await expect(details(next).locator('time')).toHaveAttribute(
    'datetime',
    '2030-05-20',
  );
  await expect(
    details(next).getByRole('region', { name: 'Recover title draft' }),
  ).toBeVisible();
});

test('Arabic recovery wraps at narrow widths and returns keyboard focus to the property', async ({
  page,
  isMobile,
}, testInfo) => {
  const size = isMobile ? 320 : 390;
  const appearance = isMobile ? 'dark' : 'light';
  await page.setViewportSize({ width: size, height: 820 });
  await page.addInitScript((appearance) => {
    localStorage.setItem(
      'doop.preferences',
      JSON.stringify({ appearance, language: 'ar' }),
    );
  }, appearance);
  await prepare(page, true);
  await fault(page);
  await button(page, 'تعديل جلسات التركيز المتوقعة').press('Enter');
  await details(page)
    .getByRole('textbox', { name: 'جلسات التركيز المتوقعة' })
    .fill('١٢');
  await expect(
    details(page).getByText('حُفظت المسودة على هذا الجهاز.'),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute(
    'data-appearance',
    appearance,
  );
  await expect(
    details(page).getByRole('region', {
      name: 'استعادة مسودة · جلسات التركيز المتوقعة',
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(size);
  await page.screenshot({ path: testInfo.outputPath('property-review.png') });
  await button(page, 'استعادة المسودة').press('Enter');
  await expect(
    details(page).getByRole('textbox', { name: 'جلسات التركيز المتوقعة' }),
  ).toBeFocused();
});
test('Chromium renderer termination recovers an unfinished estimate checkpoint', async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  test.skip(
    browserName !== 'chromium' || isMobile,
    'Chromium desktop renderer crash fixture',
  );
  const url = await prepare(page);
  await button(page, 'Edit expected focus sessions').click();
  await details(page)
    .getByRole('textbox', { name: 'Expected focus sessions' })
    .fill('9');
  await expect(
    details(page).getByText('Draft kept on this device.', { exact: true }),
  ).toBeVisible();
  const session = await context.newCDPSession(page);
  const crashed = page.waitForEvent('crash');
  void session.send('Page.crash').catch(() => undefined);
  await crashed;
  const reopened = await context.newPage();
  await reopened.goto(url);
  await expect(
    review(reopened, 'Expected focus sessions').getByText(
      /Uncommitted value.*9/,
    ),
  ).toBeVisible();
  await expect(
    details(reopened).getByText('Expected focus sessions saved.', {
      exact: true,
    }),
  ).toHaveCount(0);
});
test('review compares a peer’s committed date and preserves their unrelated priority', async ({
  page,
  context,
}) => {
  const url = await prepare(page);
  await fault(page);
  await button(page, 'Edit due date').click();
  await commitInlineDate(
    details(page).getByLabel('Due date', { exact: true }),
    '2030-07-14',
  );
  await expect(
    details(page).getByText('Draft kept on this device.', { exact: true }),
  ).toBeVisible();

  const peer = await context.newPage();
  await peer.goto(url);
  await expect(review(peer, 'Due date')).toBeVisible();
  await button(peer, 'Edit due date').click();
  await commitInlineDate(
    details(peer).getByLabel('Due date', { exact: true }),
    '2030-08-15',
  );
  await expect(
    details(peer).getByText('Due date saved.', { exact: true }),
  ).toBeVisible();
  await button(peer, 'Edit priority').click();
  await details(peer)
    .getByRole('combobox', { name: 'Priority' })
    .selectOption('high');
  await expect(
    details(peer).getByText('Priority saved.', { exact: true }),
  ).toBeVisible();
  await peer.close();

  await page.reload();
  const card = review(page, 'Due date');
  await expect(card.getByText(/changed since this draft/)).toBeVisible();
  await card.getByRole('button', { name: /restore for review/i }).click();
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-08-15',
  );
  await button(page, 'Apply draft').click();
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-07-14',
  );
  await expect(
    details(page).locator('dd').getByText('High', { exact: true }),
  ).toBeVisible();
});
