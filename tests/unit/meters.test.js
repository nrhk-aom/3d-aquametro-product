// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { freqOf, rhoOf, F_EMPTY } from '../../src/compare/coriolis.js';
import { impellerError } from '../../src/compare/impeller.js';
import { rotaryError } from '../../src/compare/rotary.js';

test('density and vibration frequency round trip', () => {
  expect(freqOf(0)).toBe(F_EMPTY);
  expect(freqOf(830)).toBeGreaterThan(freqOf(998));
  for (const rho of [600, 830, 998, 1200]) {
    expect(rhoOf(freqOf(rho))).toBeCloseTo(rho, 8);
  }
});

test('impeller starting threshold and viscosity response', () => {
  expect(impellerError(21, 1).stopped).toBe(true);
  expect(impellerError(22, 1).stopped).toBe(false);
  expect(impellerError(22, 14).stopped).toBe(true);
  expect(impellerError(300, 14).e).toBeLessThan(impellerError(300, 1).e);
});

test('rotary meter stays within the displayed nominal accuracy at reference flow', () => {
  expect(Math.abs(rotaryError(300, 5).e)).toBeLessThanOrEqual(1);
});
