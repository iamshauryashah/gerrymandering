import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { countyHousePollClose, formatHousePollClose, houseClosingWaves, originalHousePollClose } from '../src/house-poll-closing.js';

test('all 435 districts report once in ascending Eastern Time closing waves', () => {
  const map = JSON.parse(readFileSync(new URL('../src/preset-data/us-house-120.json', import.meta.url)));
  const districts = map.districts.map(([code, number]) => ({
    key: `${code}-${number}`, pollClose: originalHousePollClose(code, number),
  }));
  const waves = houseClosingWaves(districts);
  assert.deepEqual(waves.map(([minutes]) => minutes), [1080, 1140, 1170, 1200, 1230, 1260, 1320, 1380, 1440, 1500]);
  assert.equal(waves[0][1].length, 11);
  assert.deepEqual(waves.at(-1)[1], ['02-0']);
  assert.equal(new Set(waves.flatMap(([, keys]) => keys)).size, 435);
  assert.equal(formatHousePollClose(1170), '7:30 p.m. ET');
  assert.equal(formatHousePollClose(1440), '12:00 a.m. ET');
  assert.equal(formatHousePollClose(1500), '1:00 a.m. ET');
});

test('districts in a split state use the later closing where applicable', () => {
  assert.equal(originalHousePollClose('18', 1), 1140);
  assert.equal(originalHousePollClose('18', 2), 1080);
  assert.equal(originalHousePollClose('48', 23), 1260);
  assert.equal(originalHousePollClose('48', 24), 1200);
  assert.equal(Math.max(countyHousePollClose('18', '089'), countyHousePollClose('18', '141')), 1140);
  assert.equal(countyHousePollClose('18', '141'), 1080);
});
