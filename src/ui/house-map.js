import { countyHousePollClose, originalHousePollClose } from '../house-poll-closing.js';
import { twoPartyMargin } from '../house-election.js';
import { houseVotes2024 } from '../preset-data/us-house-votes-2024-on-2026.js';
import { createHouseElection } from './house-election.js';
import { houseProfileRequest, openHouseSignIn } from './house-profile.js';
import { makeHousePlanShapes } from './house-plan-shapes.js';

const element = id => document.getElementById(`house-${id}`);
const canvas = element('map');
const context = canvas.getContext('2d');
const statePicker = element('state');
const districtPicker = element('district');
const status = element('selection');
const profileStatus = element('profile-status');
const login = element('profile-login');
const restore = element('restore');
const openPlan = element('open-plan');
const zoomIn = element('in');
const zoomOut = element('out');
const reset = element('reset');
const width = canvas.width;
const height = canvas.height;
const maxZoom = 90;

function initialize({ states, districts: records, outlines }) {
  const districts = records.map(([code, number, score, bounds, path]) => {
    const key = `${code}-${number}`;
    const [democratic, republican] = houseVotes2024[key];
    const turnout = democratic + republican;
    return { code, number, score, bounds, shape: new Path2D(path), key, democratic, turnout,
      baselineMargin: twoPartyMargin({ democratic, turnout }), pollClose: originalHousePollClose(code, number) };
  });
  const borders = outlines.map(path => new Path2D(path));
  const originals = new Map(Object.keys(states).map(code => [code, districts.filter(d => d.code === code)]));
  const slug = name => name.toLowerCase().replaceAll(' ', '-');
  const codes = new Map(Object.entries(states).map(([code, name]) => [slug(name), code]));
  let personal = new Map();
  let profileGeneration = 0;
  const districtsFor = code => personal.get(code)?.districts ?? originals.get(code) ?? [];
  const currentDistricts = () => [...originals.keys()].flatMap(districtsFor);
  const boundsByState = new Map([...originals].map(([code, entries]) => [code, [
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
    function drawDistrict(district) {
      const [x1, y1, x2, y2] = district.bounds;
      if (x2 < left || x1 > right || y2 < top || y1 > bottom) return;
      context.fillStyle = election.color(district);
      context.fill(district.shape, 'evenodd');
      const flipped = election.flipped(district);
      context.strokeStyle = flipped ? '#daa520' : '#526171';
      context.lineWidth = (flipped ? 1.45 : 0.62) / view.scale;
      context.stroke(district.border ?? district.shape);
    }
    for (const district of districts) {
      if (!personal.has(district.code)) drawDistrict(district);
    }
    for (const plan of personal.values()) {
      const [x1, y1, x2, y2] = plan.frame;
      if (x2 < left || x1 > right || y2 < top || y1 > bottom) continue;
      context.save();
      context.clip(plan.clip, 'evenodd');
      context.fillStyle = '#e3e6e9';
      context.fillRect(x1, y1, x2 - x1, y2 - y1);
      for (const district of plan.districts) drawDistrict(district);
      context.restore();
    }
    context.lineWidth = 1.35 / view.scale;
    context.strokeStyle = '#2a5a57';
    for (const border of borders) context.stroke(border);
    if (selected) {
      context.strokeStyle = '#073e3a';
      context.lineWidth = 2 / view.scale;
      context.save();
      if (selected.clip) context.clip(selected.clip, 'evenodd');
      context.stroke(selected.border ?? selected.shape);
      context.restore();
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
    const entries = districtsFor(code);
    const plan = personal.get(code)?.plan;
    restore.hidden = openPlan.hidden = !plan;
    if (plan) openPlan.href = `/?state=${encodeURIComponent(plan.state)}&house-plan=1`;
    districtPicker.replaceChildren(new Option(code ? 'Choose a district' : 'Select a state first', ''));
    for (const district of entries) districtPicker.add(new Option(districtName(district), district.key));
    districtPicker.disabled = !code;
    status.textContent = code
      ? `${states[code]} · ${entries.length} voting ${entries.length === 1 ? 'district' : 'districts'}${personal.has(code) ? ' · Your plan' : ''}`
      : 'Showing all 435 voting districts.';
    scheduleDraw();
  }

  function showDistrictDetails(district) {
    const compactness = district.score === undefined ? '' : ` · Compactness ${district.score} / 100`;
    status.textContent = `${states[district.code]} · ${districtName(district)}${district.custom ? ' · Your plan' : ''} · ${election.describe(district)}${compactness}`;
  }

  function selectDistrict(district) {
    if (statePicker.value !== district.code) pickState(district.code);
    selected = district;
    districtPicker.value = district.key;
    showDistrictDetails(district);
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
    const district = districtsFor(statePicker.value).find(d => d.key === districtPicker.value);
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
    const district = currentDistricts().find(({ bounds: [x1, y1, x2, y2], shape, clip }) =>
      x >= x1 && x <= x2 && y >= y1 && y <= y2 && context.isPointInPath(shape, x, y, 'evenodd') &&
      (!clip || context.isPointInPath(clip, x, y, 'evenodd')));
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

  function updatePersonal(plans) {
    if (plans.size === personal.size &&
        [...plans].every(([code, entry]) => personal.get(code)?.plan.revision === entry.plan.revision)) return;
    personal = plans;
    election.reset();
    for (const option of statePicker.options) {
      if (option.value) option.textContent = `${states[option.value]}${personal.has(option.value) ? ' · Your plan' : ''}`;
    }
    const previousKey = selected?.key;
    pickState(statePicker.value);
    const match = districtsFor(statePicker.value).find(district => district.key === previousKey);
    if (match) selectDistrict(match);
  }

  const election = createHouseElection({
    districts: currentDistricts,
    onStart: resetView,
    onUpdate() {
      if (selected) showDistrictDetails(selected);
      scheduleDraw();
    },
  });

  async function refreshProfile(clearFirst = false) {
    const token = ++profileGeneration;
    election.setLoading(true);
    if (clearFirst) updatePersonal(new Map());
    login.hidden = true;
    profileStatus.textContent = 'Checking your profile for state plans…';
    try {
      const { plans } = await houseProfileRequest();
      if (token !== profileGeneration) return;
      const presets = plans.length ? await import('../preset-state.js') : null;
      if (token !== profileGeneration) return;
      const replacements = await Promise.allSettled(plans.map(async plan => {
        const code = codes.get(plan.state);
        const data = await presets.loadPresetData(plan.state);
        if (!code || plan.seed !== presets.presetSeed(plan.state) || plan.assignments.length !== data.regions.length ||
            originals.get(code).length !== data.districtCount) throw new Error('This state plan needs to be updated');
        const entry = makeHousePlanShapes(code, data, plan, boundsByState.get(code), originals.get(code));
        const { totals, sideA } = presets.getPresetVotes(plan.state, 2024, data);
        for (const district of entry.districts) {
          district.precinctVotes = [];
          district.turnout = 0;
          district.democratic = 0;
          district.pollClose = 0;
        }
        plan.assignments.forEach((number, i) => {
          const precinct = { turnout: totals[i], democratic: sideA[i] };
          const district = entry.districts[number - 1];
          district.precinctVotes.push(precinct);
          district.turnout += precinct.turnout;
          district.democratic += precinct.democratic;
          district.pollClose = Math.max(district.pollClose, countyHousePollClose(code, data.counties[i]));
        });
        for (const district of entry.districts) district.baselineMargin = twoPartyMargin(district);
        return [code, { ...entry, plan }];
      }));
      if (token !== profileGeneration) return;
      const available = replacements.filter(result => result.status === 'fulfilled').map(result => result.value);
      const count = available.length;
      updatePersonal(new Map(available));
      profileStatus.textContent = replacements.length !== count
        ? 'Some profile plans could not be shown. Open those state maps in Gerry and add them again.'
        : count
          ? `${count} ${count === 1 ? 'state uses your districts' : 'states use your districts'}.`
          : 'Finish a real-state plan in Gerry and add it here from your profile.';
    } catch (error) {
      if (token !== profileGeneration) return;
      if (error.status === 401) updatePersonal(new Map());
      login.hidden = error.status !== 401;
      profileStatus.textContent = login.hidden ? error.message : 'Sign in to see the districts saved to your profile.';
    } finally {
      if (token === profileGeneration) election.setLoading(false);
    }
  }

  login.addEventListener('click', openHouseSignIn);
  restore.addEventListener('click', async () => {
    const replacement = personal.get(statePicker.value);
    if (!replacement || !window.confirm(`Restore the original districts for ${states[statePicker.value]} on your U.S. House map?`)) return;
    const token = profileGeneration;
    restore.disabled = true;
    try {
      await houseProfileRequest(replacement.plan.state, { method: 'DELETE', revision: replacement.plan.revision });
      if (token === profileGeneration) await refreshProfile();
    } catch (error) {
      if (token === profileGeneration) {
        if (error.status === 401) updatePersonal(new Map());
        profileStatus.textContent = error.message;
      }
    } finally {
      restore.disabled = false;
    }
  });

  window.addEventListener('shaurya:auth-changed', () => void refreshProfile(true));
  window.addEventListener('pageshow', event => { if (event.persisted) void refreshProfile(true); });
  statePicker.disabled = reset.disabled = false;
  const initial = codes.get(new URLSearchParams(location.search).get('state'));
  if (initial) {
    pickState(initial);
    fit(boundsByState.get(initial), maxZoom);
  } else resetView();
  void refreshProfile();
}

try {
  const response = await fetch('/src/preset-data/us-house-120.json');
  if (!response.ok) throw new Error(`House map data returned HTTP ${response.status}`);
  initialize(await response.json());
} catch (error) {
  console.error(error);
  status.textContent = 'The district map could not load. Reload the page to try again.';
}
