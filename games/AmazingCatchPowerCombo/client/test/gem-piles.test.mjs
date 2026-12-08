import test from 'node:test';
import assert from 'node:assert/strict';
import { groupGemTokens, advanceGemPile, restoredGemPiles, gemFlight, gemPresentationDuration } from '../src/scene-math.mjs';

test('gem collection presentation slows the original path within a clear one-to-1.3-second range',()=>{
  assert.equal(gemPresentationDuration(300),1000);assert.equal(gemPresentationDuration(600),1080);assert.equal(gemPresentationDuration(900),1300);
  assert.throws(()=>gemPresentationDuration(-1));assert.throws(()=>gemPresentationDuration(Infinity));
});

test('matching visible gems form one collection event per feature in native order', () => {
  const tokens = [
    { feature: 'cashReel', cell: [5, 3], activated: false, retriggered: false },
    { feature: 'giantReels', cell: [0, 1], activated: false, retriggered: false },
    { feature: 'cashReel', cell: [2, 1], activated: false, retriggered: true },
    { feature: 'multiCollect', cell: [1, 0], activated: true, retriggered: false },
    { feature: 'giantReels', cell: [4, 2], activated: false, retriggered: false },
  ];
  const original = structuredClone(tokens), groups = groupGemTokens(tokens);
  assert.deepEqual(groups, [
    { feature: 'giantReels', positions: [[0, 1], [4, 2]], activated: false, retriggered: false },
    { feature: 'multiCollect', positions: [[1, 0]], activated: true, retriggered: false },
    { feature: 'cashReel', positions: [[5, 3], [2, 1]], activated: false, retriggered: true },
  ]);
  assert.deepEqual(tokens, original);
  let pile = { level: 1, count: 0 };
  for (const group of groups) if (group.feature === 'giantReels') pile = advanceGemPile(pile);
  assert.deepEqual(pile, { level: 1, count: 1, raised: false }, 'Two landed gems of one type count once for the spin');
});

test('ordinary piles start at one and rise only after four collection events', () => {
  let pile = { level: 1, count: 0 };
  for (let count = 1; count <= 3; count++) {
    pile = advanceGemPile(pile);
    assert.deepEqual(pile, { level: 1, count, raised: false });
  }
  pile = advanceGemPile(pile);
  assert.deepEqual(pile, { level: 2, count: 0, raised: true });
  for (let i = 0; i < 8; i++) pile = advanceGemPile(pile);
  assert.deepEqual(pile, { level: 4, count: 0, raised: true });
});

test('ordinary maximum and active piles never manufacture another level or bonus', () => {
  assert.deepEqual(advanceGemPile({ level: 4, count: 2 }), { level: 4, count: 2, raised: false });
  assert.deepEqual(advanceGemPile({ level: 6, count: 0 }), { level: 6, count: 0, raised: false });
  const ordinary = { level: 3, count: 3 }, copy = structuredClone(ordinary);
  advanceGemPile(ordinary); assert.deepEqual(ordinary, copy);
});

test('cosmetic pile restoration retains valid incomplete growth and rejects malformed values', () => {
  const stored = { giantReels: { level: 2, count: 3 }, multiCollect: { level: 3, count: 1 }, cashReel: { level: 4, count: 0 } };
  assert.deepEqual(restoredGemPiles(stored, null), stored);
  for (const malformed of [null, {}, { level: 0, count: 0 }, { level: 7, count: 0 }, { level: '2', count: 0 }, { level: 2, count: -1 }, { level: 2, count: 4 }, { level: 2, count: 0.5 }]) {
    assert.deepEqual(restoredGemPiles({ giantReels: malformed }, null).giantReels, { level: 1, count: 0 });
  }
  assert.deepEqual(stored.giantReels, { level: 2, count: 3 });
});

test('only server-active features restore active piles; cached activation cannot grant a mode', () => {
  const stored = { giantReels: { level: 6, count: 0 }, multiCollect: { level: 5, count: 0 }, cashReel: { level: 3, count: 2 } };
  assert.deepEqual(restoredGemPiles(stored, null), {
    giantReels: { level: 1, count: 0 }, multiCollect: { level: 1, count: 0 }, cashReel: { level: 3, count: 2 },
  });
  const feature = { active: ['multiCollect'] }, original = structuredClone(feature);
  const restored = restoredGemPiles(stored, feature);
  assert.equal(restored.multiCollect.level, 6); assert.equal(restored.giantReels.level, 1);
  assert.deepEqual(restored.cashReel, { level: 3, count: 2 }); assert.deepEqual(feature, original);
});

test('native gem flights have distance-based duration, exact endpoints and mirrored curves', () => {
  const start = { x: 0, y: 0 }, end = { x: 1000, y: 0 }; let samples = 0;
  const left = gemFlight(start, end, 1, () => { samples++; return 0.5; });
  const right = gemFlight(start, end, -1, () => 0.5);
  assert.equal(samples, 4); assert.equal(left.duration, 700);
  assert.deepEqual(left.point(0), start); assert.deepEqual(left.point(1), end);
  for (const progress of [0.1, 0.3, 0.5, 0.8]) {
    const a = left.point(progress), b = right.point(progress);
    assert.ok(Math.abs(a.x - b.x) < 1e-9); assert.ok(Math.abs(a.y + b.y) < 1e-9); assert.ok(Math.abs(a.y) > 0);
  }
  assert.deepEqual(start, { x: 0, y: 0 }); assert.deepEqual(end, { x: 1000, y: 0 });
});

test('flight speed follows sinusoidal acceleration along the arc and handles zero distance', () => {
  const flight = gemFlight({ x: 0, y: 0 }, { x: 900, y: 200 }, 1, () => 0.5);
  let previous = flight.point(0), distance = 0, halfwayDistance = 0;
  for (let i = 1; i <= 400; i++) {
    const point = flight.point(i / 400); distance += Math.hypot(point.x - previous.x, point.y - previous.y); previous = point;
    if (i === 200) halfwayDistance = distance;
  }
  assert.ok(Math.abs(halfwayDistance / distance - (1 - Math.cos(Math.PI / 4))) < 0.004);
  const stationary = gemFlight({ x: 5, y: 8 }, { x: 5, y: 8 }, -1, () => 0.5);
  assert.equal(stationary.duration, 300);
  const point = stationary.point(0.5); assert.ok(Math.abs(point.x - 5) < 1e-10 && Math.abs(point.y - 8) < 1e-10);
});
