import { expect, test, type Page } from '@playwright/test';
import type { Preferences } from '../src/app/core/preferences/preferences.service';
import { defaultFocusSettings } from '../src/app/features/focus/domain/focus-settings';
import {
  openSettings,
  overviewActions,
  settingsTrigger,
} from './shell-actions';

const originalSettings = {
  ...defaultFocusSettings,
  weekStartsOn: 1,
  dailyGoal: 9,
  ambientVolume: 34,
};

function workspace(page: Page, preferences?: Preferences) {
  return page.evaluate(
    async ({ preferences, originalSettings }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('doop-development-v6', 6);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const tx = db.transaction(
          'control',
          preferences ? 'readwrite' : 'readonly',
        );
        const done = new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        });
        const control = tx.objectStore('control');
        const saved = (await new Promise((resolve, reject) => {
          const read = control.get('head');
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            const head = read.result;
            if (preferences) {
              head.data.settings = { preferences, workspace: originalSettings };
              control.put(head, 'head');
            }
            resolve(head);
          };
        })) as {
          generation: number;
          revision: number;
          data: {
            settings: {
              preferences: Preferences;
              workspace: typeof originalSettings;
            };
          };
        };
        await done;
        return {
          version: db.version,
          metadata: {
            generation: saved.generation,
            revision: saved.revision,
            preferences: saved.data.settings.preferences,
          },
          settings: saved.data.settings.workspace,
        };
      } finally {
        db.close();
      }
    },
    { preferences, originalSettings },
  );
}

test('renders only Emerald for all saved palettes and writes week start without replacing v6 settings', async ({
  page,
}) => {
  await page.goto('/overview');
  await expect(page.locator('.focus-value')).toHaveText('0 min of 2h');
  const preferences = {
    appearance: 'dark',
    language: 'en',
    theme: 'emerald',
  } as const;
  for (const theme of [
    'emerald',
    'slate',
    'indigo',
    'teal',
    'rose',
    'amber',
  ] as const) {
    await workspace(page, { ...preferences, theme });
    await page.reload();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            JSON.parse(localStorage.getItem('doop.preferences') ?? '{}').theme,
        ),
      )
      .toBe(theme);
    await expect(page.locator('html')).toHaveAttribute(
      'data-appearance',
      'dark',
    );
    await expect(page.locator('[data-theme]')).toHaveCount(0);
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      'rgb(28, 30, 33)',
    );
    await expect(page.locator('nav a[aria-current="page"]')).toHaveCSS(
      'color',
      'rgb(165, 220, 201)',
    );
  }

  const beforeSettingsWrite = await workspace(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await expect(dialog.getByLabel('Week starts')).toHaveValue('1');
  await dialog.getByLabel('Week starts').selectOption('0');
  await expect(
    dialog.getByText('Settings saved.', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await openSettings(page);
  await expect(dialog.getByLabel('Week starts')).toHaveValue('0');
  await expect(dialog.getByLabel('Daily goal in minutes')).toHaveValue('120');
  await expect(dialog.getByLabel('Volume', { exact: true })).toHaveValue('34');
  await expect(dialog.getByRole('radio', { name: 'Dark' })).toBeChecked();
  expect(await workspace(page)).toEqual({
    version: 6,
    metadata: {
      generation: beforeSettingsWrite.metadata.generation,
      revision: beforeSettingsWrite.metadata.revision + 1,
      preferences: { ...preferences, theme: 'amber' },
    },
    settings: { ...originalSettings, weekStartsOn: 0 },
  });
});

for (const language of ['en', 'ar'] as const) {
  for (const appearance of ['light', 'dark'] as const) {
    test(`fits the shared shell and loads local fonts in ${language} ${appearance}`, async ({
      page,
      isMobile,
    }, testInfo) => {
      await page.addInitScript(
        (preferences) => {
          localStorage.setItem('doop.preferences', JSON.stringify(preferences));
        },
        { language, appearance, theme: 'emerald' },
      );
      const arabic = language === 'ar';
      const headingFamily = arabic ? 'Alexandria' : 'Instrument Serif';
      const bodyFamily = arabic ? 'IBM Plex Sans Arabic' : 'DM Sans';
      const sample = arabic ? 'نظرة عامة' : 'Overview';
      const widths = isMobile ? [390, 320] : [768, 1440];
      await page.goto('/overview');
      const nav = page.getByRole('navigation');
      const heading = page.getByRole('main').getByRole('heading', { level: 1 });
      for (const width of widths) {
        await page.setViewportSize({ width, height: isMobile ? 844 : 960 });
        await expect(page.locator('html')).toHaveAttribute(
          'dir',
          arabic ? 'rtl' : 'ltr',
        );
        await expect(heading).toHaveCSS(
          'font-family',
          new RegExp(headingFamily),
        );
        await expect(nav).toHaveCSS('font-family', new RegExp(bodyFamily));
        const [display, body] = await page.evaluate(
          async ({ headingFamily, bodyFamily, sample, arabic }) => {
            const fonts = await Promise.all([
              document.fonts.load(
                `${arabic ? 600 : 400} 40px "${headingFamily}"`,
                sample,
              ),
              document.fonts.load(`400 16px "${bodyFamily}"`, sample),
            ]);
            await document.fonts.ready;
            return fonts.map(
              (family) =>
                family.length > 0 &&
                family.every((font) => font.status === 'loaded'),
            );
          },
          { headingFamily, bodyFamily, sample, arabic },
        );
        expect(display && body).toBe(true);
        await expect(nav.getByRole('link')).toHaveCount(5);
        for (const link of await nav.getByRole('link').all()) {
          const box = await link.boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(44);
          expect(box?.height).toBeGreaterThanOrEqual(44);
        }
        const first =
          (await nav.getByRole('link').first().boundingBox())?.x ?? 0;
        const last = (await nav.getByRole('link').last().boundingBox())?.x ?? 0;
        if (isMobile) {
          expect(arabic ? first > last : first < last).toBe(true);
          await expect(nav.locator('a.is-current')).toHaveCSS(
            'background-color',
            'rgba(0, 0, 0, 0)',
          );
        } else {
          expect(arabic ? first > width / 2 : first < width / 2).toBe(true);
          await expect(nav.locator('a.is-current')).toHaveCSS(
            'border-inline-start-width',
            '2px',
          );
          if (width === 768)
            await expect(
              page.getByRole('button', {
                name: arabic ? 'توسيع الشريط الجانبي' : 'Expand sidebar',
              }),
            ).toBeVisible();
        }
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        ).toBe(true);
        const trigger = overviewActions(page);
        await trigger.press('Enter');
        const panel = page.locator('#overview-create');
        await expect(panel).toBeVisible();
        const box = await panel.boundingBox();
        expect(
          (box?.x ?? -1) >= 0 && (box?.x ?? width) + (box?.width ?? 1) <= width,
        ).toBe(true);
        await page.keyboard.press('Escape');
        await expect(panel).toBeHidden();
        await expect(trigger).toBeFocused();

        const capture =
          process.env['DOOP_CAPTURE_SHELL'] === '1' && width !== 768;
        if (capture)
          await page.screenshot({
            path: testInfo.outputPath(`overview-${width}.png`),
          });
        await openSettings(page, true);
        const settings = page.getByRole('dialog', {
          name: arabic ? 'الإعدادات' : 'Settings',
        });
        const close = settings.getByRole('button', {
          name: arabic ? 'إغلاق' : 'Close',
          exact: true,
        });
        await expect(close).toBeFocused();
        await expect(
          settings.getByRole('heading', { level: 2 }).first(),
        ).toHaveCSS('font-family', new RegExp(headingFamily));
        await expect(
          settings.getByLabel(arabic ? 'بداية الأسبوع' : 'Week starts'),
        ).toHaveValue('6');
        const panelGeometry = await settings.boundingBox();
        expect(panelGeometry?.width).toBeLessThanOrEqual(
          isMobile ? width : 620,
        );
        if (isMobile)
          expect(
            Math.round((panelGeometry?.y ?? -1) + (panelGeometry?.height ?? 0)),
          ).toBe(844);
        if (capture)
          await page.screenshot({
            path: testInfo.outputPath(`settings-${width}.png`),
          });
        await page.keyboard.press('Escape');
        await expect(settings).toBeHidden();
        await expect(settingsTrigger(page)).toBeFocused();
      }
    });
  }
}
