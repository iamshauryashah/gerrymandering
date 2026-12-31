import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getPlanStatus, summarizeDistricts } from '../src/districts.js';
import { captureMap, MAX_SAVE_BYTES, restoreMap } from '../src/map-save.js';
import { generatePresetState, presetNames } from '../src/preset-state.js';
import { expandedStates } from '../src/preset-data/expanded-states.js';

const readData = path => JSON.parse(readFileSync(new URL(`../src/preset-data/${path}`, import.meta.url)));

test('the playable state list matches the 44 multi-seat states', () => {
  const { states, districts } = readData('us-house-119.json');
  const counts = new Map();
  for (const [code] of districts) counts.set(code, (counts.get(code) ?? 0) + 1);
  const multiSeat = [...counts].filter(([, count]) => count > 1).map(([code]) => states[code]);
  assert.equal(Object.keys(expandedStates).length, 37);
  assert.deepEqual(Object.values(presetNames).sort(), multiSeat.sort());
});

for (const id of Object.keys(expandedStates)) {
  test(`${id} has playable and saveable presets for both election years`, () => {
    const data = readData(`expanded/${id}.json`);
    for (const year of [2020, 2024]) {
      const state = generatePresetState(id, year, data);
      const counts = {};
      for (const p of state.precincts) {
        const totals = counts[p.county] ??= [0, 0];
        totals[0] += p.sideAVoters;
        totals[1] += p.sideBVoters;
      }
      assert.deepEqual(counts, data.returns[year]);
      const drawn = { ...state, assignments: state.referencePlan };
      drawn.districts = summarizeDistricts(drawn);
      assert.ok(getPlanStatus(drawn).valid);
      const saved = captureMap(drawn, state.precincts, 1.5, 'dem-rep');
      assert.ok(Buffer.byteLength(JSON.stringify(saved)) < MAX_SAVE_BYTES);
      assert.equal(restoreMap(saved).state.electionYear, year);
    }
  });
}
