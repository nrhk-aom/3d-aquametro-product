import { expect, test } from 'vitest';
import { G, CYCLE_VOLUME_L, TAU, pistonPose, innerTo, outerFrom } from '../../src/kinematics.js';

test('VZO 15 dimensions and swept volume', () => {
  expect(G.e).toBe(8.5);
  expect(G.pipeEnd * 2).toBe(165);
  expect(G.bossR + G.rollerR).toBe(G.e);
  expect(G.slotHalf).toBeGreaterThan(G.plateHalf);
  expect(CYCLE_VOLUME_L).toBe(0.012);
  expect(CYCLE_VOLUME_L * 100).toBeCloseTo(1.2);
});

test('piston contacts both walls and keeps its slot on the divider through a full turn', () => {
  for (let degree = 0; degree <= 360; degree++) {
    const theta = degree * Math.PI / 180;
    const { cu, cw, alpha } = pistonPose(theta);
    expect(Math.hypot(cu, cw)).toBeCloseTo(G.e, 9);
    expect(cw + G.rMid * Math.sin(alpha)).toBeCloseTo(0, 9);
    expect(cu + G.rMid * Math.cos(alpha)).toBeGreaterThan(0);
    expect(outerFrom(theta, theta)).toBeCloseTo(G.Ro, 9);
    expect(innerTo(theta + Math.PI, theta)).toBeCloseTo(G.Rh, 9);
    const next = pistonPose(theta + TAU);
    expect(next.cu).toBeCloseTo(cu, 9);
    expect(next.cw).toBeCloseTo(cw, 9);
    expect(next.alpha).toBeCloseTo(alpha, 9);
  }
});
