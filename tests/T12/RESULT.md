# T12 handoff
Browser implementation complete. The built app at a subpath passed setup, branch selection, real recommendation, arrival export and confirmation, offline reload, large-text width and focus, and failed cache update recovery in Chromium. The Node integration test checks the exported base against checkout. Screenshot: artifacts/installed-checkout-preview.png. No deployment was performed and no physical iPhone was available to verify installation, location permission and locked-phone arrival. Reviewer disposition: browser checkpoint accepted; physical T12 acceptance remains pending.

## Mobile wallet and checkout revision

The OpenAI Codex coordinator implemented and reviewed this cross-screen change directly. T04, T08, T09, T12, T14, T23, T29 and T30 now share a five-tab shell, catalog picker, optional card settings and foreground location flow. Source changes cover public theme metadata, shell, wallet, checkout, places styles, detection, core integration, offers and travel. The travel editor keeps its search button after typing. An ambiguous location no longer reads a missing store, and a late map response cannot replace a manual selection.

- `npm test` passed 146 of 146. `python3 plan.py` validated 31 orders.
- `npm run test:browser` passed 17 Chromium fixtures. `npm run build` produced the static release candidate.
- `node tests/T12/quick-start.mjs <build>` passed two-card setup without typing, dining and Marriott recommendations and reopening Cards. `node tests/T30/app.mjs <build>` passed consent, simulated location, ambiguity, correction, denial and offline recall.
- `node tests/T12/built-app.mjs <build> <different-build>` passed checkout, export, offline restart, focus, large text and cache update recovery. Reviewed phone renders at 375, 390 and 430 CSS pixels across the checks. See [screens](../../artifacts/preview.html).

Accepted for local browser use. The revised build has not been published or checked on a physical iPhone. No live merchant, issuer or location access was tested. Starting point values are preferences. Account-specific offers, card availability and remaining spend still need shopper confirmation.
