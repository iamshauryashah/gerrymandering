// Iowa Constitution, Article III §37, requires whole counties in congressional districts.
export const requiresWholeCounties = preset => preset === 'iowa';

export function groupByCounty(items, countyOf) {
  const groups = new Map();
  items.forEach((item, index) => {
    const county = countyOf(item, index);
    if (!groups.has(county)) groups.set(county, []);
    groups.get(county).push(item);
  });
  return groups;
}

export function dividedCounties(groups, districtOf) {
  return [...groups.values()].filter(members =>
    members.some(member => districtOf(member) !== districtOf(members[0])));
}

export const countyName = precinct => precinct.name.replace(/ \d+$/, '');
