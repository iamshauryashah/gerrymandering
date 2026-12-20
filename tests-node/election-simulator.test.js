import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulateElections } from '../src/election-simulator.js';

const state = {
  districtCount: 2,
  assignments: { p1: 1, p2: 2, p3: null },
  precincts: [
    { id: 'p1', totalVoters: 100, sideAVoters: 50 },
    { id: 'p2', totalVoters: 100, sideAVoters: 50 },
    { id: 'p3', totalVoters: 100, sideAVoters: 100 },
  ],
};

test('one statewide shift moves both districts together, while local shifts can split them', () => {
  const shared = simulateElections(state, { runs: 1, statewideSwing: 4, precinctSwing: 0, random: () => 0.75 });
  assert.deepEqual(shared.sideA, [0, 0, 1]);
  assert.deepEqual(shared.sideB, [1, 0, 0]);
  assert.equal(shared.majorityA, 1);

  const draws = [0.75, 0.99, 0.01];
  const local = simulateElections(state, { runs: 1, statewideSwing: 4, precinctSwing: 8, random: () => draws.shift() });
  assert.deepEqual(local.sideA, [0, 1, 0]);
  assert.deepEqual(local.sideB, [0, 1, 0]);
  assert.equal(local.majorityA + local.majorityB, 0);
  assert.equal(draws.length, 0);
});

test('zero swings keep baseline ties and leave the map untouched', () => {
  const map = structuredClone(state);
  const result = simulateElections(map, { runs: 5, statewideSwing: 0, precinctSwing: 0 });
  assert.deepEqual(result.sideA, [5, 0, 0]);
  assert.deepEqual(result.sideB, [5, 0, 0]);
  assert.deepEqual(map, state);
});
