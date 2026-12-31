#!/usr/bin/env python3
"""Extract 2024 two-party totals from The Downballot (https://the-db.co/presbycd).

Requires openpyxl. Pass the 2024- or 2026-lines workbook with its Vote totals
tab. Build the 119th file first. The 120th file reconciles small rounding
differences to preserve each state's two-party totals from the 119th file.
"""
import argparse
import json
import re
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1] / 'src' / 'preset-data'
ABBREVIATIONS = (
    'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO '
    'MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'
).split()


def reconcile(rows, original):
    for state in {key.split('-')[0] for key in rows}:
        keys = sorted(key for key in rows if key.startswith(state + '-'))
        for side in (0, 1):
            target = sum(original[key][side] for key in keys)
            published = sum(rows[key][side] for key in keys)
            if target == published:
                continue
            if abs(target - published) > len(keys):
                raise ValueError(f'Total differs beyond expected rounding in state {state}')
            quotients = {key: divmod(rows[key][side] * target, published) for key in keys}
            remainder = target - sum(count for count, _ in quotients.values())
            extra = set(sorted(keys, key=lambda key: -quotients[key][1])[:remainder])
            for key in keys:
                rows[key][side] = quotients[key][0] + (key in extra)


def build(workbook_path, congress):
    house = json.loads((ROOT / f'us-house-{congress}.json').read_text())
    fips = dict(zip(ABBREVIATIONS, sorted(house['states']), strict=True))
    expected = {f'{code}-{number}' for code, number, *_ in house['districts']}
    workbook = load_workbook(workbook_path, read_only=True, data_only=True)
    rows = {}
    columns = None
    for row in workbook['Vote totals'].values:
        if 'Harris' in row and 'Trump' in row:
            columns = (row.index('Harris'), row.index('Trump'))
            continue
        match = re.fullmatch(r'([A-Z]{2})-(\d{2}|AL)', str(row[0]))
        if not match:
            continue
        state, number = match.groups()
        key = f'{fips[state]}-{0 if number == "AL" else int(number)}'
        harris, trump = (row[col] for col in columns)
        if key in rows or min(harris, trump) <= 0:
            raise ValueError(f'Invalid district row: {row[0]}')
        rows[key] = [round(harris), round(trump)]
    if rows.keys() != expected:
        raise ValueError(f'District IDs differ from the map: {rows.keys() ^ expected}')
    original = ROOT / 'us-house-votes-2024.js'
    if congress == 120:
        baseline = json.loads(original.read_text().split(' = ', 1)[1].strip().removesuffix(';'))
        reconcile(rows, baseline)
    output = original if congress == 119 else ROOT / 'us-house-votes-2024-on-2026.js'
    year = 2024 if congress == 119 else 2026
    output.write_text(
        f'// 2024 Harris and Trump totals on the {year} election lines. Source: The Downballot, https://the-db.co/presbycd\n'
        + 'export const houseVotes2024 = '
        + json.dumps(rows, sort_keys=True, indent=None, separators=(',', ':')).replace('],"', '],\n"')
        + ';\n',
    )
    print(f'Wrote {len(rows)} two-party district baselines.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    parser.add_argument('--congress', type=int, choices=(119, 120), default=119)
    args = parser.parse_args()
    build(args.workbook, args.congress)
