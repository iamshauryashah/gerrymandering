import { renderDistrictShapes } from './district-shapes.js';
import { MAX_SIMULATION_SWING, SIMULATION_RUNS, simulateElections } from '../election-simulator.js';

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
const number = new Intl.NumberFormat();

function chartCell(count, runs, color) {
  const cell = document.createElement('td');
  const bar = document.createElement('meter');
  bar.min = 0;
  bar.max = 100;
  bar.value = count * 100 / runs;
  bar.style.setProperty('--party-color', color);
  bar.setAttribute('aria-hidden', 'true');
  cell.append(bar, percent.format(count / runs));
  return cell;
}

function drawResults(dialog, matchup, result) {
  const { runs, sideA, sideB, majority, majorityA, majorityB } = result;
  const head = document.createElement('tr');
  for (const label of ['Seats won', matchup.sideA.name, matchup.sideB.name]) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    head.append(cell);
  }
  const table = dialog.querySelector('[data-role="simulation-results"] table');
  table.querySelector('thead').replaceChildren(head);

  const rows = [];
  for (let seats = 0; seats < sideA.length; seats += 1) {
    if (sideA[seats] === 0 && sideB[seats] === 0) continue;
    const row = document.createElement('tr');
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = String(seats);
    row.append(label, chartCell(sideA[seats], runs, matchup.sideA.shades[3]),
      chartCell(sideB[seats], runs, matchup.sideB.shades[3]));
    rows.push(row);
  }
  table.querySelector('tbody').replaceChildren(...rows);
  const noMajority = runs - majorityA - majorityB;
  dialog.querySelector('[data-role="simulation-summary"]').textContent =
    `In ${number.format(runs)} simulations, ${matchup.sideA.name} won a majority ${percent.format(majorityA / runs)} of the time and ${matchup.sideB.name} won a majority ${percent.format(majorityB / runs)}. Neither reached ${majority} seats in ${percent.format(noMajority / runs)} of runs.`;
  dialog.querySelector('[data-role="simulation-results"]').hidden = false;
}

export function createElectionSimulator(root, getCurrentMap) {
  const button = root.querySelector('[data-role="simulation-open"]');
  const dialog = root.querySelector('[data-role="simulation-dialog"]');
  if (!button || !dialog) return;

  const form = dialog.querySelector('form');
  const scope = dialog.querySelector('[data-role="simulation-scope"]');
  const results = dialog.querySelector('[data-role="simulation-results"]');
  const shapes = dialog.querySelector('[data-role="district-shapes"]');
  const runButton = form.querySelector('button[type="submit"]');
  const inputs = [...form.querySelectorAll('input[type="number"]')];
  for (const input of inputs) input.max = MAX_SIMULATION_SWING;
  runButton.textContent = `Run ${number.format(SIMULATION_RUNS)} simulations`;
  let current;

  button.addEventListener('click', () => {
    current = getCurrentMap();
    if (!current) return;
    const { state } = current;
    const filled = state.districts.filter(district => district.precinctIds.length).length;
    const unassigned = state.precincts.filter(precinct => state.assignments[precinct.id] == null).length;
    scope.textContent = filled === 0
      ? 'Assign at least one precinct to a district to run the simulator.'
      : `Testing ${filled} of ${state.districtCount} districts using the votes currently on your map.`;
    if (filled && unassigned) scope.textContent += ` ${number.format(unassigned)} unassigned precincts are excluded.`;
    form.hidden = filled === 0;
    results.hidden = true;
    renderDistrictShapes(shapes, state);
    dialog.showModal();
  });
  dialog.querySelector('[data-role="simulation-close"]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => button.focus());
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  form.addEventListener('input', () => { results.hidden = true; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!current || form.hidden) return;
    const [statewideSwing, precinctSwing] = inputs.map(input => input.valueAsNumber);
    drawResults(dialog, current.matchup, simulateElections(current.state, { statewideSwing, precinctSwing }));
  });
}
