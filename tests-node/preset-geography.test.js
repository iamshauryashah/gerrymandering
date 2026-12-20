import { countyVotes } from '../src/preset-data/county-votes.js';
import { countyVotes2020 } from '../src/preset-data/county-votes-2020.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPrecinctEdit, getPlanStatus, summarizeDistricts } from '../src/districts.js';
import { sampleRegionGrid } from '../src/geometry.js';
import { captureMap, MAX_SAVE_BYTES, restoreMap } from '../src/map-save.js';
import { MATCHUPS } from '../src/matchups.js';
import { generatePresetState } from '../src/preset-state.js';

test('a geographic region owns cells on its mainland and island, but not inside a hole', () => {
  const mainland = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const hole = [[4, 4], [6, 4], [6, 6], [4, 6]];
  const island = [[12, 2], [16, 2], [16, 6], [12, 6]];
  const grid = sampleRegionGrid([[mainland, hole, island]], 2);
  assert.equal(grid.owner[0], 0);
  assert.equal(grid.owner[2 * grid.cols + 2], -1);
  assert.equal(grid.owner[2 * grid.cols + 6], 0);
});

for (const [id, districtCount, city] of [['illinois', 17, 'Chicago'], ['georgia', 14, 'Atlanta'], ['kentucky',6,'Louisville'], ['arizona',9,'Phoenix'], ['texas',38,'Houston'], ['arkansas', 4, 'Little Rock'], ['missouri', 8, 'St. Louis']]) {
  test(`${id} Census geography can be edited, balanced, and saved`, () => {
    const state = generatePresetState(id);
    const sums = {};
    for (const p of state.precincts) {
      const counts = sums[p.county] ??= [0, 0];
      counts[0] += p.sideAVoters;
      counts[1] += p.sideBVoters;
    }
    assert.deepEqual(sums, countyVotes[id]);
    assert.equal(state.districtCount, districtCount);
    assert.ok(state.geographic);
    assert.ok(state.places.some(([name]) => name === city));
    assert.ok(Object.values(state.assignments).every(district => district === null));

    const completed = { ...state, assignments: state.referencePlan };
    completed.districts = summarizeDistricts(completed);
    assert.ok(getPlanStatus(completed).valid);

    const precinct = state.precincts.find(region => region.extraRings.length);
    assert.ok(precinct, 'multipart geography');
    const { state: drawn, edit } = applyPrecinctEdit(state, precinct.id, 1);
    assert.ok(edit.allowed);
    const saved = JSON.stringify(captureMap(drawn, state.precincts, 2, MATCHUPS[0].id));
    assert.ok(Buffer.byteLength(saved) < MAX_SAVE_BYTES);
    const restored = restoreMap(JSON.parse(saved));
    assert.deepEqual(restored.state.precinctsById.get(precinct.id).extraRings, precinct.extraRings);
    assert.equal(restored.state.assignments[precinct.id], 1);
  });
}

test('2020 baselines use their own county returns and can be balanced and saved with the same map geometry', () => {
  for (const [id, returns] of Object.entries(countyVotes2020)) {
    const previous = generatePresetState(id);
    const state = generatePresetState(id, 2020);
    assert.equal(state.electionYear, 2020);
    assert.equal(previous.electionYear, 2024);
    assert.equal(state.districtCount, previous.districtCount);
    assert.deepEqual(state.grid, previous.grid);
    assert.deepEqual(Object.keys(state.assignments), Object.keys(previous.assignments));

    const counts = {};
    for (const p of state.precincts) {
      counts[p.county] ??= [0, 0];
      counts[p.county][0] += p.sideAVoters;
      counts[p.county][1] += p.sideBVoters;
    }
    assert.deepEqual(counts, returns);
    assert.notEqual(state.statewideShareA, previous.statewideShareA);

    const completed = { ...state, assignments: state.referencePlan };
    completed.districts = summarizeDistricts(completed);
    assert.ok(getPlanStatus(completed).valid, id);
    const snapshot = captureMap(completed, state.precincts, 0, MATCHUPS[0].id);
    const restored = restoreMap(snapshot);
    assert.equal(restored.state.electionYear, 2020);
    assert.deepEqual(restored.state.assignments, completed.assignments);
  }
});
