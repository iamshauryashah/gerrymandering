import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { strokeAt } from '../src/brush.js';
import { applyPrecinctEdit, getPlanStatus, summarizeDistricts } from '../src/districts.js';
import { connectedComponents } from '../src/geometry.js';
import { housePlanSplitsCounties, restoreHousePlan, validateHousePlan } from '../src/house-plan.js';
import { captureMap, restoreMap } from '../src/map-save.js';
import { generatePresetState, loadPresetData, presetNames, presetSeed } from '../src/preset-state.js';

const readData = path => JSON.parse(readFileSync(new URL(`../src/preset-data/${path}.json`, import.meta.url)));
const templates = readData('district-templates-2026');
const iowa = readData('expanded/iowa');

test('every 2026 template covers the matching editor map with connected districts', async () => {
  assert.deepEqual(Object.keys(templates).sort(), Object.keys(presetNames).sort());
  for (const [id, plan] of Object.entries(templates)) {
    const data = await loadPresetData(id, slug => readData(`expanded/${slug}`));
    assert.equal(plan.length, data.regions.length, id);
    assert.equal(new Set(plan).size, data.districtCount, id);
    for (let district = 1; district <= data.districtCount; district += 1) {
      const members = plan.flatMap((number, i) => number === district ? [i] : []);
      const components = connectedComponents(members, i => data.regions[i][4].filter(j => plan[j] === district));
      assert.equal(components.length, 1, `${id} district ${district}`);
    }
  }
});

test('Iowa house template matches the statutory county plan', () => {
  assert.equal(housePlanSplitsCounties('iowa', iowa, templates.iowa), false);
  const districtsByCounty = new Map(iowa.counties.map((code, i) => [code, templates.iowa[i]]));
  assert.deepEqual([1, 2, 3, 4].map(d => [...districtsByCounty.values()].filter(n => n === d).length),
    [20, 22, 21, 36]);
  // Johnson, Linn, Polk, and Story.
  assert.deepEqual(['103', '113', '153', '169'].map(code => districtsByCounty.get(code)), [1, 2, 3, 4]);
});

test('Iowa clicks and brush strokes assign and erase whole counties', () => {
  const state = generatePresetState('iowa', 2024, iowa);
  const precinct = state.precincts.find(p => p.county === '153');
  const county = state.precincts.filter(p => p.county === precinct.county);
  assert.ok(county.length > 1);
  const clicked = applyPrecinctEdit(state, precinct.id, 1).state;
  assert.ok(county.every(p => clicked.assignments[p.id] === 1));
  const moved = applyPrecinctEdit(clicked, county.at(-1).id, 2).state;
  assert.ok(county.every(p => moved.assignments[p.id] === 2));
  const erased = strokeAt(moved, { district: 2, mode: 'erase', radius: 1 }, precinct.center).state;
  assert.ok(Object.values(erased.assignments).every(district => district === null));
  const brushed = strokeAt(state, { district: 1, radius: 1 }, precinct.center).state;
  assert.deepEqual(brushed.assignments, clicked.assignments);
});

test('Iowa saved county splits are flagged and repairable, with server enforcement', () => {
  const state = generatePresetState('iowa', 2024, iowa);
  const assignments = state.precincts.map(p => state.referencePlan[p.id]);
  const valid = { state: 'iowa', seed: presetSeed('iowa'), year: 2024, assignments };
  assert.ok(validateHousePlan('iowa', iowa, valid));

  // Find a previously publishable plan whose only new violation is a divided county.
  const legacy = state.precincts.flatMap((p, i) => p.neighbors.map(id => {
    const changed = [...assignments];
    changed[i] = state.referencePlan[id];
    return { ...valid, assignments: changed };
  })).find(plan => housePlanSplitsCounties('iowa', iowa, plan.assignments) &&
    validateHousePlan('iowa', iowa, plan, { allowLegacyCountySplits: true }));
  assert.ok(legacy);
  assert.equal(validateHousePlan('iowa', iowa, legacy), false);
  const opened = restoreHousePlan('iowa', iowa, legacy);
  const restored = restoreMap(captureMap(opened, opened.precincts, 0, 'dem-rep')).state;
  assert.equal(getPlanStatus(restored).valid, false);
  assert.equal(getPlanStatus(restored).splitCounties.length, 1);
  const changed = state.precincts.find(p => restored.assignments[p.id] !== state.referencePlan[p.id]);
  const fixed = applyPrecinctEdit(restored, changed.id, state.referencePlan[changed.id]).state;
  assert.ok(getPlanStatus(fixed, summarizeDistricts(fixed)).valid);
});
