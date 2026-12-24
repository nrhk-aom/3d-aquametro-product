import { test, expect, freeze, advance, variants } from './harness.js';

test('assembly geometry and disassembly order for every model', async ({ page }) => {
  await freeze(page);
  await page.goto('/?lang=ja');
  await page.click('#btn-play');
  await advance(page, 1);
  for (const id of variants) {
    const model = await page.evaluate(id => {
      const viewer = window.__contoil;
      viewer.useVariant(id);
      window.advance(1);
      const parts = Object.values(viewer.parts);
      const rows = document.querySelectorAll('.part-row');
      if (rows.length !== parts.length) throw Error('Part list mismatch: ' + id);
      const geometry = {};
      for (const part of parts) {
        const bounds = [];
        part.root.updateWorldMatrix(true, true);
        part.root.traverse(node => {
          if (!node.geometry) return;
          node.geometry.computeBoundingBox();
          const box = node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld);
          bounds.push(box);
        });
        const box = bounds.reduce((a, b) => a.union(b));
        const coordinates = [...box.min, ...box.max, ...part.explode];
        if (!coordinates.every(Number.isFinite)) throw Error(part.id);
        geometry[part.id] = [part.mode, ...coordinates.map(n => +n.toFixed(3))];
      }
      viewer.stepper.start();
      const order = viewer.stepper.state.list.map(p => p.id);
      viewer.stepper.stop();
      return { geometry, order };
    }, id);
    expect(model.geometry).toHaveProperty('piston');
    expect(new Set(model.order).size).toBe(model.order.length);
    expect(JSON.stringify(model, null, 2)).toMatchSnapshot(id + '.json');
  }
});
