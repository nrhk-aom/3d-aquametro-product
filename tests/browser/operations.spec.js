import { test, expect, freeze, advance, variants } from './harness.js';

const state = page => page.evaluate(() => window.__contoil.state);

test('live playback, pause and resume', async ({ page }) => {
  await page.goto('/');
  await expect.poll(async () => (await state(page)).volume, { timeout: 20000 }).toBeGreaterThan(0);
  await page.click('#btn-play');
  const paused = await state(page);
  expect(paused.playing).toBe(false);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect((await state(page)).volume).toBe(paused.volume);
  await page.click('#btn-play');
  await expect.poll(async () => (await state(page)).volume, { timeout: 20000 }).toBeGreaterThan(paused.volume);
});

test('flow, speed, reset and one full turn in eighths', async ({ page }) => {
  await freeze(page);
  await page.goto('/');
  await page.locator('#flow').press('End');
  await page.selectOption('#speed', '1');
  await advance(page, 20);
  const running = await state(page);
  expect(running.volume).toBeCloseTo(600 / 3600, 9);
  await page.click('#btn-reset-total');
  for (let i = 0; i < 8; i++) await page.click('#btn-step');
  await advance(page, 52);
  const stopped = await state(page);
  expect(stopped.theta - running.theta).toBeCloseTo(2 * Math.PI, 9);
  expect(stopped.volume).toBeCloseTo(0.012, 9);
  await expect(page.locator('#ro-total')).toHaveText('0.012 L');
});

test('steps, variant restart, comparison and return from exploded section', async ({ page }) => {
  await freeze(page);
  await page.goto('/?lang=en#VZF3');
  await expect(page.locator('#variants .on')).toHaveText('VZF3');
  await page.click('[data-view=exploded]');
  await page.click('#btn-steps');
  await page.click('[data-tab=model]');
  await page.click('#st-next');
  const title = await page.textContent('#st-title');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#st-title')).not.toHaveText(title);
  await page.click('#st-prev');
  await expect(page.locator('#st-title')).toHaveText(title);
  await page.locator('#variants').getByText('DFM', { exact: true }).click();
  await expect(page.locator('#stepper')).toBeVisible();
  expect(await page.evaluate(() => window.__contoil.stepper.state.i)).toBe(0);
  await page.click('#st-next');
  await advance(page, 20);
  expect(await page.evaluate(() => window.__contoil.stepper.current.root.position.length())).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#stepper')).toBeHidden();
  await page.click('#btn-compare');
  await advance(page, 20);
  await expect(page.locator('.label.tag')).toHaveCount(variants.length);
  await page.locator('#variants button').first().click();
  await expect(page.locator('#btn-compare')).not.toHaveClass(/on/);
  await page.click('[data-view=section]');
  await expect(page.locator('#chk-clip')).toBeChecked();
  await page.click('[data-view=exploded]');
  await expect(page.locator('#chk-clip')).not.toBeChecked();
  await advance(page, 34);
  expect((await state(page)).explode).toBe(1);
  await page.locator('#variants button').last().click();
  await page.click('[data-view=overview]');
  await advance(page, 34);
  expect(await page.evaluate(() => Object.values(window.__contoil.parts)
    .every(p => p.root.position.length() === 0 && p.mode === (p.defaultMode ?? 'solid')))).toBe(true);
});

test('language persists across pages and preserves deep links', async ({ page }) => {
  await freeze(page);
  await page.goto('/?lang=ja#VZO_IN');
  await page.click('#lang-switch [lang=en]');
  await expect(page.locator('#mode-label')).toContainText('rotary piston');
  await expect(page).toHaveURL(/#VZO_IN$/);
  await page.goto('/compare.html#impeller');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#btn-play')).toHaveText('Pause');
  await page.click('#lang-switch [lang=ja]');
  await expect(page.locator('#btn-play')).toHaveText('一時停止');
});

test('liquid, flow and readings for three meters', async ({ page }) => {
  await freeze(page);
  await page.goto('/compare.html?lang=en#rotary');
  const readings = async () => {
    await advance(page, 6);
    return page.evaluate(() => {
      const { rotary, impeller, coriolis } = window.__compare.meters;
      return { piston: rotary.q, wheel: impeller.q, tube: coriolis.q };
    });
  };
  await expect(page.locator('[data-focus=rotary]')).toHaveClass(/on/);
  await page.click('[data-focus=impeller]');
  await page.selectOption('#liquid', 'water');
  const water = await readings();
  expect(water.piston.rps).toBeCloseTo(water.piston.read / 43.2, 8);
  expect(water.wheel.rps).toBeGreaterThan(0);
  await page.selectOption('#liquid', 'hfo');
  expect((await readings()).wheel.read).toBeLessThan(water.wheel.read);
  await page.click('[data-focus=coriolis]');
  await page.selectOption('#liquid', 'mgo');
  const { tube } = await readings();
  expect(tube.f).toBeGreaterThan(water.tube.f);
  expect(tube.qm).toBeCloseTo(249);
  expect(tube.dt).toBeCloseTo(249 * 0.02e-6, 10);
  await expect(page.locator('#ro-cor')).toContainText('249');
  await page.click('#btn-stop-flow');
  const zero = await readings();
  expect([zero.piston.rps, zero.wheel.rps, zero.tube.dt]).toEqual([0, 0, 0]);
  await page.click('#btn-stop-flow');
  expect((await readings()).tube.qv).toBeCloseTo(300);
});

test.describe('touch controls', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('switch all models with a transparent shared part', async ({ page }) => {
    await freeze(page);
    await page.goto('/?lang=ja');
    await page.tap('[data-tab=parts]');
    await page.tap('#btn-all-ghost');
    await page.tap('[data-tab=model]');
    const buttons = page.locator('#variants button');
    await expect(buttons).toHaveCount(variants.length);
    for (const [index, id] of variants.entries()) {
      await buttons.nth(index).tap();
      await expect(page).toHaveURL(new RegExp('#' + id + '$'));
      expect(await page.evaluate(() => window.__contoil.parts.housing.mode)).toBe('ghost');
    }
    await page.tap('[data-view=exploded]');
    await page.tap('#btn-steps');
    await expect(page.locator('#panel')).not.toHaveClass(/open/);
    await page.tap('#st-next');
    await expect(page.locator('#st-count')).toContainText('ステップ 1 /');
  });
});
