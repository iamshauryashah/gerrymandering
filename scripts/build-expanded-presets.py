#!/usr/bin/env python3
"""Build additional playable states from 2020 Census geography and county returns.

Source directory: <abbr>-pop.zip (2020 PL 94-171), <abbr>-vtd.shp (2020 cb 500k),
or <abbr>-vtd.zip, and <abbr>-tract.zip for states using tracts. Include
McGovern's 2020.csv and 2024.csv. State VTD files can be extracted from the
national 2020 cartographic file.
"""
import argparse
import csv
import json
import random
import runpy
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from zipfile import ZipFile

import shapefile
from pyproj import Transformer
from shapely import STRtree, coverage_simplify, make_valid, set_precision, transform, union_all
from shapely.geometry import box, shape

ROOT = Path(__file__).resolve().parents[1]
helpers = runpy.run_path(str(ROOT / 'scripts' / 'build-preset-geography.py'))
group_precincts = helpers['group_precincts']
polygons = helpers['polygons']
adjacent = helpers['adjacent']
TRACT_STATES = {'ca', 'hi', 'me', 'mi', 'or', 'wv'}
EXISTING_PRESETS = {'ar', 'az', 'ga', 'il', 'ky', 'mo', 'tx'}
POSTAL_ABBREVIATIONS = (
    'al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo '
    'mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy'
).split()


def expanded_states():
    house = json.loads((ROOT / 'src' / 'preset-data' / 'us-house-119.json').read_text())
    counts = defaultdict(int)
    for code, *_ in house['districts']:
        counts[code] += 1
    return {
        abbr: (name, counts[code])
        for (code, name), abbr in zip(sorted(house['states'].items()), POSTAL_ABBREVIATIONS, strict=True)
        if counts[code] > 1 and abbr not in EXISTING_PRESETS
    }

# Connecticut Secretary of the State, 2024 Statement of Vote, presidential
# electors summarized by historical county (printed page 9).
CONNECTICUT_2024 = dict(zip(
    ('001', '003', '005', '007', '009', '011', '013', '015'),
    ([267019, 178263], [259366, 162572], [47940, 56452], [54173, 41654],
     [219007, 171445], [76252, 58909], [43367, 36818], [25073, 30911]),
))


def election_returns(folder, name, year):
    if name == 'Connecticut' and year == 2024:
        return CONNECTICUT_2024
    with (folder / f'{year}.csv').open() as source:
        return {r['county_fips'][-3:]: [int(r['votes_dem']), int(r['votes_gop'])]
                for r in csv.DictReader(source) if r['state_name'] == name}


def distribute(weights, total):
    shares = [total * weight / sum(weights) for weight in weights]
    counts = [int(share) for share in shares]
    order = sorted(range(len(weights)), key=lambda i: counts[i] - shares[i])
    for i in order[:total - sum(counts)]:
        counts[i] += 1
    return counts


def reference_plan(neighbors, votes, district_count, seed):
    """Recursively cut a spanning tree at edges near the ideal district size."""
    ideal = sum(votes) / district_count
    rng = random.Random(seed)
    graph = [list(n) for n in neighbors]
    budget = 0

    def split(regions, count):
        nonlocal budget
        if count == 1:
            return [regions]
        if budget == 0:
            return None
        budget -= 1
        total = sum(votes[i] for i in regions) / ideal
        tried = set()
        for _ in range(22):
            order = [rng.choice(sorted(regions))]
            parent = {order[0]: None}
            for i in order:
                rng.shuffle(graph[i])
                for j in graph[i]:
                    if j in regions and j not in parent:
                        parent[j] = i
                        order.append(j)
            sizes = {i: votes[i] for i in regions}
            cuts = []
            for i in reversed(order[1:]):
                sizes[parent[i]] += sizes[i]
                share = sizes[i] / ideal
                seats = round(share)
                if 0 < seats < count and abs(share - seats) < .046 * seats \
                        and abs(total - share - count + seats) < .046 * (count - seats):
                    error = abs(share - seats) + abs(total - share - count + seats)
                    cuts.append((error + abs(count - 2 * seats) * .025, i, seats))
            for _, node, seats in sorted(cuts)[:8]:
                group = {node}
                for i in order:
                    if parent[i] in group:
                        group.add(i)
                key = frozenset(group)
                if key in tried:
                    continue
                tried.add(key)
                if seats > count - seats:
                    group = regions - group
                    seats = count - seats
                first = split(group, seats)
                if first:
                    second = split(regions - group, count - seats)
                    if second:
                        return first + second
                if budget == 0:
                    return None
        return None

    for _ in range(80):
        budget = 500
        districts = split(set(range(len(graph))), district_count)
        if districts:
            plan = [0] * len(graph)
            for district, regions in enumerate(districts):
                for i in regions:
                    plan[i] = district
            return plan
    raise ValueError(f'Could not balance {seed}')


def connect_islands(geometries, neighbors):
    connected = {max(range(len(geometries)), key=lambda i: geometries[i].area)}
    pending = list(connected)
    while pending:
        while pending:
            new = neighbors[pending.pop()] - connected
            connected.update(new)
            pending.extend(new)
        outside = sorted(set(range(len(geometries))) - connected)
        if outside:
            mainland = sorted(connected)
            tree = STRtree([geometries[i] for i in mainland])
            pairs, distances = tree.query_nearest([geometries[i] for i in outside], return_distance=True)
            choice = min(range(len(distances)), key=lambda i: (distances[i], pairs[0][i], pairs[1][i]))
            a, b = outside[pairs[0][choice]], mainland[pairs[1][choice]]
            neighbors[a].add(b)
            neighbors[b].add(a)
            connected.add(a)
            pending.append(a)


def build(task):
    folder, abbr, (name, seats) = task
    slug = name.lower().replace(' ', '-')
    tracts = abbr in TRACT_STATES
    level = b'140' if tracts else b'700'
    source = folder / (f'{abbr}-tract.zip' if tracts else f'{abbr}-vtd.shp')
    if not tracts and not source.exists():
        source = folder / f'{abbr}-vtd.zip'
    crs = '+proj=laea +lat_0=20 +lon_0=-157 +datum=WGS84 +units=m' if abbr == 'hi' else 5070
    project = Transformer.from_crs(4269, crs, always_xy=True).transform
    hawaii_frame = box(-161.5, 18, -154, 23)
    populations, counties, cities = {}, {}, []
    with ZipFile(folder / f'{abbr}-pop.zip') as archive, archive.open(f'{abbr}geo2020.pl') as rows:
        for row in rows:
            fields = row.rstrip(b'\r\n').split(b'|')
            if fields[2] == level:
                populations[fields[8][9:].decode()] = int(fields[90])
            elif fields[2] == b'040':
                state_population = int(fields[90])
            elif fields[2] == b'050':
                counties[fields[8][-3:].decode()] = fields[87].decode('latin1')
            elif fields[2] == b'160' and (b' city' in fields[87] or abbr == 'hi' and int(fields[90]) > 0):
                cities.append((int(fields[90]), fields[86].decode('latin1'),
                               *project(float(fields[93]), float(fields[92]))))

    geometries, counts, codes = [], [], []
    with shapefile.Reader(str(source)) as reader:
        for item in reader.iterShapeRecords():
            rec = item.record.as_dict()
            geoid = rec['GEOID' if tracts else 'GEOID20']
            if geoid not in populations:
                continue
            geom = shape(item.shape.__geo_interface__)
            if abbr == 'hi':
                # The remote Northwestern Hawaiian Islands have no permanent population.
                # Frame Hawaiʻi around the inhabited islands to keep precincts usable.
                geom = make_valid(geom).intersection(hawaii_frame)
            geom = transform(geom, project, interleaved=False)
            geom = set_precision(union_all(polygons(make_valid(geom))), 1)
            if geom.is_empty:
                assert populations[geoid] == 0, geoid
                continue
            geometries.append(geom)
            counts.append(populations[geoid])
            county = rec['COUNTYFP' if tracts else 'COUNTYFP20']
            # Hawaii publishes Kalawao with Maui in presidential returns.
            codes.append('009' if abbr == 'hi' and county == '005' else county)
    assert sum(counts) == state_population, (name, sum(counts), state_population)
    grouped = group_precincts(geometries, counts, codes, min_population=25000 if seats >= 25 else 18000)

    # Keep uninhabited islands and slivers in the nearest populated region of their county.
    inhabited = [i for i, (_, population, _) in enumerate(grouped) if population > 0]
    members = defaultdict(list)
    for geom, population, code in grouped:
        if population == 0:
            closest = min((i for i in inhabited if grouped[i][2] == code),
                          key=lambda i: geom.distance(grouped[i][0]))
            members[closest].append(geom)
    grouped = [(union_all([grouped[i][0], *members[i]]), *grouped[i][1:]) for i in inhabited]
    left, bottom, right, top = union_all([g for g, _, _ in grouped]).bounds
    scale = min(720 / (right - left), 535 / (top - bottom))
    views = coverage_simplify([g for g, _, _ in grouped], 0.9 / scale)
    grouped = [(g, n, c) for g, (_, n, c) in zip(views, grouped, strict=True)]
    grouped.sort(key=lambda g: (g[2], -g[0].centroid.y, g[0].centroid.x))
    views = [g for g, _, _ in grouped]
    links = adjacent(views)
    connect_islands(views, links)

    def point(x, y):
        return [round(400 + (x - (left + right) / 2) * scale, 1),
                round(300 + ((bottom + top) / 2 - y) * scale, 1)]

    def rings(geom):
        result = []
        for polygon in sorted(polygons(geom), key=lambda p: -p.area):
            for ring in (polygon.exterior, *polygon.interiors):
                points = [point(*xy) for xy in list(ring.coords)[:-1]]
                points = [p for i, p in enumerate(points) if p != points[i - 1]]
                if len(set(map(tuple, points))) >= 3:
                    result.append(points)
        return result

    regions, indices = [], defaultdict(list)
    for i, (geom, count, county) in enumerate(grouped):
        position = geom.representative_point()
        indices[county].append(i)
        regions.append([f'{counties[county]} {len(indices[county])}', count,
                        round(geom.area * scale ** 2, 4), point(position.x, position.y),
                        sorted(links[i]), rings(geom)])
    assert all(r[5] and r[2] > 0 for r in regions), name
    returns = {year: election_returns(folder, name, year) for year in (2020, 2024)}
    plans = {}
    for year, totals in returns.items():
        assert totals.keys() == indices.keys(), (name, year, totals.keys() ^ indices.keys())
        turnout = [0] * len(regions)
        for county, ids in indices.items():
            for i, count in zip(ids, distribute([regions[i][1] for i in ids], sum(totals[county])), strict=True):
                turnout[i] = count
        assert min(turnout) > 0, (name, year)
        if abbr == 'ia':
            codes = sorted(indices)
            county_index = {county: i for i, county in enumerate(codes)}
            county_links = [
                {county_index[grouped[j][2]] for i in indices[county] for j in links[i]
                 if grouped[j][2] != county}
                for county in codes
            ]
            county_plan = reference_plan(county_links, [sum(totals[c]) for c in codes],
                                        seats, f'iowa-whole-counties-{year}')
            plans[year] = [county_plan[county_index[county]] for _, _, county in grouped]
        else:
            plans[year] = reference_plan(links, turnout, seats, f'{slug}-{year}')

    data = dict(name=name, districtCount=seats, outline=rings(union_all(views)),
                counties=[c for _, _, c in grouped], geography='tracts' if tracts else 'voting-districts',
                places=[[city,*point(x, y)] for _, city, x, y in sorted(cities, reverse=True)[:6]],
                regions=regions, squareMilesPerPixel=1 / (scale ** 2 * 2589988.11),
                returns=returns, plans=plans)
    output = ROOT / 'src' / 'preset-data' / 'expanded'
    output.mkdir(exist_ok=True)
    (output / f'{slug}.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')
    return f'{name}: {seats} seats, {len(regions)} areas'


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--states', nargs='+')
    parser.add_argument('--jobs', type=int, default=5)
    args = parser.parse_args()
    entries = expanded_states()
    tasks = [(args.folder, abbr, entries[abbr]) for abbr in args.states or entries]
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        from concurrent.futures import as_completed
        futures = {pool.submit(build, task): task[1] for task in tasks}
        errors = []
        for result in as_completed(futures):
            try:
                print(result.result(), flush=True)
            except Exception as error:
                errors.append(futures[result])
                print(f'{futures[result]}: {error!r}', flush=True)
        if errors:
            raise SystemExit(f'Failed: {", ".join(errors)}')
