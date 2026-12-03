import test from 'node:test';
import assert from 'node:assert/strict';
import { projection, positionOf, rollingDistance, spinProfile, bounceDuration,
  landingBounce } from '../src/scene-math.mjs';

test('reference camera fits both axes and preserves its depth projection', () => {
  const landscape = projection(1440, 900);
  assert.equal(landscape.portrait, false);
  assert.ok(Math.abs(landscape.scale - .5937031484257871) < 1e-10);
  assert.equal(landscape.depthScale(0), 1);
  assert.ok(landscape.depthScale(160) > 1);
  assert.equal(projection(400, 1000).zoom, .94);
  assert.ok(Math.abs(projection(900, 1000).zoom - .588) < 1e-12);
});

test('symbol pitch and column-major display coordinates agree at board edges', () => {
  assert.deepEqual(positionOf(0, 0), { x: -544, y: -334 });
  assert.deepEqual(positionOf(4, 2), { x: 544, y: 334 });
});

test('reels do not move before stagger gates and steady travel follows the native pitch rate', () => {
  const profile = spinProfile();
  assert.equal(rollingDistance(0, profile, 4), 0);
  assert.equal(rollingDistance(200, profile, 4), 0);
  const first = rollingDistance(1000, profile, 0);
  const second = rollingDistance(1500, profile, 0);
  assert.ok(Math.abs(second - first - 16 * 334 / 2) < 1e-8);
  assert.equal(spinProfile({ quick: true }).minimum, 600);
  assert.equal(spinProfile({ freeSpin: true }).minimum, 3150);
});

test('native damped landing returns below one display pixel', () => {
  for (const options of [{}, { quick: true }, { freeSpin: true }, { quick: true, freeSpin: true }]) {
    const profile = spinProfile(options);
    const duration = bounceDuration(profile);
    assert.ok(Number.isFinite(duration) && duration > 0);
    assert.equal(landingBounce(0, profile), 0);
    assert.ok(Math.abs(landingBounce(duration / 1000, profile)) <= 1);
  }
});
