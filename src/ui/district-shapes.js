import { measureDistrictShapes } from '../district-compactness.js';

const formatScore = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function drawSilhouette(shape) {
  const canvas = document.createElement('canvas');
  canvas.width = 144;
  canvas.height = 80;
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d');
  if (!context) return canvas;

  const width = shape.right - shape.left;
  const height = shape.bottom - shape.top;
  const scale = Math.min((canvas.width - 8) / width, (canvas.height - 8) / height);
  const offsetX = (canvas.width - scale * width) / 2;
  const offsetY = (canvas.height - scale * height) / 2;
  context.setTransform(scale, 0, 0, scale, offsetX, offsetY);
  context.fillStyle = '#186465';
  context.beginPath();
  for (const [start, row, length] of shape.spans) {
    context.rect(start - shape.left, row - shape.top, length, 1);
  }
  context.fill();
  return canvas;
}

export function renderDistrictShapes(panel, state) {
  const rows = measureDistrictShapes(state).map(shape => {
    const row = document.createElement('tr');
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = `District ${shape.number}`;
    const outline = document.createElement('td');
    outline.append(drawSilhouette(shape));
    const score = document.createElement('td');
    const bar = document.createElement('meter');
    bar.min = 0;
    bar.max = 100;
    bar.value = shape.score;
    bar.setAttribute('aria-hidden', 'true');
    score.append(bar, `${formatScore.format(shape.score)} / 100`);
    row.append(label, outline, score);
    return row;
  });
  panel.querySelector('tbody').replaceChildren(...rows);
  panel.hidden = rows.length === 0;
}
