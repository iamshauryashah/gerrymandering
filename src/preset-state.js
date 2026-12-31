import { createRandom } from './random.js';
import { sampleRegionGrid } from './geometry.js';
import { assembleState, buildReferencePlan, classifyDensity, splitVoters } from './state-generator.js';
import illinois from './preset-data/illinois.js';
import georgia from './preset-data/georgia.js';

import kentucky from './preset-data/kentucky.js';
import arizona from './preset-data/arizona.js';
import arkansas from './preset-data/arkansas.js';
import missouri from './preset-data/missouri.js';
import texas from './preset-data/texas.js';
import texasPlan from './preset-data/texas-plan.js';
import texasPlan2020 from './preset-data/texas-plan-2020.js';
import { expandedStates } from './preset-data/expanded-states.js';

const PRESET_STATES = Object.freeze({ illinois, georgia, kentucky, arizona, arkansas, missouri, texas });
const loadedPresets = new Map();
export const presetNames = Object.freeze({
  ...Object.fromEntries(Object.entries(PRESET_STATES).map(([id, data]) => [id, data.name])),
  ...expandedStates,
});
const precinctId = index => `p${index + 1}`;

import { countyVotes } from './preset-data/county-votes.js';
import { countyVotes2020 } from './preset-data/county-votes-2020.js';

// Allocate rounding differences by largest remainder, keeping the county count exact.
function distribute(weights, target) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map(weight => target * weight / sum);
  const counts = shares.map(Math.floor);
  const remaining = target - counts.reduce((a, b) => a + b, 0);
  const order = shares.map((value, index) => ({ index, fraction: value - counts[index] }));
  order.sort((a, b) => b.fraction - a.fraction);
  for (const { index } of order.slice(0, remaining)) counts[index] += 1;
  return counts;
}

export function isPresetState(id) {
  return Object.hasOwn(presetNames, id);
}

// Keep the larger nationwide collection out of the game’s initial download.
export const presetSeed = id => `${id}-preset-v2`;

export async function loadPresetData(id, fetchPreset) {
  if (!isPresetState(id)) throw new Error('Unknown state preset');
  if (Object.hasOwn(PRESET_STATES, id)) return PRESET_STATES[id];
  if (fetchPreset) return fetchPreset(id);
  if (loadedPresets.has(id)) return loadedPresets.get(id);
  const url = new URL(`./preset-data/expanded/${id}.json`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${presetNames[id]}`);
  const data = await response.json();
  loadedPresets.set(id, data);
  return data;
}

// Check playability without changing any county vote totals.
function referenceFor(random, points, neighbors, totals, districtCount) {
  for (let i = 0; i < 24; i += 1) {
    const reference = buildReferencePlan(random, points, neighbors, totals, districtCount);
    if (!reference) continue;
    const spread = Math.max(...reference.factors) / Math.min(...reference.factors);
    if (spread < 1.09) return reference;
  }
  throw new Error('Could not balance the geographic preset');
}

export function presetReturns(id, year, data) {
  return data.returns?.[year] ?? (year === 2020 ? countyVotes2020[id] : countyVotes[id]);
}

export function countyTurnout(data, returns) {
  const groups = new Map();
  data.counties.forEach((code, i) => {
    if (!groups.has(code)) groups.set(code, []);
    groups.get(code).push(i);
  });
  return Object.entries(returns).map(([code, [democratic, republican]]) => {
    const indices = groups.get(code);
    const turnout = distribute(indices.map(i => data.regions[i][1]), democratic + republican);
    return { code, indices, turnout, democratic, republican };
  });
}

export function getPresetVotes(id, electionYear = 2024, data = PRESET_STATES[id]) {
  if (!isPresetState(id) || !data) throw new Error('Unknown or unloaded state preset');
  const { outline, regions } = data;
  const returns = presetReturns(id, electionYear, data);
  const seed = presetSeed(id);
  const points = regions.map(([, , , center]) => center);
  const totals = Array(regions.length).fill(0);
  const sideA = Array(regions.length).fill(0);
  for (const { code, indices, turnout, democratic, republican } of countyTurnout(data, returns)) {
    // Compare density locally so urban neighborhoods and rural towns can
    // differ even when their county as a whole leans strongly to one side.
    const localDensity = indices.map((i, j) => turnout[j] / regions[i][2]);
    const median = [...localDensity].sort((a, b) => a - b)[Math.floor(indices.length / 2)];
    const layout = {
      outline: outline[0],
      points: indices.map(i => points[i]),
      totals: turnout,
      densityIndex: localDensity.map(value => value / median),
    };
    const model = splitVoters(layout, createRandom(`${seed}|${code}`), { target: democratic / (democratic + republican) });
    const democrats = distribute(model.sideA, democratic);
    indices.forEach((index, j) => {
      sideA[index] = democrats[j];
      totals[index] = turnout[j];
    });
  }
  return { totals, sideA };
}

export function generatePresetState(id, electionYear = 2024, data = PRESET_STATES[id]) {
  const { totals, sideA } = getPresetVotes(id, electionYear, data);
  const { name, outline, regions, counties, places, districtCount, squareMilesPerPixel, geography } = data;
  const seed = presetSeed(id);
  const random = createRandom(seed);
  const points = regions.map(([, , , center]) => center);
  const neighbors = regions.map(([, , , , adjacent]) => adjacent);
  const statewideShareA = sideA.reduce((a, b) => a + b) / totals.reduce((a, b) => a + b);
  const texasReference = electionYear === 2020 ? texasPlan2020 : texasPlan;
  const plan = data.plans?.[electionYear] ?? (id === 'texas' ? texasReference
    : referenceFor(random, points, neighbors, totals, districtCount).plan);
  const density = regions.map(([, , area], i) => totals[i] / (area * squareMilesPerPixel));
  const medianDensity = [...density].sort((a, b) => a - b)[Math.floor(density.length / 2)];
  const densityIndex = density.map(value => value / medianDensity);
  const precincts = regions.map(([regionName, , area, center, adjacent, rings], i) => ({
    id: precinctId(i),
    index: i,
    name: regionName,
    county: counties[i],
    polygon: rings[0],
    extraRings: rings.slice(1),
    center,
    seedPoint: center,
    neighbors: adjacent.map(precinctId),
    area,
    density: Math.max(1, Math.round(density[i])),
    densityIndex: densityIndex[i],
    type: classifyDensity(densityIndex[i]),
    totalVoters: totals[i],
    sideAVoters: sideA[i],
    sideBVoters: totals[i] - sideA[i],
  }));
  const referencePlan = Object.fromEntries(precincts.map((precinct, i) => [precinct.id, plan[i] + 1]));
  const grid = sampleRegionGrid(regions.map(region => region[5]), 2);
  return {
    ...assembleState({
      seed, name, outline: outline[0], statewideShareA, grid, precincts, referencePlan, districtCount, attempts: 1,
    }),
    preset: id,
    geographic: true,
    geography,
    electionYear,
    countyResults: true,
    outlineRings: outline.slice(1),
    places,
  };
}
