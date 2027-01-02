#!/usr/bin/env python3
"""Export the pinned Overture Parquet extract as 0.02 degree JSON tiles.

The source is public place data, not user locations. The output is intentionally
generated outside the repository and must be reviewed before publication.
"""
import argparse
import json
import math
from pathlib import Path

import duckdb

parser = argparse.ArgumentParser()
parser.add_argument('dataset', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
if any(args.output.iterdir()):
    raise SystemExit('Output directory must be empty')
db = duckdb.connect()
rows = db.execute('SELECT id, name, basic_category, category, operating_status, lat, lon FROM read_parquet(?) WHERE name IS NOT NULL AND lat IS NOT NULL AND lon IS NOT NULL ORDER BY lat, lon, id', [str(args.dataset)])
tiles = {}
while batch := rows.fetchmany(10000):
    for place_id, name, basic, category, status, lat, lon in batch:
        if status and status.lower() in ('closed', 'permanently_closed'):
            continue
        key = f'{math.floor(lat * 50)}_{math.floor(lon * 50)}'
        tiles.setdefault(key, []).append([place_id, name, basic, category, round(lat, 6), round(lon, 6)])
for key, places in tiles.items():
    (args.output / f'{key}.json').write_text(json.dumps(places, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
(args.output / 'manifest.json').write_text(json.dumps({'version': 1, 'release': '2026-12-16.0', 'tileDegrees': 0.02, 'bounds': [-123.35, 36.75, -121.20, 38.90], 'tiles': sorted(tiles)}, separators=(',', ':')), encoding='utf-8')
print(f'Exported {sum(map(len, tiles.values()))} places in {len(tiles)} tiles')
