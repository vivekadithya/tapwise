# Bay Area public places extract

Selected fields from the public Overture Maps Places release 2026-12-16.0, limited to longitude -123.35 to -121.20 and latitude 36.75 to 38.90. This rectangular extract includes areas outside the Bay Area and does not cover all of California. Names, categories, operating status and coordinates are retained; the generated tiles round coordinates. This is static data and must be refreshed for new or changed businesses. Data credits and licenses are in `public/overture-credits.html` and at https://docs.overturemaps.org/attribution/.

The GitHub Pages workflow installs DuckDB and generates tiles after the app build, so they are fetched on demand instead of being precached. To reproduce locally:

```
python3 -m pip install duckdb==2.0.1
python3 tools/overture_tiles.py data/overture/bay-area-2026-12-16.parquet /tmp/tapwise-tiles
```

The output directory must be empty. Outside this extract, or if its files are unavailable or it has no supported results, the app falls back to OpenStreetMap Overpass. Tile requests disclose an approximate area to the site host; the fallback sends rounded coordinates to Overpass.
