import { build } from 'esbuild';
import { expect, test } from '@playwright/test';
import type { ManualOrderPrototype } from './manual-ordering/prototype';

declare global {
  interface Window {
    orderFixture: ManualOrderPrototype;
  }
}

let script: string;

test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents:
        "import { ManualOrderPrototype } from './e2e/manual-ordering/prototype'; window.orderFixture = new ManualOrderPrototype(sessionStorage.getItem('fixture-name'));",
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
  });
  script = result.outputFiles[0].text;
});

for (const { width, language, appearance } of [
  { width: 320, language: 'ar', appearance: 'dark' },
  { width: 390, language: 'en', appearance: 'light' },
]) {
  test(
    'isolated Manual preview supports keyboard and reload at ' + width + 'px',
    async ({ page }) => {
      const name = 'doop-h3k-prototype-' + crypto.randomUUID();
      await page.setViewportSize({ width, height: 750 });
      await page.addInitScript(
        (name) => sessionStorage.setItem('fixture-name', name),
        name,
      );
      await page.route('**/h3k-order-fixture', (route) =>
        route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>body { color-scheme: light dark; font: 1rem system-ui; } button { min-height: 44px; } li { overflow-wrap: anywhere; }</style></head><body></body></html>',
        }),
      );
      async function loadFixture() {
        await page.addScriptTag({ content: script });
        await page.evaluate(
          async ({ language, appearance }) => {
            const ar = language === 'ar';
            document.documentElement.lang = language;
            document.documentElement.dir = ar ? 'rtl' : 'ltr';
            document.documentElement.style.colorScheme = appearance;
            const copy = ar
              ? {
                  sort: 'الترتيب',
                  auto: 'تلقائي',
                  manual: 'يدوي',
                  search: 'البحث',
                  up: 'نقل لأعلى',
                  down: 'نقل لأسفل',
                  lock: 'امسح البحث لإعادة الترتيب.',
                  saved: 'حُفظ الترتيب.',
                }
              : {
                  sort: 'Sort',
                  auto: 'Automatic',
                  manual: 'Manual',
                  search: 'Search',
                  up: 'Move up',
                  down: 'Move down',
                  lock: 'Clear search to move tasks.',
                  saved: 'Order saved.',
                };
            const repository = window.orderFixture;
            let view = await repository.load();
            if (!view.live.pending.length) {
              for (const id of ['Alpha', 'Beta', 'Gamma'])
                await repository.transition(0, id, () => ({
                  id,
                  title: id,
                  priority: 'medium',
                  status: 'pending',
                  dueDate: null,
                  expectedSessions: null,
                  createdAt:
                    '2026-01-01T00:00:00.000Z' as import('../src/app/core/clock/local-date').IsoInstant,
                  updatedAt:
                    '2026-01-01T00:00:00.000Z' as import('../src/app/core/clock/local-date').IsoInstant,
                  completedAt: null,
                  deletedAt: null,
                }));
              view = await repository.load();
            }
            document.body.innerHTML =
              '<label for="sort"></label><select id="sort"><option value="auto"></option><option value="manual"></option></select><label for="query"></label><input id="query" type="search"><p role="status"></p><ol></ol>';
            const sort = document.querySelector<HTMLSelectElement>('#sort')!;
            const query = document.querySelector<HTMLInputElement>('#query')!;
            const list = document.querySelector('ol')!;
            const status = document.querySelector('[role=status]')!;
            sort.labels![0].textContent = copy.sort;
            sort.options[0].textContent = copy.auto;
            sort.options[1].textContent = copy.manual;
            query.labels![0].textContent = copy.search;
            sort.value = sessionStorage.getItem('fixture-sort') ?? 'auto';

            function render(focus?: { id: string; direction: number }) {
              const manual = sort.value === 'manual';
              const base = manual
                ? view.live.pending
                : [...view.live.pending].sort();
              const ids = base.filter((id) =>
                id.toLowerCase().includes(query.value.trim().toLowerCase()),
              );
              list.replaceChildren();
              for (const [index, id] of ids.entries()) {
                const row = document.createElement('li');
                const title = document.createElement('span');
                title.textContent = id;
                title.tabIndex = -1;
                row.append(title);
                let returnFocus: HTMLElement = title;
                if (manual)
                  for (const direction of [-1, 1] as const) {
                    const button = document.createElement('button');
                    button.textContent = direction === -1 ? copy.up : copy.down;
                    button.setAttribute(
                      'aria-label',
                      button.textContent + ' · ' + id,
                    );
                    button.disabled =
                      !!query.value.trim() || !ids[index + direction];
                    button.addEventListener('click', async () => {
                      view = await repository.move(
                        view,
                        'pending',
                        id,
                        direction,
                      );
                      status.textContent =
                        copy.saved +
                        ' ' +
                        new Intl.NumberFormat(language).format(
                          view.live.pending.indexOf(id) + 1,
                        );
                      render({ id, direction });
                    });
                    row.append(button);
                    if (focus?.direction === direction && !button.disabled)
                      returnFocus = button;
                  }
                list.append(row);
                if (focus?.id === id) returnFocus.focus();
              }
            }
            sort.addEventListener('change', () => {
              sessionStorage.setItem('fixture-sort', sort.value);
              status.textContent = '';
              render();
            });
            query.addEventListener('input', () => {
              status.textContent = query.value.trim() ? copy.lock : '';
              render();
            });
            render();
          },
          { language, appearance },
        );
      }

      await page.goto('/h3k-order-fixture');
      await loadFixture();
      const sort = page.getByRole('combobox');
      const list = page.locator('li > span');
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        language === 'ar' ? 'rtl' : 'ltr',
      );
      await expect(list).toHaveText(['Alpha', 'Beta', 'Gamma']);
      await sort.selectOption('manual');
      const beta = page.getByRole('button', {
        name: /^(Move up|نقل لأعلى) · Beta$/,
      });
      await page.getByRole('searchbox').fill('beta');
      await expect(beta).toBeDisabled();
      await expect(page.getByRole('status')).toHaveText(
        /Clear search|امسح البحث/,
      );
      await page.getByRole('searchbox').fill('');
      await beta.press('Enter');
      await expect(list).toHaveText(['Beta', 'Alpha', 'Gamma']);
      await expect(list.first()).toBeFocused();
      await expect(page.getByRole('status')).toContainText(
        /Order saved|حُفظ الترتيب/,
      );
      await sort.selectOption('auto');
      await expect(list).toHaveText(['Alpha', 'Beta', 'Gamma']);
      await sort.selectOption('manual');
      await expect(list).toHaveText(['Beta', 'Alpha', 'Gamma']);
      await page.reload();
      await loadFixture();
      await expect(list).toHaveText(['Beta', 'Alpha', 'Gamma']);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    },
  );
}

test('two real tabs cannot both commit the same ordering revision', async ({
  page,
  context,
}) => {
  const name = 'doop-h3k-prototype-' + crypto.randomUUID();
  const peer = await context.newPage();
  await context.route('**/h3k-order-race', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Disposable ordering race</title>',
    }),
  );
  for (const tab of [page, peer]) {
    await tab.goto('/h3k-order-race');
    await tab.evaluate(
      (value) => sessionStorage.setItem('fixture-name', value),
      name,
    );
    await tab.addScriptTag({ content: script });
  }
  await page.evaluate(async () => {
    for (const id of ['Alpha', 'Beta', 'Gamma'])
      await window.orderFixture.transition(0, id, () => {
        const time =
          '2026-01-01T00:00:00.000Z' as import('../src/app/core/clock/local-date').IsoInstant;
        return {
          id,
          title: id,
          status: 'pending',
          createdAt: time,
          updatedAt: time,
          priority: 'medium',
          dueDate: null,
          expectedSessions: null,
          completedAt: null,
          deletedAt: null,
        };
      });
  });
  const baseline = await page.evaluate(() => window.orderFixture.load());
  expect(await peer.evaluate(() => window.orderFixture.load())).toEqual(
    baseline,
  );
  const tryMove = (tab: typeof page, id: string) =>
    tab.evaluate(
      async ({ baseline, id }) => {
        try {
          await window.orderFixture.move(baseline, 'pending', id, -1);
          return 'committed';
        } catch (error) {
          return error instanceof Error ? error.name : 'unknown';
        }
      },
      { baseline, id },
    );
  expect(
    (await Promise.all([tryMove(page, 'Beta'), tryMove(peer, 'Gamma')])).sort(),
  ).toEqual(['ConstraintError', 'committed']);
  const saved = await page.evaluate(() => window.orderFixture.load());
  expect(saved.revision).toBe(1);
  expect(await peer.evaluate(() => window.orderFixture.load())).toEqual(saved);
});
