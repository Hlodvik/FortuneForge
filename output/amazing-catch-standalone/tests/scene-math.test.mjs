import test from 'node:test';
import assert from 'node:assert/strict';
import { projection, positionOf, rollingDistance, spinProfile, bounceDuration,
  landingBounce, cashLabelCents, wheelStopAngle, WHEEL_ART_ORDER,
  ANTICIPATION, anticipationDistance } from '../src/scene-math.mjs';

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

test('anticipated reels traverse 26 cells and finish at the authored landing speed', () => {
  const duration = ANTICIPATION.accelerationMs + ANTICIPATION.decelerationMs;
  for (const initial of [16, 20]) {
    assert.equal(anticipationDistance(0, initial), 0);
    assert.ok(Math.abs(anticipationDistance(duration, initial) - 26 * 334) < 1e-8);
    assert.equal(anticipationDistance(duration + 1000, initial), anticipationDistance(duration, initial));
    for (let time = 0; time < duration; time += 10)
      assert.ok(anticipationDistance(time + 10, initial) > anticipationDistance(time, initial));
    const finalSpeed = (anticipationDistance(duration, initial) - anticipationDistance(duration - .01, initial)) / .01;
    assert.ok(Math.abs(finalSpeed - 3 * 334 / 1000) < .0001);
  }
});

test('cash label denomination follows the wager before any feature multiplier', () => {
  assert.equal(cashLabelCents(1, 20), 10);
  assert.equal(cashLabelCents(1, 100), 50);
  assert.equal(cashLabelCents(1, 5000), 2500);
  assert.equal(cashLabelCents(200, 20), 2000);
  assert.throws(() => cashLabelCents(1, 21), /denomination/);
});

test('each authoritative wheel prize lands its native printed wedge under the top pointer', () => {
  for (const prize of ['SUPER', 'BIG', 'MAJOR', 'MEGA']) {
    const angle = wheelStopAngle(prize);
    const topWedge = Math.round(((-angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (Math.PI / 6)) % 12;
    assert.equal(WHEEL_ART_ORDER[topWedge], prize);
    assert.ok(angle <= -Math.PI * 12);
  }
  assert.throws(() => wheelStopAngle('UNKNOWN'), /Unknown/);
});
