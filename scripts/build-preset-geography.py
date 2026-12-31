#!/usr/bin/env python3
"""Build Gerry's state regions from public 2020 Census files.

Install shapely>=2.1, pyshp, and pyproj. Pass a directory containing:
  {il,ga,ky,az,tx,ar,mo}-vtd.zip  Census cb_2020_{17,13,21,04,48,05,29}_vtd_500k.zip
  {il,ga,ky,az,tx,ar,mo}-pop.zip  Census {il,ga,ky,az,tx,ar,mo}2020.pl.zip
"""
import argparse
import heapq
import json
from pathlib import Path
from zipfile import ZipFile

import shapefile
from pyproj import Transformer
from shapely import STRtree, coverage_simplify, make_valid, set_precision, transform, union_all
from shapely.geometry import shape

STATES = {
    "ar": ("arkansas", "Arkansas", 4, {"Little Rock", "Fort Smith", "Fayetteville", "Jonesboro", "Pine Bluff"}),
    "mo": ("missouri", "Missouri", 8, {"Kansas City", "St. Louis", "Springfield", "Columbia", "Jefferson City", "Joplin"}),
    "ky": ("kentucky", "Kentucky", 6, {"Louisville/Jefferson County metro government (balance)", "Lexington-Fayette", "Bowling Green", "Frankfort", "Owensboro"}),
    "az": ("arizona", "Arizona", 9, {"Phoenix", "Tucson", "Yuma", "Flagstaff", "Prescott"}),
    "tx": ("texas", "Texas", 38, {"Houston", "Dallas", "Fort Worth", "San Antonio", "Austin", "El Paso", "Lubbock", "Corpus Christi", "McAllen", "Amarillo"}),

    "il": ("illinois", "Illinois", 17, {"Chicago", "Rockford", "Peoria", "Springfield"}),
    "ga": ("georgia", "Georgia", 14, {"Atlanta", "Augusta-Richmond County consolidated government (balance)", "Macon-Bibb County", "Savannah"}),
}
# Leave enough small pieces to draw balanced districts, without drawing thousands of tiny polygons.
MIN_REGION_POPULATION = 18000
PROJECT = Transformer.from_crs(4269, 5070, always_xy=True).transform


def census_records(path, abbr, place_names):
    populations, counties, places = {}, {}, []
    with ZipFile(path) as archive, archive.open(f"{abbr}geo2020.pl") as source:
        for line in source:
            fields = line.decode("latin1").rstrip("\r\n").split("|")
            level = fields[2]
            if level == "700":
                populations[fields[8][9:]] = int(fields[90])
            elif level == "050":
                counties[fields[8][-3:]] = fields[87]
            elif level == "160" and fields[86] in place_names:
                places.append([fields[86].split("-")[0].split("/")[0], *PROJECT(float(fields[93]), float(fields[92]))])
    return populations, counties, places


def polygons(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    return [p for child in getattr(geom, "geoms", []) for p in polygons(child)]


def adjacent(geometries):
    lists = [set() for geom in geometries]
    tree = STRtree(geometries)
    for i, geom in enumerate(geometries):
        for j in tree.query(geom, predicate="intersects"):
            j = int(j)
            if j > i and geom.boundary.intersection(geometries[j].boundary).length > 10:
                lists[i].add(j)
                lists[j].add(i)
    return lists


def group_precincts(geometries, counts, county_ids, min_population=MIN_REGION_POPULATION):
    neighbors = adjacent(geometries)
    groups = {i: [i] for i in range(len(counts))}
    queue = [(count, i) for i, count in enumerate(counts)]
    heapq.heapify(queue)
    while queue:
        count, i = heapq.heappop(queue)
        if i not in groups or count != counts[i] or count >= min_population:
            continue
        nearby = [j for j in neighbors[i] if county_ids[i] == county_ids[j]]
        if not nearby:
            continue
        # Start with the smallest adjacent area to keep the resulting population manageable.
        j = min(nearby, key=lambda j: (counts[j], j))
        if counts[i] + counts[j] > min_population * 2:
            continue
        groups[j].extend(groups.pop(i))
        counts[j] += count
        neighbors[j].update(neighbors[i])
        neighbors[j].discard(j)
        neighbors[j].discard(i)
        for k in neighbors[i] - {j}:
            neighbors[k].discard(i)
            neighbors[k].add(j)
        heapq.heappush(queue, (counts[j], j))
    return [
        (union_all([geometries[i] for i in members]), counts[j], county_ids[j])
        for j, members in sorted(groups.items())
    ]


def build(folder, abbr):
    slug, name, district_count, place_names = STATES[abbr]
    populations, counties, places = census_records(folder / f"{abbr}-pop.zip", abbr, place_names)
    geometries, counts, county_ids, known = [], [], [], set()
    with shapefile.Reader(str(folder / f"{abbr}-vtd.zip")) as reader:
        for item in reader.iterShapeRecords():
            rec = item.record.as_dict()
            geoid = rec["GEOID20"]
            geom = set_precision(union_all(polygons(make_valid(transform(shape(item.shape.__geo_interface__), PROJECT, interleaved=False)))), 2)
            if geom.is_empty:
                assert populations.get(geoid, 0) == 0, geoid
                continue
            geometries.append(geom)
            counts.append(populations[geoid])
            county_ids.append(rec["COUNTYFP20"])
            known.add(geoid)
    assert sum(counts) == sum(populations.values()), set(populations) - known
    grouped = group_precincts(geometries, counts, county_ids)
    full = union_all([geom for geom, _, _ in grouped])
    left, bottom, right, top = full.bounds
    scale = min(720 / (right - left), 535 / (top - bottom))
    simplified = coverage_simplify([g[0] for g in grouped], 0.52 / scale)
    # Coverage simplification keeps adjacent areas on the same line. Keep islands and holes as separate rings.
    grouped = [(g, count, county) for g, (_, count, county) in zip(simplified, grouped)]
    grouped.sort(key=lambda g: (g[2], -g[0].centroid.y, g[0].centroid.x))
    neighbors = adjacent([g[0] for g in grouped])
    # The Census separates islands and a few slivers at water boundaries. Link disconnected groups
    # to the nearest mainland group so the game can assign every region.
    reachable = {max(range(len(grouped)), key=lambda i: grouped[i][0].area)}
    pending = list(reachable)
    while len(reachable) < len(grouped):
        while pending:
            i = pending.pop()
            new = neighbors[i] - reachable
            reachable.update(new)
            pending.extend(new)
        outside = set(range(len(grouped))) - reachable
        if outside:
            i, j = min(((i, j) for i in outside for j in reachable),
                       key=lambda pair: (grouped[pair[0]][0].distance(grouped[pair[1]][0]), pair))
            neighbors[i].add(j)
            neighbors[j].add(i)
            reachable.add(i)
            pending.append(i)

    def point(x, y):
        return [round(400 + (x - (left + right) / 2) * scale, 1),
                round(300 + ((bottom + top) / 2 - y) * scale, 1)]

    def rings(geom):
        result = []
        for p in sorted(polygons(geom), key=lambda p: -p.area):
            for ring in [p.exterior, *p.interiors]:
                points = [point(*xy) for xy in list(ring.coords)[:-1]]
                points = [p for i, p in enumerate(points) if p != points[i-1]]
                if len(points) >= 3:
                    result.append(points)
        return result

    precincts = []
    county_ordinals = {}
    for i, (geom, count, county) in enumerate(grouped):
        county_ordinals[county] = county_ordinals.get(county, 0) + 1
        center = geom.representative_point()
        precincts.append([
            f"{counties[county]} {county_ordinals[county]}",
            count,
            round(geom.area * scale * scale, 2),
            point(center.x, center.y),
            sorted(neighbors[i]),
            rings(geom),
        ])
    outline = rings(union_all([g[0] for g in grouped]))
    labels = [[name, *point(x, y)] for name, x, y in places]
    data = {
        "name": name, "districtCount": district_count, "outline": outline,
        "counties": [g[2] for g in grouped], "places": labels, "regions": precincts,
        "squareMilesPerPixel": 1 / (scale * scale * 2_589_988.11),
    }
    assert all(p[5] for p in precincts)
    print(f"{name}: {len(precincts)} regions, {sum(p[1] for p in precincts):,} residents, {len(outline)} outline rings")
    output = Path(__file__).resolve().parents[1] / "src" / "preset-data"
    output.mkdir(exist_ok=True)
    (output / f"{slug}.js").write_text(
        "// Generated by scripts/build-preset-geography.py. See README for sources.\n"
        + "export default " + json.dumps(data, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data_dir", type=Path)
    parser.add_argument('--states', nargs='+', choices=STATES)
    args = parser.parse_args()
    for abbr in args.states or STATES:
        build(args.data_dir, abbr)
