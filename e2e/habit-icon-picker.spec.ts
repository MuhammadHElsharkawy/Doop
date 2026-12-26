import { expect, test } from '@playwright/test';
import { overviewActions } from './shell-actions';

test('filters the habit icon catalog, replaces a selection and restores focus on Overview', async ({
  page,
}) => {
  await page.goto('/overview');
  await overviewActions(page).click();
  await page.getByRole('button', { name: 'New Habit' }).click();
  const form = page.getByRole('dialog', { name: 'Create habit' });
  const trigger = form.getByRole('button', { name: /Choose an icon/ });
  const picker = page.getByRole('dialog', { name: 'Choose an icon' });
  const search = picker.getByRole('textbox');
  const category = picker.getByRole('combobox');
  const icons = picker.getByRole('group').getByRole('button');
  await form.getByLabel('Habit name').fill('Drink more water');
  await trigger.press('Enter');
  await expect(icons).toHaveCount(64);
  await expect(picker.getByRole('button', { name: 'Leaf' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await category.selectOption('nutrition');
  await expect(icons).toHaveCount(8);
  await search.fill('water');
  await expect(icons).toHaveCount(1);
  await search.fill('zzzzzz');
  await picker.getByRole('button', { name: 'Clear filters' }).click();
  await expect(search).toBeFocused();
  await expect(icons).toHaveCount(64);
  await search.fill('مُطَالَعَة');
  await expect(icons).toHaveCount(1);
  await category.press('Tab');
  await expect(icons.first()).toBeFocused();
  await page.keyboard.press('Space');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName(/Book/);
  await trigger.click();
  await expect(picker.getByRole('button', { name: 'Book' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await picker.getByRole('button', { name: 'Water', exact: true }).click();
  await expect(trigger).toHaveAccessibleName(/Water/);
  await form.getByRole('button', { name: 'Create Habit' }).click();
  await expect(form).toBeHidden();
  await page.reload();
  await expect(
    page.locator('.overview-habit').filter({ hasText: 'Drink more water' }),
  ).toHaveCount(1);
  await expect(page).toHaveURL(/\/overview$/);
});
