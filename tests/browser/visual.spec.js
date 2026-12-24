import { test, expect, freeze, advance, variants } from './harness.js';

test.beforeEach(async ({ page }) => freeze(page));

async function capture(page, name, frames = 1) {
  await advance(page, frames);
  await expect(page).toHaveScreenshot(name + '.png', {
    threshold: 0.15, maxDiffPixelRatio: 0.001, timeout: 45000,
  });
}

for (const id of variants) {
  test('model ' + id, async ({ page }) => {
    await page.goto('/?lang=ja#' + id);
    await capture(page, id);
  });
}

for (const lang of ['ja', 'en']) {
  for (const focus of ['all', 'rotary', 'impeller', 'coriolis']) {
    test(lang + ' compare ' + focus, async ({ page }) => {
      await page.goto('/compare.html?lang=' + lang + '#' + focus);
      await capture(page, lang + '-' + focus, 21);
    });
  }
  for (const view of ['overview', 'section', 'top', 'flow', 'exploded']) {
    test(lang + ' view ' + view, async ({ page }) => {
      await page.goto('/?lang=' + lang);
      await page.click('[data-view="' + view + '"]');
      await capture(page, lang + '-' + view, 34);
      if (view === 'section') {
        for (const axis of ['x', 'y']) {
          await page.click('[data-axis="' + axis + '"]');
          await capture(page, lang + '-cut-' + axis);
        }
      }
    });
  }
  for (const path of ['index', 'compare']) {
    for (const width of [390, 844]) {
      test(lang + ' mobile ' + path + width, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 390 });
        await page.goto('/' + path + '.html?lang=' + lang);
        await capture(page, lang + '-' + path + width, 6);
      });
    }
  }
}

test('parts and comparison', async ({ page }) => {
  await page.goto('/?lang=ja');
  await page.locator('#explode').evaluate(input => {
    input.value = 50;
    input.dispatchEvent(new Event('input'));
  });
  await capture(page, 'half', 34);
  await page.click('[data-tab=parts]');
  await page.locator('.part-row .name').filter({ hasText: '回転ピストン' }).first().click();
  await capture(page, 'selected', 34);
  for (const mode of ['ghost', 'hide', 'solo']) {
    await page.click('#pi-' + mode);
    await capture(page, mode, 20);
  }
  await page.click('[data-tab=model]');
  await page.click('#btn-compare');
  await capture(page, 'registers', 20);
});
