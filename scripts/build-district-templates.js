// Fit the nationwide 2026 House districts to the editor's indivisible map areas.
// Iowa uses the county assignments in Iowa Code §40.1.
import { readFileSync, writeFileSync } from 'node:fs';
import { connectedComponents, pointInPolygon } from '../src/geometry.js';
import { loadPresetData, presetNames } from '../src/preset-state.js';

const dataFile = name => new URL(`../src/preset-data/${name}`, import.meta.url);
const readJSON = name => JSON.parse(readFileSync(dataFile(name), 'utf8'));
const house = readJSON('us-house-120.json');

// https://www.legis.iowa.gov/docs/code/2026/40.pdf
const iowaDistricts = [
  'Cedar|Clinton|Des Moines|Henry|Iowa|Jackson|Jasper|Jefferson|Johnson|Jones|Keokuk|Lee|Louisa|Mahaska|Marion|Muscatine|Scott|Van Buren|Warren|Washington',
  'Allamakee|Benton|Black Hawk|Bremer|Buchanan|Butler|Cerro Gordo|Chickasaw|Clayton|Delaware|Dubuque|Fayette|Floyd|Grundy|Hardin|Howard|Linn|Mitchell|Poweshiek|Tama|Winneshiek|Worth',
  'Adair|Adams|Appanoose|Cass|Clarke|Dallas|Davis|Decatur|Greene|Guthrie|Lucas|Madison|Monroe|Montgomery|Page|Polk|Ringgold|Taylor|Union|Wapello|Wayne',
  "Audubon|Boone|Buena Vista|Calhoun|Carroll|Cherokee|Clay|Crawford|Dickinson|Emmet|Franklin|Fremont|Hamilton|Hancock|Harrison|Humboldt|Ida|Kossuth|Lyon|Marshall|Mills|Monona|O'Brien|Osceola|Palo Alto|Plymouth|Pocahontas|Pottawattamie|Sac|Shelby|Sioux|Story|Webster|Winnebago|Woodbury|Wright",
].map(names => new Set(names.split('|')));

function distanceToBoundary([x, y], rings) {
  let nearest = Infinity;
  for (const ring of rings) {
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      nearest = Math.min(nearest, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
    });
  }
  return nearest;
}

function fitAssignments(data, rows) {
  const xs = data.outline.flatMap(ring => ring.map(p => p[0]));
  const ys = data.outline.flatMap(ring => ring.map(p => p[1]));
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const x1 = Math.min(...rows.map(row => row[3][0])), y1 = Math.min(...rows.map(row => row[3][1]));
  const x2 = Math.max(...rows.map(row => row[3][2])), y2 = Math.max(...rows.map(row => row[3][3]));
  const districts = rows.map(([, number, , , path]) => ({
    number, rings: [...path.matchAll(/M([^Z]+)Z/g)].map(([, ring]) => ring.split('L').map(p => p.split(',').map(Number))),
  }));
  return data.regions.map(([, , , [x, y]]) => {
    const p = [x1 + (x - left) * (x2 - x1) / (right - left), y1 + (y - top) * (y2 - y1) / (bottom - top)];
    const match = districts.find(({ rings }) => rings.reduce((inside, ring) => inside !== pointInPolygon(p, ring), false));
    if (match) return match.number;
    return districts.map(d => [d.number, distanceToBoundary(p, d.rings)]).sort((a, b) => a[1] - b[1])[0][0];
  });
}

// Rounding a boundary to whole map areas can cut off small pieces. Keep each
// district's largest component, then attach stray areas across a shared edge.
function attachStrayAreas(data, fitted) {
  const plan = Array(fitted.length).fill(0);
  const frontier = [];
  for (let number = 1; number <= data.districtCount; number += 1) {
    const ids = fitted.flatMap((district, i) => district === number ? [i] : []);
    const components = connectedComponents(ids, i => data.regions[i][4].filter(j => fitted[j] === number));
    const population = ids => ids.reduce((sum, i) => sum + data.regions[i][1], 0);
    components.sort((a, b) => population(b) - population(a));
    if (!components.length) throw new Error(`${data.name} district ${number} has no matching map areas`);
    for (const i of components[0]) {
      plan[i] = number;
      frontier.push(i);
    }
  }
  for (const i of frontier) {
    for (const j of data.regions[i][4]) {
      if (plan[j]) continue;
      plan[j] = plan[i];
      frontier.push(j);
    }
  }
  if (plan.some(district => !district)) throw new Error(`${data.name} has unreachable map areas`);
  return plan;
}

const plans = {};
for (const [id, name] of Object.entries(presetNames).sort()) {
  const [code] = Object.entries(house.states).find(([, state]) => name === state);
  const data = await loadPresetData(id, slug => readJSON(`expanded/${slug}.json`));
  if (id === 'iowa') {
    plans[id] = data.regions.map(([name]) => iowaDistricts.findIndex(district =>
      district.has(name.replace(/ County \d+$/, '').replace('’', "'"))) + 1);
    if (plans[id].includes(0)) throw new Error('Missing county assignment in Iowa');
  } else {
    const fitted = fitAssignments(data, house.districts.filter(row => row[0] === code));
    plans[id] = attachStrayAreas(data, fitted);
  }
}
writeFileSync(dataFile('district-templates-2026.json'),
  '{\n' + Object.entries(plans).map(([id, plan]) => `  "${id}":${JSON.stringify(plan)}`).join(',\n') + '\n}\n');
