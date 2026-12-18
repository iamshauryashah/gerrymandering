import { createRandom } from './random.js';
import { sampleRegionGrid } from './geometry.js';
import { assembleState, buildReferencePlan, classifyDensity, splitVoters } from './state-generator.js';
import illinois from './preset-data/illinois.js';
import georgia from './preset-data/georgia.js';

const PRESET_STATES = Object.freeze({ illinois, georgia });
const precinctId = index => `p${index + 1}`;

// FEC official 2024 presidential results, https://www.fec.gov/resources/cms-content/documents/2024presgeresults.pdf
const election = {
  illinois: { harris: 3062863, trump: 2449079 },
  georgia: { harris: 2548017, trump: 2663117 },
};

// Allocate rounding differences by largest remainder, keeping the statewide count exact.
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
  return Object.hasOwn(PRESET_STATES, id);
}

// Find a playable plan while keeping simulated turnout close to the Census population distribution.
function referenceFor(random, points, neighbors, raw, districtCount) {
  let best = null;
  let smallestSpread = Infinity;
  for (let i = 0; i < 24; i += 1) {
    const reference = buildReferencePlan(random, points, neighbors, raw, districtCount);
    if (!reference) continue;
    const spread = Math.max(...reference.factors) / Math.min(...reference.factors);
    if (spread < smallestSpread) {
      best = reference;
      smallestSpread = spread;
    }
    if (spread < 1.09) break;
  }
  if (!best) throw new Error('Could not balance the geographic preset');
  return { ...best, adjustTurnout: smallestSpread >= 1.09 };
}

export function generatePresetState(id) {
  if (!isPresetState(id)) throw new Error('Unknown state preset');
  const { name, outline, regions, counties, places, districtCount, squareMilesPerPixel } = PRESET_STATES[id];
  const seed = `${id}-preset-v2`;
  const random = createRandom(seed);
  const points = regions.map(([, , , center]) => center);
  const neighbors = regions.map(([, , , , adjacent]) => adjacent);
  const raw = regions.map(([, population]) => Math.max(1, Math.round(population / 2)));
  const reference = referenceFor(random, points, neighbors, raw, districtCount);
  const weights = reference.adjustTurnout
    ? raw.map((total, i) => Math.max(1, Math.round(total * reference.factors[reference.plan[i]])))
    : raw;
  const { harris, trump } = election[id];
  const statewideShareA = harris / (harris + trump);
  const totals = distribute(weights, harris + trump);
  const density = regions.map(([, , area], i) => totals[i] / (area * squareMilesPerPixel));
  const medianDensity = [...density].sort((a, b) => a - b)[Math.floor(density.length / 2)];
  const densityIndex = density.map(value => value / medianDensity);
  const model = splitVoters({ outline: outline[0], points, totals, densityIndex }, random, { target: statewideShareA });
  const sideA = distribute(model.sideA, harris);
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
  const referencePlan = Object.fromEntries(precincts.map((precinct, i) => [precinct.id, reference.plan[i] + 1]));
  const grid = sampleRegionGrid(regions.map(region => region[5]), 2);
  return {
    ...assembleState({
      seed, name, outline: outline[0], statewideShareA, grid, precincts, referencePlan, districtCount, attempts: 1,
    }),
    preset: id,
    geographic: true,
    electionYear: 2024,
    outlineRings: outline.slice(1),
    places,
  };
}
