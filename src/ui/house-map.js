const element = id => document.getElementById(`house-${id}`);
const canvas = element('map');
const context = canvas.getContext('2d');
const statePicker = element('state');
const districtPicker = element('district');
const status = element('selection');
const zoomIn = element('in');
const zoomOut = element('out');
const reset = element('reset');
const width = canvas.width;
const height = canvas.height;
const maxZoom = 90;

function initialize({ states, districts: records, outlines }) {
  const districts = records.map(([code, number, score, bounds, path]) => ({
    code, number, score, bounds, shape: new Path2D(path), key: `${code}-${number}`,
  }));
  const borders = outlines.map(path => new Path2D(path));
  const byState = new Map(Object.keys(states).map(code => [code, districts.filter(d => d.code === code)]));
  const boundsByState = new Map([...byState].map(([code, entries]) => [code, [
    Math.min(...entries.map(d => d.bounds[0])),
    Math.min(...entries.map(d => d.bounds[1])),
    Math.max(...entries.map(d => d.bounds[2])),
    Math.max(...entries.map(d => d.bounds[3])),
  ]]));
  for (const [code, name] of Object.entries(states).sort((a, b) => a[1].localeCompare(b[1]))) {
    statePicker.add(new Option(name, code));
  }

  let selected = null;
  let view = { scale: 1, x: 0, y: 0 };
  let frame = 0;
  let drag = null;

  const districtName = district => district.number ? `District ${district.number}` : 'At-large district';

  function redraw() {
    frame = 0;
    context.resetTransform();
    context.clearRect(0, 0, width, height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    const left = -view.x / view.scale;
    const top = -view.y / view.scale;
    const right = left + width / view.scale;
    const bottom = top + height / view.scale;
    for (const district of districts) {
      const [x1, y1, x2, y2] = district.bounds;
      if (x2 < left || x1 > right || y2 < top || y1 > bottom) continue;
      context.fillStyle = district === selected ? '#22a89b'
        : district.code === statePicker.value ? '#acdcd5' : '#d0e7e2';
      context.fill(district.shape, 'evenodd');
      context.strokeStyle = '#547b77';
      context.lineWidth = 0.62 / view.scale;
      context.stroke(district.shape);
    }
    context.lineWidth = 1.35 / view.scale;
    context.strokeStyle = '#2a5a57';
    for (const border of borders) context.stroke(border);
    if (selected) {
      context.strokeStyle = '#073e3a';
      context.lineWidth = 2 / view.scale;
      context.stroke(selected.shape);
    }
    if (view.scale < 1.5) {
      context.fillStyle = '#345c58';
      context.font = '600 14px system-ui';
      context.fillText('Alaska', 29, 472);
      context.fillText('Hawaii', 282, 493);
    }
    zoomIn.disabled = view.scale >= maxZoom;
    zoomOut.disabled = view.scale <= 1;
  }

  function scheduleDraw() {
    if (!frame) frame = requestAnimationFrame(redraw);
  }

  function move(scale, x, y) {
    view = {
      scale,
      x: Math.max(width * (1 - scale), Math.min(0, x)),
      y: Math.max(height * (1 - scale), Math.min(0, y)),
    };
    scheduleDraw();
  }

  function zoom(factor) {
    const scale = Math.min(maxZoom, Math.max(1, view.scale * factor));
    const ratio = scale / view.scale;
    move(scale, width / 2 + (view.x - width / 2) * ratio, height / 2 + (view.y - height / 2) * ratio);
  }

  function fit([x1, y1, x2, y2], maxScale) {
    const scale = Math.min(maxScale, Math.max(1, Math.min(width * 0.8 / (x2 - x1), height * 0.8 / (y2 - y1))));
    move(scale, width / 2 - (x1 + x2) * scale / 2, height / 2 - (y1 + y2) * scale / 2);
  }

  function pickState(code) {
    selected = null;
    statePicker.value = code;
    const entries = byState.get(code) ?? [];
    districtPicker.replaceChildren(new Option(code ? 'Choose a district' : 'Select a state first', ''));
    for (const district of entries) districtPicker.add(new Option(districtName(district), district.key));
    districtPicker.disabled = !code;
    status.textContent = code
      ? `${states[code]} · ${entries.length} voting ${entries.length === 1 ? 'district' : 'districts'}`
      : 'Showing all 435 voting districts.';
    scheduleDraw();
  }

  function selectDistrict(district) {
    if (statePicker.value !== district.code) pickState(district.code);
    selected = district;
    districtPicker.value = district.key;
    status.textContent = `${states[district.code]} · ${districtName(district)} · Compactness ${district.score} / 100`;
    scheduleDraw();
  }

  function resetView() {
    pickState('');
    move(1, 0, 0);
  }

  statePicker.addEventListener('change', () => {
    const code = statePicker.value;
    if (!code) return resetView();
    pickState(code);
    fit(boundsByState.get(code), maxZoom);
  });
  districtPicker.addEventListener('change', () => {
    const district = byState.get(statePicker.value).find(d => d.key === districtPicker.value);
    if (!district) {
      pickState(statePicker.value);
      fit(boundsByState.get(statePicker.value), maxZoom);
      return;
    }
    selectDistrict(district);
    fit(district.bounds, maxZoom);
  });
  zoomIn.addEventListener('click', () => zoom(1.6));
  zoomOut.addEventListener('click', () => zoom(1 / 1.6));
  reset.addEventListener('click', resetView);

  function position(event) {
    const rect = canvas.getBoundingClientRect();
    return [(event.clientX - rect.left) * width / rect.width, (event.clientY - rect.top) * height / rect.height];
  }

  canvas.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0) return;
    const [x, y] = position(event);
    drag = { id: event.pointerId, x, y, start: { ...view }, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const [x, y] = position(event);
    const dx = x - drag.x;
    const dy = y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    canvas.classList.add('is-dragging');
    move(view.scale, drag.start.x + dx, drag.start.y + dy);
  });
  canvas.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId || drag.moved) return;
    const [screenX, screenY] = position(event);
    const x = (screenX - view.x) / view.scale;
    const y = (screenY - view.y) / view.scale;
    context.save();
    context.resetTransform();
    const district = districts.find(({ bounds: [x1, y1, x2, y2], shape }) =>
      x >= x1 && x <= x2 && y >= y1 && y <= y2 && context.isPointInPath(shape, x, y, 'evenodd'));
    context.restore();
    if (district) selectDistrict(district);
  });
  canvas.addEventListener('lostpointercapture', () => {
    drag = null;
    canvas.classList.remove('is-dragging');
  });
  canvas.addEventListener('keydown', event => {
    const shifts = { ArrowLeft: [45, 0], ArrowRight: [-45, 0], ArrowUp: [0, 45], ArrowDown: [0, -45] };
    if (event.key === '+' || event.key === '=') zoom(1.6);
    else if (event.key === '-') zoom(1 / 1.6);
    else if (event.key === 'Home') resetView();
    else if (Object.hasOwn(shifts, event.key)) {
      const [dx, dy] = shifts[event.key];
      move(view.scale, view.x + dx, view.y + dy);
    } else return;
    event.preventDefault();
  });

  statePicker.disabled = reset.disabled = false;
  resetView();
}

try {
  const response = await fetch('/src/preset-data/us-house-119.json');
  if (!response.ok) throw new Error(`House map data returned HTTP ${response.status}`);
  initialize(await response.json());
} catch (error) {
  console.error(error);
  status.textContent = 'The district map could not load. Reload the page to try again.';
}
