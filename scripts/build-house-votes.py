#!/usr/bin/env python3
"""Extract 2024 two-party totals for the districts used in the 2024 election.

Pass The Downballot's 2020 & 2024 results workbook from https://the-db.co/presbycd.
Requires openpyxl. The workbook's Vote totals tab contains the candidate counts.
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


def build(workbook_path):
    house = json.loads((ROOT / 'us-house-119.json').read_text())
    fips = dict(zip(ABBREVIATIONS, sorted(house['states']), strict=True))
    expected = {f'{code}-{number}' for code, number, *_ in house['districts']}
    workbook = load_workbook(workbook_path, read_only=True, data_only=True)
    rows = {}
    for district, _, _, harris, trump, *_ in workbook['Vote totals'].values:
        match = re.fullmatch(r'([A-Z]{2})-(\d{2}|AL)', str(district))
        if not match:
            continue
        state, number = match.groups()
        key = f'{fips[state]}-{0 if number == "AL" else int(number)}'
        if key in rows or min(harris, trump) <= 0:
            raise ValueError(f'Invalid district row: {district}')
        rows[key] = [round(harris), round(trump)]
    if rows.keys() != expected:
        raise ValueError(f'District IDs differ from the map: {rows.keys() ^ expected}')
    (ROOT / 'us-house-votes-2024.js').write_text(
        '// 2024 Harris and Trump totals by 119th House district. Source: The Downballot, https://the-db.co/presbycd\n'
        + 'export const houseVotes2024 = '
        + json.dumps(rows, sort_keys=True, indent=None, separators=(',', ':')).replace('],"', '],\n"')
        + ';\n',
    )
    print(f'Wrote {len(rows)} two-party district baselines.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    build(parser.parse_args().workbook)
