# Place identification engine

Pure modules with no clock, network or storage. `src/detect/osm/` supplies raw places; `src/here/` runs them.

| Module | Purpose |
|---|---|
| `geometry.mjs` | Short distances, outlines, containment |
| `locate.mjs` | One bounded position read through an injected Geolocation provider |
| `brands.mjs` | Reviewed brand directory and alias matching |
| `categories.mjs` | Category IDs and the map types that map to them |
| `identify.mjs` | One raw place to one candidate, or null |
| `decide.mjs` | Match, choice or none for a fix |
| `store.mjs` | The transient Store record a candidate stands for |

## Rules worth knowing before editing

- A brand fixes the merchant ID and category, except at fuel desks, which stay Gas.
- Only Costco carries a reviewed payment restriction: Visa cards, Apple Pay accepted. Its source is in `brands.mjs`.
- Crowd-sourced payment tags are never read.
- A sub-store inside a different merchant uses the host's merchant, payment limits and category, and its category stays unconfirmed.
- A sub-store inside the same merchant is the same business and is dropped in favor of the larger outline.
- A remembered place is the shopper's own record. It is never second-guessed by map data and wins when the map shows the same merchant.
- Nothing matches automatically above 200 m accuracy.
- Distances and thresholds live in `LIMITS` in `decide.mjs`. Changing one changes the match-or-ask rule in `CONTRACT.md`.

## Sources

- Marriott Bonvoy brand list: <https://www.marriott.com/brands.mi>, checked 2026-12-31. Newer and non-hotel listings are not mapped to the catalog's Marriott merchant.
- Costco payment policy: the Costco customer service answer linked in `brands.mjs`, published 2026-03-02, checked 2026-12-31.

Every other brand entry assigns a category from what the business is, such as a supermarket or a pharmacy. It is not a statement about the issuer's terms.
