// Scheduled general-election closes, in minutes from Tuesday midnight ET.
// State schedules and original district exceptions: 270toWin's Nov. 3, 2026
// congressional poll-closing table. After midnight, minutes continue past 1440.
const byTime = [
  [18, '18 21'],
  [19, '12 13 45 50 51'],
  [19.5, '37 39 54'],
  [20, '01 09 10 17 20 23 24 25 26 28 29 33 34 40 42 44 47 48'],
  [20.5, '05'],
  [21, '04 08 19 22 27 31 35 36 38 46 55 56'],
  [22, '16 30 32 49'],
  [23, '06 41 53'],
  [24, '15'],
  [25, '02'],
];
const stateClose = new Map(byTime.flatMap(([hour, states]) =>
  states.split(' ').map(code => [code, hour * 60])));
const originalLater = {
  '12': [1, 2], '16': [1], '18': [1, 8], '20': [1], '21': [1, 2], '26': [1], '48': [16, 23],
};

// For drawn districts, look up the later time-zone counties from 49 CFR §§ 71.5,
// 71.7 and 71.9. Districts with a split county use its later scheduled close.
const laterCounties = {
  '12': '005 013 033 045 059 063 091 113 131 133',
  '16': '009 017 021 035 049 055 057 061 069 079',
  '18': '051 073 089 091 111 123 127 129 147 149 163 173',
  '20': '071 075 181 199',
  '21': '001 003 007 009 027 031 033 035 039 047 053 055 057 059 061 075 083 085 087 091 099 101 105 107 139 141 143 145 149 157 169 171 177 183 207 213 219 221 225 227 233',
  '26': '043 053 071 109',
  '48': '141 229',
};
const lateCounty = new Map(Object.entries(laterCounties).map(([code, counties]) =>
  [code, new Set(counties.split(' '))]));

export function originalHousePollClose(code, number) {
  return stateClose.get(code) + (originalLater[code]?.includes(number) ? 60 : 0);
}

export function countyHousePollClose(code, county) {
  return stateClose.get(code) + (lateCounty.get(code)?.has(county) ? 60 : 0);
}

// These delays are simulated reporting time after the scheduled close.
export function scheduleHouseCalls(districts, outcomes, random = Math.random) {
  return districts.map(({ key, pollClose }) => {
    const result = outcomes.get(key);
    const closeness = Math.max(0, 1 - Math.abs(result.margin) / 28);
    const delay = 5 + 100 * closeness ** 1.5 + 38 * random();
    return { key, result, at: pollClose + delay };
  }).sort((a, b) => a.at - b.at);
}

export function formatHousePollClose(minutes) {
  const hour = Math.floor(minutes / 60) % 24;
  const minute = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'a.m.' : 'p.m.'} ET`;
}
