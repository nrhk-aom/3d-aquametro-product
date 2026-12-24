import { test as base, expect } from '@playwright/test';

export { expect };
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => {
      if (msg.type() === 'error' || msg.text().includes('[i18n] missing')) errors.push(msg.text());
    });
    await use(page);
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => window.__i18nMissing ?? [])).toEqual([]);
  },
});

// Advance the real Three.js animation loop in 50 ms steps, including camera tweens.
export async function freeze(page) {
  await page.addInitScript(() => {
    let seed = 839;
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let now = 0;
    performance.now = () => now;
    let id = 0;
    const pending = new Map();
    window.requestAnimationFrame = callback => {
      pending.set(++id, callback);
      return id;
    };
    window.cancelAnimationFrame = key => pending.delete(key);
    // SwiftShader is CPU-bound. Only rasterize the last frame of each batch.
    let draw = true;
    const gl = WebGL2RenderingContext.prototype;
    for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const original = gl[method];
      gl[method] = function (...args) {
        if (draw) return original.apply(this, args);
      };
    }
    window.advance = count => {
      for (let i = 0; i < count; i++) {
        draw = i === count - 1;
        now += 50;
        const callbacks = [...pending.values()];
        pending.clear();
        for (const callback of callbacks) callback(now);
      }
    };
  });
}

export const advance = (page, count) => page.evaluate(n => window.advance(n), count);
export const variants = ['VZO', 'VZOA', 'VZO_RV', 'VZO_IN', 'VZF2', 'VZFA2', 'VZF3', 'DFM'];
