# T21 handoff

- GPT-6.1 Terra, medium, native Codex worker (coordinator-confirmed); no nested delegation.
- Changed `src/bonus-source/`, `jobs/bonuses/`, `tests/T21/`.
- `node --test tests/T21/*.test.mjs`: passed, 1 file. `node --test --experimental-test-isolation=none tests/T21/*.test.mjs`: 4 cases passed, 0 failed. `npm test`: 18 test files passed. `python3 plan.py`: 25 validated orders.
- Synthetic local HTTP responses cover duplicate and amended promotions, ended terms, partial feed, HTTP failure, version change, ETag 304 and last-good preservation. No paid service or live network feed was invoked.
- Human-facing public discovery source reviewed 2026-12-31; documented permission for automated JSON ingestion and a dated successful live source check were not established. Automated monitoring/coverage and phone-host reachability remain blocked; manual normalized JSON import works offline. The optional refresh job is not scheduled or configured.
- Browser and physical-device checks are not applicable to the pure parser and local job; device background monitoring is not claimed.
- Reviewer disposition: accepted for manual import and optional refresh-job mechanics. Live automation remains blocked on a verified permitted source and hosting.
