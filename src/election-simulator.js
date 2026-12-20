import { randomBetween } from './random.js';

export const SIMULATION_RUNS = 1000;
export const MAX_SIMULATION_SWING = 30;

// Each trial has one shared swing and an independent swing for every assigned
// precinct. Turnout and district assignments are held fixed.
export function simulateElections(state, {
  runs = SIMULATION_RUNS, statewideSwing = 4, precinctSwing = 8, random = Math.random,
} = {}) {
  const precincts = state.precincts
    .map(precinct => ({
      district: state.assignments[precinct.id],
      turnout: precinct.totalVoters,
      shareA: precinct.sideAVoters / precinct.totalVoters,
    }))
    .filter(precinct => precinct.district != null);
  const districtNumbers = [...new Set(precincts.map(precinct => precinct.district))];
  const majority = Math.floor(state.districtCount / 2) + 1;
  const sideA = Array(districtNumbers.length + 1).fill(0);
  const sideB = Array(districtNumbers.length + 1).fill(0);
  const districtMargin = new Float64Array(state.districtCount + 1);
  let majorityA = 0;
  let majorityB = 0;

  for (let run = 0; run < runs; run += 1) {
    districtMargin.fill(0);
    const sharedShift = randomBetween(random, -statewideSwing, statewideSwing) / 100;
    for (const { district, turnout, shareA } of precincts) {
      const localShift = randomBetween(random, -precinctSwing, precinctSwing) / 100;
      const shiftedShare = Math.max(0, Math.min(1, shareA + sharedShift + localShift));
      const votesA = Math.round(turnout * shiftedShare);
      districtMargin[district] += 2 * votesA - turnout;
    }

    let seatsA = 0;
    let seatsB = 0;
    for (const district of districtNumbers) {
      if (districtMargin[district] > 0) seatsA += 1;
      if (districtMargin[district] < 0) seatsB += 1;
    }
    sideA[seatsA] += 1;
    sideB[seatsB] += 1;
    if (seatsA >= majority) majorityA += 1;
    if (seatsB >= majority) majorityB += 1;
  }

  return { runs, sideA, sideB, majority, majorityA, majorityB };
}
