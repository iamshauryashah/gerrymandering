import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { countyHousePollClose, formatHousePollClose, originalHousePollClose, scheduleHouseCalls } from '../src/house-poll-closing.js';

test('all 435 districts report once after their Eastern Time poll close', () => {
  const map = JSON.parse(readFileSync(new URL('../src/preset-data/us-house-120.json', import.meta.url)));
  const districts = map.districts.map(([code, number]) => ({
    key: `${code}-${number}`, pollClose: originalHousePollClose(code, number),
  }));
  const closingTimes = [...new Set(districts.map(d => d.pollClose))].sort((a, b) => a - b);
  assert.deepEqual(closingTimes, [1080, 1140, 1170, 1200, 1230, 1260, 1320, 1380, 1440, 1500]);
  assert.equal(districts.filter(d => d.pollClose === 1080).length, 11);
  assert.deepEqual(districts.filter(d => d.pollClose === 1500).map(d => d.key), ['02-0']);
  const closes = new Map(districts.map(d => [d.key, d.pollClose]));
  const outcomes = new Map(districts.map(d => [d.key, { margin: 16 }]));
  const calls = scheduleHouseCalls(districts, outcomes, () => 0.5);
  assert.equal(calls.length, 435);
  assert.equal(new Set(calls.map(call => call.key)).size, 435);
  assert.ok(calls.every((call, i) => call.at > closes.get(call.key) && (!i || calls[i - 1].at <= call.at)));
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

test('a later-closing safe seat can report before an earlier close race', () => {
  const districts = [
    { key: 'earlier-safe', pollClose: 1080 },
    { key: 'earlier-close', pollClose: 1080 },
    { key: 'later-safe', pollClose: 1140 },
    { key: 'later-close', pollClose: 1140 },
  ];
  const outcomes = new Map([
    ['earlier-safe', { margin: 40 }], ['earlier-close', { margin: 1 }],
    ['later-safe', { margin: -35 }], ['later-close', { margin: -1 }],
  ]);
  const calls = scheduleHouseCalls(districts, outcomes, () => 0.5);
  assert.deepEqual(calls.map(call => call.key), ['earlier-safe', 'later-safe', 'earlier-close', 'later-close']);
});
