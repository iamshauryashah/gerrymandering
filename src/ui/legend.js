import { TIE_COLOR, COLOR_MARGIN_STOPS } from '../matchups.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function renderLegend(container, matchup) {
  const heading = el('h2', '', 'Legend');
  const rows = el('dl', 'legend-rows');
  for (const side of [matchup.sideA, matchup.sideB]) {
    const dt = el('dt');
    const shades = el('span', 'legend-shades');
    shades.setAttribute('aria-hidden', 'true');
    shades.style.background = `linear-gradient(to right, ${side.shades.map((shade, i) => `${shade} ${COLOR_MARGIN_STOPS[i]}%`).join(', ')})`;
    dt.append(shades, el('span', '', `${side.name} lead`));
    rows.append(dt);
  }
  const tie = el('dt');
  const tieSwatch = el('span', 'swatch');
  tieSwatch.style.background = TIE_COLOR;
  tie.append(tieSwatch, el('span', '', 'Tie'));
  rows.append(tie);
  const empty = el('dt');
  empty.append(el('span', 'swatch empty'), el('span', '', 'Empty district'));
  rows.append(empty);
  const note = el('p', 'legend-note', 'Color changes smoothly with the vote margin, from a near tie (light) to a 100-point lead (dark). Districts are shaded by their overall result. Hover a district (or its row) to see its precincts\' own colors. Precincts without a district show their own color with dots.');
  container.replaceChildren(heading, rows, note);
}
