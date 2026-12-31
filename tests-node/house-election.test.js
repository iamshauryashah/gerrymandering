import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HOUSE_MAJORITY, houseWinner, simulateHouseElection, twoPartyMargin } from '../src/house-election.js';
import { houseVotes2024 } from '../src/preset-data/us-house-votes-2024-on-2026.js';
import { houseVotes2024 as originalVotes } from '../src/preset-data/us-house-votes-2024.js';
import { createRandom } from '../src/random.js';

test('2024 presidential baselines cover all 435 districts in the national map', () => {
  const data = JSON.parse(readFileSync(new URL('../src/preset-data/us-house-120.json', import.meta.url)));
  const keys = data.districts.map(([code, number]) => `${code}-${number}`);
  assert.equal(keys.length, 435);
  assert.deepEqual(Object.keys(houseVotes2024).sort(), keys.sort());
  const districts = data.districts.map(([code, number]) => {
    const key = `${code}-${number}`;
    const [democratic, republican] = houseVotes2024[key];
    return { key, code, democratic, turnout: democratic + republican };
  });
  assert.equal(HOUSE_MAJORITY, 218);
  assert.ok(districts.every(d => d.democratic > 0 && d.democratic < d.turnout));
  const results = simulateHouseElection(districts, { random: createRandom('house-test') });
  assert.equal(results.size, HOUSE_MAJORITY * 2 - 1);
  assert.ok([...results.values()].every(r => Math.abs(r.margin) <= 100 && r.winner === houseWinner(r.margin)));
});

test('districts can swing in opposite directions in a single election and flips are marked', () => {
  const districts = [
    { key: 'x-1', code: 'x', turnout: 1000, democratic: 509 },
    { key: 'x-2', code: 'x', turnout: 1000, democratic: 509 },
  ];
  const draws = [0.5, 0.5, 0.01, 0.99];
  const results = simulateHouseElection(districts, { random: () => draws.shift() });
  assert.ok(results.get('x-1').swing < 0);
  assert.ok(results.get('x-2').swing > 0);
  assert.equal(results.get('x-1').flipped, true);
  assert.equal(results.get('x-2').flipped, false);
});

test('saved districts start at their 2024 weighted precinct margin and receive precinct swings', () => {
  const precinctVotes = [{ turnout: 100, democratic: 70 }, { turnout: 400, democratic: 160 }];
  const district = { key: 'x-1', code: 'x', turnout: 500, democratic: 230, precinctVotes };
  const zero = simulateHouseElection([district], { nationalSwing: 0, stateSwing: 0, districtSwing: 0, precinctSwing: 0 });
  assert.equal(zero.get('x-1').margin, twoPartyMargin(district));
  assert.equal(zero.get('x-1').swing, 0);
  const draws = [0.5, 0.5, 0.5, 0.01, 0.99];
  const shifted = simulateHouseElection([district], { random: () => draws.shift() }).get('x-1');
  assert.ok(shifted.margin > 0);
  assert.equal(shifted.flipped, true);
});

test('the 2026 map changes the nine redistricted states and preserves every state’s 2024 voters', () => {
  const read = congress => JSON.parse(readFileSync(
    new URL(`../src/preset-data/us-house-${congress}.json`, import.meta.url),
  ));
  const previous = read(119);
  const current = read(120);
  const changed = ['01', '06', '12', '22', '37', '39', '47', '48', '49'];
  const perState = (rows, code) => rows.filter(row => row[0] === code);
  assert.deepEqual(Object.keys(current.states), Object.keys(previous.states));
  for (const state of Object.keys(current.states)) {
    const before = perState(previous.districts, state);
    const after = perState(current.districts, state);
    assert.deepEqual(after.map(d => d[1]), before.map(d => d[1]), state);
    if (changed.includes(state)) {
      assert.ok(after.some((d, i) => d[4] !== before[i][4]), state);
      assert.ok(after.some(([, number]) =>
        houseVotes2024[`${state}-${number}`].some((count, i) => count !== originalVotes[`${state}-${number}`][i])), state);
    } else {
      assert.deepEqual(after, before, state);
      for (const [, number] of after) assert.deepEqual(houseVotes2024[`${state}-${number}`], originalVotes[`${state}-${number}`]);
    }
    for (const i of [0, 1]) {
      const sum = (votes, rows) => rows.reduce((total, [, number]) => total + votes[`${state}-${number}`][i], 0);
      assert.equal(sum(houseVotes2024, after), sum(originalVotes, before), state);
    }
  }
});
