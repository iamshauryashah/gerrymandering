import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measureDistrictShapes } from '../src/district-compactness.js';

function measure(cols, rows, owner, assignments = { a: 1, b: 1 }) {
  return measureDistrictShapes({ districtCount: 2, precincts: [{ id: 'a' }, { id: 'b' }],
    grid: { cols, rows, owner }, assignments });
}

test('internal precinct lines disappear and districts are ranked by compactness', () => {
  const splitSquare = Array.from({ length: 100 }, (_, i) => Number(i % 10 >= 5));
  const unified = measure(10, 10, Array(100).fill(0));
  assert.deepEqual(measure(10, 10, splitSquare), unified);
  const rectangle = measure(25, 4, Array(100).fill(0));
  assert.ok(rectangle[0].score < unified[0].score);
  assert.equal(unified[0].cells, 100);
  const different = Array.from({ length: 25 * 20 }, (_, i) => {
    const x = i % 25;
    const y = Math.floor(i / 25);
    if (y < 4) return 1;
    return x < 10 && y >= 8 && y < 18 ? 0 : -1;
  });
  assert.deepEqual(measure(25, 20, different, { a: 1, b: 2 }).map(shape => shape.number), [2, 1]);
});

test('holes count toward district perimeter and empty districts have no score', () => {
  const solid = Array(400).fill(0);
  const ring = solid.map((_, i) => {
    const x = i % 20;
    const y = Math.floor(i / 20);
    return x >= 5 && x < 15 && y >= 5 && y < 15 ? -1 : 0;
  });
  const [hole] = measure(20, 20, ring);
  assert.equal(hole.cells, 300);
  assert.ok(hole.score < measure(20, 20, solid)[0].score);
  assert.deepEqual(measure(20, 20, solid, { a: null }), []);
});
