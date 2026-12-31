#!/usr/bin/env python3
"""Build the House viewer dataset from the Census 2025 CD119 1:500,000 shapefile.
Requires pyshp, pyproj and Shapely 2.1+. Pass the unzipped .shp file.
For the 2026 map, pass --tiger-2026 with the nine revised state CD120 ZIP files
from https://www2.census.gov/geo/tiger/TIGER2026/CD/.
"""
import argparse
import json
import math
from pathlib import Path

import shapefile
from pyproj import Transformer
from shapely import coverage_simplify, make_valid, transform, union_all
from shapely.geometry import box, shape

STATES = dict(zip(
    '01 02 04 05 06 08 09 10 12 13 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 '
    '30 31 32 33 34 35 36 37 38 39 40 41 42 44 45 46 47 48 49 50 51 53 54 55 56'.split(),
    'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|'
    'Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|'
    'Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|'
    'New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|'
    'Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|'
    'West Virginia|Wisconsin|Wyoming'.split('|'),
    strict=True,
))

# The Census Bureau's November 2026 release excludes Missouri's blocked plan.
CHANGED_2026 = ('01', '06', '12', '22', '37', '39', '47', '48', '49')

PANELS = {
    'main': (5070, (15, 8, 985, 592), 850),
    '02': (3338, (23, 457, 250, 602), 3000),
    '15': ('+proj=laea +lat_0=20 +lon_0=-157 +datum=WGS84 +units=m', (267, 499, 402, 596), 300),
}


def polygons(geometry):
    if geometry.geom_type == 'Polygon':
        yield geometry
    elif hasattr(geometry, 'geoms'):
        for part in geometry.geoms:
            yield from polygons(part)


def path_data(geometry, project_point):
    paths = []
    for polygon in polygons(geometry):
        for ring in (polygon.exterior, *polygon.interiors):
            points = [project_point(x, y) for x, y in list(ring.coords)[:-1]]
            paths.append('M' + 'L'.join(f'{x:g},{y:g}' for x, y in points) + 'Z')
    return ''.join(paths)


def updated_state(source_dir, fips, project, coast, tolerance):
    path = source_dir / f'tl_2026_{fips}_cd120.zip'
    with shapefile.Reader(str(path)) as reader:
        records = []
        for item in reader.iterShapeRecords():
            assert item.record['STATEFP'] == fips and item.record['CDSESSN'] == '120'
            geom = transform(shape(item.shape.__geo_interface__), project, interleaved=False)
            raw = union_all(list(polygons(make_valid(geom).intersection(coast))))
            records.append((int(item.record['CD120FP']), raw))
    # Simplify the clipped coverage for the nationwide view. The original
    # state-outline layer stays fixed above the district fills.
    coverage = coverage_simplify([raw for _, raw in records], tolerance)
    assert all(not geom.is_empty and geom.is_valid for geom in coverage)
    merged = union_all(coverage)
    assert merged.area >= 0.997 * coast.area, f'Missing land coverage for {fips}'
    for (number, raw), view in zip(records, coverage, strict=True):
        yield number, raw, view


def build(source, tiger_2026=None):
    groups = {panel: [] for panel in PANELS}
    for item in shapefile.Reader(str(source)).iterShapeRecords():
        fips = item.record['STATEFP']
        if fips not in STATES:
            continue
        district = int(item.record['GEOID'][2:])
        groups[fips if fips in PANELS else 'main'].append((fips, district, shape(item.shape.__geo_interface__)))
    districts, outlines = [], []
    for key, (crs, frame, tolerance) in PANELS.items():
        records = groups[key]
        reproject = Transformer.from_crs(4269, crs, always_xy=True).transform
        projected = [transform(geom, reproject, interleaved=False) for _, _, geom in records]
        display = projected
        if key == '15':
            # Fit the inset around the main Hawaiian islands; scores use the full geometry.
            main_islands = box(-161.5, 18, -154, 23)
            display = [transform(geom.intersection(main_islands), reproject, interleaved=False)
                       for _, _, geom in records]
        simplified = coverage_simplify(display, tolerance)
        bounds = [geom.bounds for geom in simplified]
        left, bottom = min(b[0] for b in bounds), min(b[1] for b in bounds)
        right, top = max(b[2] for b in bounds), max(b[3] for b in bounds)
        x1, y1, x2, y2 = frame
        scale = min((x2 - x1) / (right - left), (y2 - y1) / (top - bottom))
        origin_x = (x1 + x2 - (right - left) * scale) / 2
        origin_y = (y1 + y2 - (top - bottom) * scale) / 2

        def point(x, y):
            return round(origin_x + (x - left) * scale, 2), round(origin_y + (top - y) * scale, 2)

        state_outlines = {
            fips: union_all([geom for (code, _, _), geom in zip(records, simplified) if code == fips])
            for fips in sorted({fips for fips, _, _ in records})
        }
        display_records = [
            (fips, number, raw, view)
            for (fips, number, _), raw, view in zip(records, projected, simplified, strict=True)
            if not tiger_2026 or fips not in CHANGED_2026
        ]
        if tiger_2026 and key == 'main':
            for fips in CHANGED_2026:
                display_records.extend((fips, number, raw, view) for number, raw, view in
                                       updated_state(tiger_2026, fips, reproject, state_outlines[fips], tolerance))
        for fips, district, raw, view in display_records:
            score = round(400 * math.pi * raw.area / raw.length ** 2, 1)
            a, b, c, d = view.bounds
            districts.append([fips, district, score, [*point(a, d), *point(c, b)], path_data(view, point)])
        for boundary in state_outlines.values():
            outlines.append(path_data(boundary, point))

    assert len(districts) == len({(fips, number) for fips, number, *_ in districts}) == 435
    assert {fips for fips, *_ in districts} == STATES.keys()
    congress = 120 if tiger_2026 else 119
    target = Path(__file__).resolve().parents[1] / 'src' / 'preset-data' / f'us-house-{congress}.json'
    if tiger_2026:
        baseline = json.loads(target.with_name('us-house-119.json').read_text())
        districts = [row for row in baseline['districts'] if row[0] not in CHANGED_2026] + [
            row for row in districts if row[0] in CHANGED_2026
        ]
        outlines = baseline['outlines']
    target.write_text(json.dumps(
        {'states': STATES, 'districts': sorted(districts), 'outlines': outlines},
        separators=(',', ':'),
    ) + '\n')
    print(f'Wrote {target.name} ({target.stat().st_size:,} bytes)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--tiger-2026', type=Path)
    args = parser.parse_args()
    build(args.source, args.tiger_2026)
