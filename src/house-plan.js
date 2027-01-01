import { dividedCounties, groupByCounty, requiresWholeCounties } from './county-rules.js';
import { DEFAULT_BALANCE_RATIO, summarizeDistricts } from './districts.js';
import { countyTurnout, generatePresetState, presetReturns, presetSeed } from './preset-state.js';

export function housePlanSplitsCounties(id, data, assignments) {
  if (!requiresWholeCounties(id) || !Array.isArray(assignments) || assignments.length !== data.regions.length) return false;
  const groups = groupByCounty(data.counties.map((_, index) => index), index => data.counties[index]);
  return dividedCounties(groups, index => assignments[index]).length > 0;
}

export function validateHousePlan(id, data, plan, { allowLegacyCountySplits = false } = {}) {
  if (!plan || plan.seed !== presetSeed(id) || ![2020, 2024].includes(plan.year)) return false;
  const { assignments } = plan;
  const { regions, districtCount } = data;
  if (!Array.isArray(assignments) || assignments.length !== regions.length ||
      !assignments.every(n => Number.isInteger(n) && n >= 1 && n <= districtCount)) return false;

  if (!allowLegacyCountySplits && housePlanSplitsCounties(id, data, assignments)) return false;

  const districts = Array.from({ length: districtCount }, () => []);
  assignments.forEach((district, index) => districts[district - 1].push(index));
  const visited = new Set();
  for (const members of districts) {
    if (!members.length) return false;
    const first = members[0];
    const pending = [first];
    visited.add(first);
    for (const i of pending) {
      for (const neighbor of regions[i][4]) {
        if (assignments[neighbor] !== assignments[i] || visited.has(neighbor)) continue;
        visited.add(neighbor);
        pending.push(neighbor);
      }
    }
    if (pending.length !== members.length) return false;
  }

  const votes = Array(districtCount).fill(0);
  for (const { indices, turnout } of countyTurnout(data, presetReturns(id, plan.year, data))) {
    indices.forEach((index, i) => { votes[assignments[index] - 1] += turnout[i]; });
  }
  return Math.max(...votes) <= Math.min(...votes) * (1 + DEFAULT_BALANCE_RATIO);
}

export function restoreHousePlan(id, data, plan) {
  if (plan?.state !== id || !validateHousePlan(id, data, plan, { allowLegacyCountySplits: true })) {
    throw new Error('This plan does not match the current state map.');
  }
  const state = generatePresetState(id, plan.year, data);
  state.assignments = Object.fromEntries(state.precincts.map((precinct, index) =>
    [precinct.id, plan.assignments[index]]));
  state.districts = summarizeDistricts(state);
  return state;
}
