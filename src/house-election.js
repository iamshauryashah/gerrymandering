import { randomBetween } from './random.js';

export const HOUSE_MAJORITY = 218;

export function twoPartyMargin({ democratic, turnout }) {
  return (2 * democratic / turnout - 1) * 100;
}

export function houseWinner(margin) {
  return margin === 0 ? 'tied' : margin > 0 ? 'democratic' : 'republican';
}

export function simulateHouseElection(districts, {
  nationalSwing = 4, stateSwing = 2, districtSwing = 4, precinctSwing = 8, random = Math.random,
} = {}) {
  const swing = range => randomBetween(random, -range, range) / 100;
  const national = swing(nationalSwing);
  const states = new Map();
  const results = new Map();
  for (const district of districts) {
    if (!states.has(district.code)) states.set(district.code, swing(stateSwing));
    const shared = national + states.get(district.code) + swing(districtSwing);
    const { turnout, democratic, precinctVotes } = district;
    const original = twoPartyMargin(district);
    let shifted = 0;
    for (const precinct of precinctVotes ?? [district]) {
      const local = precinctVotes ? swing(precinctSwing) : 0;
      const share = precinct.democratic / precinct.turnout + shared + local;
      shifted += Math.round(precinct.turnout * Math.max(0, Math.min(1, share)));
    }
    const margin = shifted === democratic ? original : twoPartyMargin({ democratic: shifted, turnout });
    const winner = houseWinner(margin);
    results.set(district.key, {
      margin, swing: margin - original, winner, flipped: winner !== 'tied' && houseWinner(original) !== winner,
    });
  }
  return results;
}
