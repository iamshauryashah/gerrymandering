import { getResultColor } from '../formatters.js';
import { HOUSE_MAJORITY, houseWinner, simulateHouseElection, twoPartyMargin } from '../house-election.js';
import { MATCHUPS } from '../matchups.js';
import { formatHousePollClose, houseClosingWaves } from '../house-poll-closing.js';

const pendingColor = '#e3e6e9';
const matchup = MATCHUPS[0];

function marginColor(margin) {
  return getResultColor(margin === 0 ? 'tie' : margin > 0 ? 'sideA' : 'sideB', Math.abs(margin), matchup);
}

function marginLabel(margin) {
  if (margin === 0) return 'Tied';
  const size = Math.abs(margin);
  const value = size < 0.1 ? '<0.1' : size.toFixed(1);
  return `${margin > 0 ? 'D' : 'R'} +${value}`;
}

export function createHouseElection({ districts, onStart, onUpdate }) {
  const element = name => document.getElementById(`house-${name}`);
  const run = element('simulate');
  const view = element('election-view');
  const legend = element('election-legend');
  const tally = element('election-tally');
  const clock = element('election-clock');
  const announcement = element('election-announcement');
  const bar = element('seat-bar');
  const seatBars = [...bar.querySelectorAll('span')];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let results = new Map();
  let waveTimer = 0;
  let loading = false;
  let active = false;

  function updateTally() {
    const entries = districts();
    const baseline = view.value === 'baseline';
    const counts = { democratic: 0, republican: 0, tied: 0 };
    for (const district of entries) {
      const winner = baseline ? houseWinner(district.baselineMargin) : results.get(district.key)?.winner;
      if (winner) counts[winner] += 1;
    }
    const called = counts.democratic + counts.republican + counts.tied;
    const summary = `Democrats ${counts.democratic} · Republicans ${counts.republican}` +
      (counts.tied ? ` · ${counts.tied} tied` : '');
    const majority = counts.democratic >= HOUSE_MAJORITY ? 'Democratic majority'
      : counts.republican >= HOUSE_MAJORITY ? 'Republican majority' : 'No majority';
    tally.textContent = baseline ? `2024 baseline · ${summary}` : called < entries.length
      ? `${summary} · ${called} of ${entries.length} districts reported`
      : `${summary} · ${majority}`;
    const [blue, red] = seatBars;
    blue.style.width = `${100 * counts.democratic / entries.length}%`;
    red.style.width = `${100 * counts.republican / entries.length}%`;
    legend.textContent = view.value === 'swing'
      ? 'Blue swung Democratic. Red swung Republican. Darker means a larger swing. Gold outlines mark flips.'
      : `Blue means a Democratic lead. Red means a Republican lead. Darker means a larger margin.${baseline ? '' : ' Gold outlines mark flips.'}`;
  }

  function refresh() {
    updateTally();
    onUpdate();
  }

  function setLoading(value) {
    loading = value;
    run.disabled = loading || active;
  }

  function reset() {
    clearTimeout(waveTimer);
    waveTimer = 0;
    clock.hidden = true;
    active = false;
    results = new Map();
    view.value = 'baseline';
    view.options[1].disabled = view.options[2].disabled = true;
    announcement.textContent = '';
    setLoading(loading);
    refresh();
  }

  run.addEventListener('click', () => {
    if (active || loading) return;
    const entries = districts();
    const outcomes = simulateHouseElection(entries);
    const waves = houseClosingWaves(entries);
    results = new Map();
    active = true;
    setLoading(loading);
    view.options[1].disabled = view.options[2].disabled = false;
    view.value = 'result';
    announcement.textContent = '';
    clock.hidden = false;
    clock.textContent = formatHousePollClose(waves[0][0] - 30);
    onStart();
    refresh();

    let waveIndex = 0;
    function reportWave() {
      const [minutes, keys] = waves[waveIndex++];
      clock.textContent = formatHousePollClose(minutes);
      for (const key of keys) results.set(key, outcomes.get(key));
      refresh();
      if (waveIndex < waves.length) {
        waveTimer = setTimeout(reportWave, reduceMotion.matches ? 300 : 720);
        return;
      }
      waveTimer = 0;
      active = false;
      setLoading(loading);
      const flips = [...outcomes.values()].filter(result => result.flipped).length;
      announcement.textContent = `Simulation complete. ${flips} ${flips === 1 ? 'district flipped' : 'districts flipped'}.`;
    }
    waveTimer = setTimeout(reportWave, 380);
  });
  view.addEventListener('change', refresh);
  updateTally();

  return {
    reset,
    setLoading,
    color(district) {
      if (view.value === 'baseline') return marginColor(district.baselineMargin);
      const result = results.get(district.key);
      if (!result) return pendingColor;
      return marginColor(view.value === 'swing' ? result.swing * 3 : result.margin);
    },
    flipped(district) {
      return view.value !== 'baseline' && results.get(district.key)?.flipped;
    },
    describe(district) {
      const baseline = `2024 two-party margin ${marginLabel(district.baselineMargin)} · Polls close ${formatHousePollClose(district.pollClose)}`;
      if (view.value === 'baseline') return baseline;
      const result = results.get(district.key);
      if (!result) return `${baseline} · Awaiting simulated result`;
      const direction = result.swing === 0 ? 'No swing'
        : `${Math.abs(result.swing).toFixed(1)} pts toward ${result.swing > 0 ? 'Democrats' : 'Republicans'}`;
      return `${baseline} · Simulated margin ${marginLabel(result.margin)} · ${direction}${result.flipped ? ' · Flipped' : ''}`;
    },
  };
}
