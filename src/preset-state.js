import { createRandom } from './random.js';
import { PRESET_STATES } from './preset-outlines.js';
import {
  assemblePrecincts, assembleState, baselineFor, buildLayout, createCityField, createTowns, generateNames, splitVoters,
} from './state-generator.js';

export function isPresetState(id) {
  return Object.hasOwn(PRESET_STATES, id);
}

// A fixed random stream keeps the simulated precincts and votes reproducible.
export function generatePresetState(id) {
  if (!isPresetState(id)) throw new Error('Unknown state preset');
  const { name, outline, districtCount } = PRESET_STATES[id];
  const seed = `${id}-preset-v1`;
  const random = createRandom(seed);
  const baseline = baselineFor(seed);
  const weightAt = createCityField([], createTowns(random, outline));
  for (let attempt = 1; attempt <= 20; attempt += 1) {
    const layout = buildLayout(random, { outline, weightAt, baseline, precinctCount: 500, districtCount });
    if (!layout) continue;
    const { sideA, statewideShareA } = splitVoters(layout, random, { target: 0.5 });
    const names = generateNames(random, layout.points.length);
    const { precincts, referencePlan } = assemblePrecincts(layout, sideA, names);
    return {
      ...assembleState({
        seed, name, outline, statewideShareA, grid: layout.grid, precincts, referencePlan,
        districtCount, attempts: attempt, baseline,
      }),
      preset: id,
    };
  }
  throw new Error(`Could not load the ${name} map`);
}
