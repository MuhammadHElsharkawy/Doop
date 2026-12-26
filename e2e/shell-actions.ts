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

function moreTaskActions(page: Page, title: string, language = 'en') {
  const label = language === 'ar' ? 'المزيد من الإجراءات' : 'More actions';
  return page.getByRole('button', { name: label + ' · ' + title, exact: true });
}

function rowAction(page: Page, action: string, title: string) {
  return page.getByRole('button', {
    name: action + ' · ' + title,
    exact: true,
  });
}

export async function taskRowAction(
  page: Page,
  action: 'Edit' | 'Delete' | 'تعديل' | 'حذف',
  title: string,
) {
  await page
    .getByRole('link', { name: title, exact: true })
    .waitFor({ state: 'visible' });
  const more = moreTaskActions(
    page,
    title,
    ['تعديل', 'حذف'].includes(action) ? 'ar' : 'en',
  );
  if (
    (await more.isVisible()) &&
    (await more.getAttribute('aria-expanded')) !== 'true'
  ) {
    await more.click();
  }
  return rowAction(page, action, title);
}

export async function taskRowInvoker(
  page: Page,
  action: 'Edit' | 'Delete',
  title: string,
) {
  const more = moreTaskActions(page, title);
  return (await more.isVisible()) ? more : rowAction(page, action, title);
}
