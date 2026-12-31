import type { Page } from '@playwright/test';

export function settingsTrigger(page: Page) {
  return page.getByRole('button', {
    name: /^(Account|الحساب|Settings|الإعدادات)$/,
  });
}

export async function openSettings(
  page: Page,
  keyboard = false,
): Promise<void> {
  const activate = (button: ReturnType<Page['getByRole']>) =>
    keyboard ? button.press('Enter') : button.click();
  const account = page.getByRole('button', { name: /^(Account|الحساب)$/ });
  if (await account.isVisible()) await activate(account);
  await activate(page.getByRole('button', { name: /^(Settings|الإعدادات)$/ }));
}

export function overviewActions(page: Page) {
  return page.getByRole('button', { name: /^(Quick Actions|إجراءات سريعة)$/ });
}

export async function taskRowAction(
  page: Page,
  action: 'Edit' | 'Delete' | 'تعديل' | 'حذف',
  title: string,
) {
  await page.getByRole('link', { name: title, exact: true }).click();
  const panel = page.locator('app-task-details');
  await panel.getByRole('heading', { name: title, exact: true }).waitFor();
  return panel.getByRole('button', { name: action, exact: true });
}

export async function taskRowInvoker(
  page: Page,
  _action: 'Edit' | 'Delete',
  title: string,
) {
  const link = page.getByRole('link', { name: title, exact: true });
  await link.waitFor({ state: 'visible' });
  return link;
}
