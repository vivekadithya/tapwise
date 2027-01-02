# TapWise work orders

Read AGENTS.md and CONTRACT.md before taking a task. All work orders start unassigned. Each Test line is the focused command, followed by the mandatory acceptance gate in AGENTS.md. Every task also owns its matching tests directory. Paths are relative to this project.

T26 revised the visit to automatic store detection. The saved-store flow built by T07, T09 and T12 stays as the manual fallback and its tests remain in force. T27–T30 make detection the default first screen.

## T01 Foundation and shared interfaces

- Model: Terra
- Needs: -
- Owns: package.json package-lock.json src/contracts/ tools/ tests/support/
- Stack: Node 22, browser ES modules, JSDoc, node:test, Playwright
- Build: Create the shared record types, boundary validators, fixture builders and interfaces in CONTRACT.md. Provide synthetic clock, offline adapter, isolated screen host, static build, local server and portable browser runner. Pin required dev tooling and define npm test, npm run test:browser and npm run build. Include setup instructions in tools/ and a fixture host for loading optional feature registrations against the core without editing its entry point. Keep output paths isolated per run. Use the records and public entry points in CONTRACT.md as the source of truth. Provide one valid fixture per boundary and reject unsupported versions before passing data to feature code.
- Pass: From a clean checkout the documented setup, build and runners work. Round-trip the example snapshot. Reject invalid IDs, unknown versions, non-integer money, invalid dates and denominator zero. A real browser loads a test module with external requests disabled.
- Test: `node --test tests/T01/*.test.mjs`

## T02 Five-card earn rules

- Model: GLM
- Needs: T01
- Owns: src/catalog/
- Stack: ES modules, versioned JSON, node:test
- Build: Seed all five named US products from current issuer terms. Keep earn bands, caps, exclusions, program, transfer eligibility, network, bonus windows, source and effective dates in data. Include general spend, drugstore, grocery, restaurant, travel, gas, Costco and Marriott cases. Label uncertain terms for confirmation.
- Pass: Every product resolves to a sourced base rule. Check drugstore, Costco warehouse versus pump, category cap crossing, Marriott property versus general spend, and Amex cycle counts. Unknown product prompts selection. Costco cashback cannot be treated as Citi transferable points.
- Test: `node --test tests/T02/*.test.mjs`

## T03 Local state and recovery

- Model: Terra
- Needs: T01
- Owns: src/storage/
- Stack: IndexedDB, browser ES modules, Playwright
- Build: Implement the versioned repository with per-shopper isolation, revision checks and atomic writes. Support validated export, preview, restore, migration and erase. Exclude secrets and transient location information. Provide clear handling for quota and storage failures. Validate imports before opening a write transaction. In that transaction read and compare the revision, apply all changes and increment the revision once. On conflict abort and offer reload.
- Pass: Prove persistence after reload, two-tab conflict safety, no cross-profile leak, valid backup round trip, rollback on malformed import and interrupted write, repeatable migration and complete local erase. Exercise actual browser storage.
- Test: `node --test tests/T03/*.test.mjs`

## T04 Household card setup

- Model: GLM
- Needs: T01
- Owns: src/wallet/
- Stack: HTML, CSS, browser ES modules, Playwright
- Build: Build the isolated setup and edit screen using injected catalog and store fixtures. Select shopper, products, ownership or authorization, Apple Pay presence, physical carry, optional default and point values. Show the device reminder privacy setting. Let a user update dated counters and correct setup later. Show saved cards as editable rows, use a card-specific sheet for methods and ownership, and add searchable selection from the supported catalog. Support a manually shared partner card without implying bank linkage. Preserve legacy records, advanced settings and independent shopper data.
- Pass: Two profiles can use different methods and valuations. Removing or disabling a card invalidates its pick. No default required. Re-entering the screen preserves selections. Keyboard navigation and validation work at 375px.
- Test: `node --test tests/T04/*.test.mjs`

## T05 Offer eligibility and stacking

- Model: Sol
- Rationale: Overlapping exclusions, caps and thresholds can make the best individual offer lose to a valid combination. Cross-check against exhaustive small baskets.
- Needs: T01
- Owns: src/eligibility/
- Stack: Pure ES modules, rational arithmetic, node:test
- Build: Evaluate a card and method against normalized issuer offers, linked rewards and loyalty discounts. Apply subtotal, time zone, merchant, channel, activation, use and cap checks. Deduplicate source IDs. Select the most valuable permitted combination and return itemized exclusions and conditional opportunities.
- Pass: Cover $49.99 versus $50, unknown amount, end instant, timezone rollover, exclusive and compatible offers, exhausted cap, duplicate import, wallet uncertainty, missing Rakuten link and wrong shopper. A public lead never adds confirmed value.
- Test: `node --test tests/T05/*.test.mjs`

## T06 Best-card calculator

- Model: Sol
- Rationale: Earn tiers, cycle bonuses and payment-specific offers interact across different point currencies. Check exact comparisons at boundaries and prove input-order independence.
- Needs: T02 T05
- Owns: src/ranking/
- Stack: Pure ES modules, integer or rational math, node:test
- Build: Implement rank over feasible card and payment-method pairs. Apply tiered rates, confirmed counters, remaining caps, valuation and evaluated offers. Preserve raw reward units, stable ties and conditional thresholds. Accept an optional verified trip preference and respect the permitted value tradeoff. Produce a short reason and alternative.
- Pass: Reproduce the CVS amounts in CONTRACT.md, including the $8.40 physical pick. Verify no amount, no eligible card, disabled cards, network rejection, exact ties, near-tie opt-in, a 20th transaction and cycle reset. Shuffle input order and obtain the same result.
- Test: `node --test tests/T06/*.test.mjs`

## T07 Branch and merchant lookup

- Model: GLM
- Needs: T01
- Owns: src/places/
- Stack: ES modules, browser Geolocation API, local branch index, Playwright
- Build: Provide an editable list of saved locations with stable IDs, merchant aliases, accepted methods, network and category overrides. Search locally by name or category. On request rank saved branches by distance and reported accuracy. Ask for a choice when two are plausible or the merchant is nested.
- Pass: Test standalone CVS, CVS in Target, overlapping coordinates, renamed store, denied permission, unknown merchant and offline category search. The screen works without GPS and retains a correction for only that branch.
- Test: `node --test tests/T07/*.test.mjs`

## T08 Installable phone shell

- Model: Terra
- Needs: T01
- Owns: src/shell/ public/
- Stack: HTML, CSS, Web App Manifest, service worker, Playwright
- Build: Build a mobile shell with an accessible navigation host, error recovery, icons, safe area padding, deep links and an offline app shell. Define a build-time asset list, cache only versioned static files and safely replace old caches. Use injected screen modules and a fixture entry for independent development. Precache only the build manifest assets. Install into a new versioned cache, activate after successful install and retry a failed update while the prior shell remains usable.
- Pass: Verify first load then offline relaunch, direct route reload, cache upgrade and recovery from missing assets. No personal API response enters static caches. Inspect 375px and 430px layouts including large text and focus order.
- Test: `node --test tests/T08/*.test.mjs`

## T09 Checkout recommendation screen

- Model: GLM
- Needs: T01
- Owns: src/checkout/
- Stack: Browser ES modules, HTML, CSS, Playwright
- Build: Render a fixture Pick as the first visible content with store, one card, method and reason. Support optional amount, quick store correction, alternatives, conditional offers, payment cautions and value breakdown. Include a way to record the card actually used when that feature is connected.
- Pass: At phone width card and payment method are visible without scrolling. Changing subtotal across the threshold updates the choice. Missing amount, offline, expired reward, no card and private profile have actionable states. Render HTML-like merchant names safely.
- Test: `node --test tests/T09/*.test.mjs`

## T10 Export safe arrival picks

- Model: Terra
- Needs: T06 T07
- Owns: src/snapshot/
- Stack: ES modules, versioned JSON, Web Share or file download, Playwright
- Build: Generate precomputed amount-free picks and independent base alternatives for saved stores. Bound validity by rule, counter, offer and refresh deadlines. Export a minimal file for the active profile. Show the last exported revision, dirty state and instructions to replace the file. Keep canceled exports pending. Use the existing ranker twice, once with eligible offers and once without offers. Take the earliest applicable cutoff for each result. Only record a replaced file after user confirmation.
- Pass: Round-trip the contract JSON, private mode and null picks. On eligibility change mark the prior file outdated. Verify no sensitive fields, expired promotional fallback, old versions, invalid dates, cancelled sharing, missing share support and next-day rollover.
- Test: `node --test tests/T10/*.test.mjs`

## T11 iPhone arrival and on-demand Shortcuts

- Model: GLM
- Needs: T01
- Owns: shortcuts/arrival/
- Stack: Apple Shortcuts, Files, JSON fixtures, node:test
- Build: Write exact action-by-action instructions for selecting a local file and branch, checking version and dates, and showing one notification. Include Siri and Action Button lookup, Run Immediately where supported, privacy wording, distinct return visits and permission recovery. Use the T01 sample. Provide valid and broken samples and an expected-output table. Reserve end-to-end device acceptance for T12.
- Pass: Validate all example files against the shared schema or intended rejection. Cover expired offer, stale base, missing file, private mode, ambiguous branch and unsupported version. Instructions specify which actions need manual iPhone setup and how to replace the file.
- Test: `node --test tests/T11/*.test.mjs`

## T12 Integrate and walk-test the first visit

- Model: Terra
- Needs: T03 T04 T08 T09 T10 T11
- Owns: src/main.mjs src/integration/core/ docs/first-visit.md
- Stack: Browser ES modules, Playwright, installed iPhone PWA, Apple Shortcuts
- Build: Compose the wallet, store, calculator, saved places, checkout, snapshot and shell with the real repository. Expose start(features) for injecting independent rewards and travel registrations in the T01 host. Supply a personal HTTPS setup procedure and a reset path. Test an exported file on the phone and document device, iOS version, elapsed time and conditions. Keep physical identifiers out of results. Follow the T01 contracts for wiring. Check the browser flow first, then compare the exported JSON with the phone result to locate the failing boundary.
- Pass: Start clean, set up cards, save CVS, export and walk into the region with the phone locked and app closed. Receive the right card and method even for a default match. Repeat after leaving, replacing the file and losing data connectivity with location active. Check permission denial, stale file and on-demand recovery. Browser and physical evidence required.
- Test: `node --test tests/T12/*.test.mjs`

## T13 Public offer lookup

- Model: GLM
- Needs: T01
- Owns: src/discovery/
- Stack: Fetch, AbortController, ES modules, node:test
- Build: Use the documented public Offer.love search with only the merchant query. Normalize results, filter relevant issuers, cache with checked time, collapse duplicates and handle truncation. Test browser access from the intended origin. If blocked, supply a public search link and import path.
- Pass: Replay unrelated Capital One results for CVS, a relevant lead, empty response, rate limit, schema drift, timeout, CORS failure and stale cache. Send no wallet or location data. A matching result remains an unverified lead.
- Test: `node --test tests/T13/*.test.mjs`

## T14 Offers and Rakuten checklist

- Model: GLM
- Needs: T01
- Owns: src/offers-ui/
- Stack: HTML, CSS, ES modules, Playwright
- Build: Build a searchable list by issuer, card, store and expiration. Provide entry or correction of terms, status and remaining uses. Show separate steps to open the issuer and Rakuten in-store pages, link a card, add the offer and confirm in the app. Add a pasted-text field for local imports.
- Pass: Opening a link never sets activated. Show unknown eligibility and physical tracking advice, expiry and online-only exclusions. A confirmed offer can be revoked. Test keyboard entry, date display and switching between profiles.
- Test: `node --test tests/T14/*.test.mjs`

## T15 Personal offer import and refresh

- Model: Terra
- Needs: T01
- Owns: src/import/ docs/import.md
- Stack: Browser ES modules, local file and text parsing, optional user-run local adapter, node:test
- Build: Implement a preview and confirm workflow for copied text, iPhone Live Text from screenshots and structured files. Extract merchant, amount, threshold, dates, method and channel. Preserve uncertain fields for review. Support documented personal offer exports or an opt-in local Offer.love adapter if authorized and supported. Keep secrets out of client bundles. Default to manual import. Map known fields into the T01 schema, leave ambiguous fields unset, then validate and preview before one confirmed write. Use a stable source ID for refresh.
- Pass: Test ambiguous dates, multiple cards, malformed files, a repeated import, changed terms, redeemed records and partial refresh. No unsolicited upload, activation or account linking. Show last success and support a complete offline manual path when authenticated access is unavailable.
- Test: `node --test tests/T15/*.test.mjs`

## T16 Track purchases and missed rewards

- Model: Sol
- Rationale: Duplicate tap events, refunds and corrections can corrupt several counters across billing cycles. Verify replay, reversal and retry invariants together.
- Needs: T01
- Owns: src/history/ shortcuts/transaction/
- Stack: ES modules, IndexedDB repository interface, Apple Shortcuts, Playwright
- Build: Capture actual card and method by one-tap confirmation or optional per-card Wallet trigger with an explicit handoff. Reconcile duplicates, pending taps, reversals, refunds and billing boundaries. Preserve the original recommendation and valuation for a dated comparison. Let the shopper correct counts and actual rewards.
- Pass: Test a tap and manual log for the same purchase, two distinct equal purchases, refund, counter reaching 20, cycle reset and edits. Only confirmed events affect counters or consume an offer. Separate estimates from reported rewards. Do not infer use from arrival.
- Test: `node --test tests/T16/*.test.mjs`

## T17 Integrate the rewards workflow

- Model: Terra
- Needs: T12 T13 T14 T15 T16
- Owns: src/integration/rewards/ docs/offers.md
- Stack: ES modules, Playwright, iPhone Shortcuts
- Build: Export a rewards registration and run it against the real core via the T01 host. Connect discovery, personal import, activation checklist, history and calculator. Invalidate recommendations and exports after changes. Show when the available offer list is partial and when each source last refreshed. Document the full manual route and optional actual-card logging path. Keep the existing eligibility and purchase calculations in their owning modules. Refresh the view and export status from the newly committed store revision.
- Pass: Demonstrate public lead to confirmed compatible stack to physical card pick to recorded redemption to changed next pick. Test unsupported API and offline mode, undo, no duplicate ingestion and profile isolation. Verify any advertised Wallet automation on a phone.
- Test: `node --test tests/T17/*.test.mjs`

## T18 Transfer partner directory

- Model: GLM
- Needs: T01
- Owns: src/partners/
- Stack: Versioned JSON, ES modules, node:test
- Build: Catalog all published direct airline and hotel transfer partners for the supported US programs, including Amex Membership Rewards, eligible Wells Fargo Rewards, Chase Ultimate Rewards and Bonvoy outbound routes. Document sources, effective dates, product exceptions, ratios, minimums, increments and processing estimates. Treat unknowns explicitly.
- Pass: Compare every program list with a dated source inventory. Flag incomplete coverage and stale entries. Test a product-specific Hyatt ratio change, a one-way transfer, a removed partner and the Costco cashback exclusion. Preserve unsupported fields as unknown.
- Test: `node --test tests/T18/*.test.mjs`

## T19 Resort identification and eligibility

- Model: Terra
- Needs: T01
- Owns: src/resorts/
- Stack: ES modules, local property directory, URL parser, node:test
- Build: Match a pasted official URL, name and destination against curated properties, aliases and verified participation records. Include Hyatt Ziva Cancun, another similarly named resort and an independent property fixture. Store dates, room type and guest counts. Prompt the shopper to confirm uncertain matches or add a verified property manually. Try a canonical official property URL first, then exact normalized name plus destination. Require confirmation for nonunique or conflicting results.
- Pass: Resolve an exact resort to the correct program with a dated source. Distinguish similar names, unsupported links, conflicting brands, nonparticipating properties and changing affiliations. A match never creates an invented award quote. Preserve manually corrected mappings.
- Test: `node --test tests/T19/*.test.mjs`

## T20 Transfer math and travel preferences

- Model: Sol
- Rationale: Bonus caps, rounding order and fixed transfer increments can produce an incorrect irreversible transfer recommendation. Prove minimum feasible amounts against a small exhaustive reference.
- Needs: T01
- Owns: src/transfers/
- Stack: Pure ES modules, integer math, node:test
- Build: Compute directed routes per eligible account, outstanding points, minimum transferable increments, bonus caps, balance constraints, fees, timing and cash alternative. Support award price entered by user. Provide a goal preference only for a verified, reachable route with a shortfall. Keep each household member's path distinct.
- Pass: Prove the 64,000 versus 80,000 case and one increment below it. Cover zero gap, insufficient balance, caps, fractional rounding, expired terms, restricted account, fees, lack of availability, delayed posting and more expensive redemption. A route never silently pools points.
- Test: `node --test tests/T20/*.test.mjs`

## T21 Bonus feed and source health

- Model: Terra
- Needs: T01
- Owns: src/bonus-source/ jobs/bonuses/
- Stack: Node ES modules, fetch, schema validation, local JSON, node:test
- Build: Define a normalized source format. Check access terms and identify a free permitted public input. Create a bounded, rerunnable Firebat refresh job with conditional fetch, provenance, deduplication and atomic replacement. Provide a manual import for unsupported sources. Keep public bonus data independent of household state. Document refresh schedule and source coverage. Validate a complete candidate feed in a temporary file before atomic replacement. Preserve prior data and record the last attempt separately on failure.
- Pass: Test a duplicate, amended rate, ended promo, partial feed, server failure and format change. Preserve last good data with stale status. Require a dated successful live source check for any automatic coverage claim. If unavailable, record the automated path as blocked and verify manual import.
- Test: `node --test tests/T21/*.test.mjs`

## T22 Wishlist alerts and daily automation

- Model: Terra
- Needs: T18 T20 T21
- Owns: src/alerts/ shortcuts/bonuses/
- Stack: ES modules, local alert ledger, iOS Shortcuts, JSON fixtures
- Build: Match watched program pairs against product-specific bonuses. Export a minimal watch list with opaque IDs. Supply a daily Shortcut recipe that checks a reachable public feed, filters for watched pairs and persists last-seen terms locally. Include a foreground fallback. Recalculate specific savings inside the PWA with current balances. Document dedupe boundaries between devices. Use the existing quote function for savings. Key alerts by watch, source promotion and material terms, excluding fetch timestamps. Persist successful delivery state per channel.
- Pass: Replay the same feed twice, changed bonus, expiry, time zone boundary, stale input, short promo, ineligible card and outage recovery. No repeated identical notice from a single channel. Public leads ask for verification. Require issuer confirmation and fresh award availability for actionable guidance.
- Test: `node --test tests/T22/*.test.mjs`

## T23 Partner explorer and trip wishlist

- Model: GLM
- Needs: T01
- Owns: src/travel-ui/
- Stack: Browser ES modules, HTML, CSS, Playwright
- Build: Build isolated partner search by program and destination, a resort URL/name form, match confirmation, dates, guests, balances, cash and award inputs. Display funding account, gap, source age, bonus expiry, savings, and a link to verify at the issuer. Include watch, pause, edit and delete controls.
- Pass: Exercise the Cancun example, a missing award price, incomplete directory, mixed account ownership, stale availability and inaccessible feed. Editing dates invalidates the old quote. Deleting a watch marks its export outdated. No action initiates a transfer.
- Test: `node --test tests/T23/*.test.mjs`

## T24 Integrate travel planning and checkout

- Model: Terra
- Needs: T12 T19 T22 T23
- Owns: src/integration/travel/ docs/trips.md
- Stack: ES modules, Playwright, iPhone personal automation, Firebat job
- Build: Export a travel registration and run it against the real core via the T01 host. Connect the actual directory, property matching, quotes, feed, alerts and preference to the app. Document how to configure a watch, refresh and verify a potential transfer. Let the shopper see any tradeoff at checkout. Use a test feed with synthetic data on the intended host for device checks. Pass verified preferences into the existing ranker and reuse the quote module. Invalidate a previous preference when dates, eligibility or balances change.
- Pass: Save Cancun, match Hyatt, select an eligible account, alert once for a new bonus, recalculate the gap and recheck award availability. Show a tie change only for an eligible shopper within tolerance. Verify a locked-phone scheduled run and a repeated unchanged run. Record any unavailable live coverage separately.
- Test: `node --test tests/T24/*.test.mjs`

## T25 Personal release and regression audit

- Model: GLM
- Needs: T17 T24 T32 T34 T35
- Owns: src/main.mjs docs/release.md
- Stack: Node test runner, Playwright, real iPhone Safari and installed web app
- Build: Wire both accepted registrations into the production entry point. Rebuild and test a clean installation, upgrade, offline recovery, data backup and reset. Inspect mobile layouts and network traffic. Run a synthetic day from store arrival through purchase, offer expiry, and a travel bonus. Document setup, source refresh duties, operational limitations, measured cost and rollback. Return regressions to the file owner for correction and retest. Follow the milestone scenarios in order using a fresh profile and a prior-version fixture. Isolate failures to one feature before requesting changes.
- Pass: All required suites and physical checkpoints pass. No account data in static artifacts, telemetry, logs or public feeds. Confirm $0 incremental operation, accessible launch, offline pick, file replacement, alert deduplication and recovery on storage loss. List any conditional integration as unavailable until actually proven. Do not mark unresolved required scope complete.
- Test: `node --test tests/T25/*.test.mjs`

## T26 Contract and work orders for automatic store detection

- Model: GLM
- Needs: -
- Owns: CONTRACT.md TASKS.md
- Stack: Markdown, node:test
- Build: Revise the visit definition, location rules, lookup disclosure, detection records and seams in CONTRACT.md, and add reference cases with synthetic positions. Add work orders T27–T31 and make T25 depend on the new integration. Keep the saved-store flow as the manual fallback.
- Pass: `python3 plan.py` validates every order. A test reads the contract and confirms that it no longer limits location to a user-initiated search, names the single lookup provider and what it sends, lists the three ordered sources, forbids storing a fix, and defines the detection interfaces.
- Test: `node --test tests/T26/*.test.mjs`

## T27 Place identification engine

- Model: GLM
- Needs: T26
- Owns: src/detect/engine/
- Stack: Pure ES modules, node:test
- Build: Implement distance to points and footprints, a bounded `locate` over an injected Geolocation provider, a reviewed brand directory with canonical merchant IDs, categories and name aliases for the catalog's excluded grocery merchants, Costco, Sam's Club, BJ's, their fuel desks and Marriott Bonvoy brands, `identify(place)` from name, brand, type and footprint, `decide(fix, {remembered, nearby})` and `toStore(candidate)`. Use no clock, network or storage.
- Pass: A standalone store containing the fix matches. Two businesses 14 m apart produce a choice. A pharmacy or restaurant inside another merchant produces a choice and, when chosen, uses the host merchant and an unconfirmed category. A sub-store of the same brand keeps the brand's identity. Fuel keeps its gas category. A remembered place within its radius matches without a lookup. Denied, unavailable and timed-out location are distinct errors. The transient Store has no coordinates and a stable ID.
- Test: `node --test tests/T27/*.test.mjs`

## T28 OpenStreetMap nearby lookup

- Model: GLM
- Needs: T27
- Owns: src/detect/osm/
- Stack: ES modules, fetch, AbortController, Overpass QL, node:test
- Build: Build `nearbyPlaces(fix, options)` as one POST to the Overpass API for shops, dining, fuel, pharmacies, lodging, transit, charging and branded businesses. Round coordinates to five decimals. Bound the radius to 150–300 m by accuracy. Abort on a timeout, cap response size and element count, and return point and footprint shapes without identity decisions. Keep a short in-memory cache per rounded position and allow one request per five seconds. Type every failure. No live network in tests.
- Pass: Fixtures for node, way and relation shapes. The request carries only position and radius. Cover rounding, abort and timeout, rate limit, server error, HTML and malformed bodies, oversize and empty results. A repeated call within the cache window makes no second request. Consent is decided outside this module.
- Test: `node --test tests/T28/*.test.mjs`

## T29 Automatic checkout screen

- Model: GLM
- Needs: T27 T28
- Owns: src/here/
- Stack: Browser ES modules, HTML, CSS, Playwright
- Build: Build the first screen and its controller: onboarding for location, the lookup consent that names OpenStreetMap and what is sent, status messages, a one-tap chooser for ambiguous places, a correction from the store title, an offline manual search across saved stores, reviewed brands and categories, category confirmation, and an action to remember the current store. Render the pick through an injected `renderPick`. Accept injected geolocation, lookup, storage and timers.
- Pass: A match shows the pick without a tap. A choice shows candidates and no pick until one is chosen. Denied permission, declined consent, a failed lookup, offline and no result each leave manual search. Untrusted names render as text. Status changes are announced. Layout and focus hold at 375px and 430px with large text.
- Test: `node --test tests/T29/*.test.mjs`

## T30 Integrate automatic detection

- Model: GLM
- Needs: T29 T12
- Owns: src/integration/core/ src/checkout/ src/places/ docs/first-visit.md README.md
- Stack: Browser ES modules, Playwright, Node, static build
- Build: Make detection the default first screen with the real repository. Persist the lookup setting per installation and offer it on Local data. Fall back to the last chosen store when detection is unavailable. Let the checkout title show the source and distance and open the correction. Save a detected store without coordinates when a payment is recorded, and with coordinates when the shopper remembers it. Update the saved-stores copy and the first-visit document with setup, permissions, disclosure and fallbacks.
- Pass: In the built app, an emulated fix with an intercepted lookup shows the right pick without selecting a store. An ambiguous result asks. A denied permission keeps manual search and the last store. An offline opening with a remembered place matches. Recording a payment keeps history working. Coordinates appear in shopper state only after remembering. `npm run build` passes and the screens fit 375px and 430px.
- Test: `node --test tests/T30/*.test.mjs`

## T31 Attach offers to detected merchants

- Model: GLM
- Needs: T30 T14
- Owns: src/offers-ui/
- Stack: Browser ES modules, HTML, Playwright
- Build: Let a shopper attach an offer to a merchant that was detected but never saved. Offer saved stores first, then reviewed brands and the detected store. Keep the merchant ID identical to the one detection produces so eligibility matches.
- Pass: An offer for a detected store applies to its pick and to the redemption checklist. Existing saved-store offers are unchanged. An unknown merchant still needs a saved store. No offer is activated by detection.
- Test: `node --test tests/T31/*.test.mjs`

## T32 Publish and verify the checkout offer snapshot path

- Model: GLM
- Needs: T31
- Owns: .github/workflows/pages.yml tools/rakuten-page.mjs tools/rakuten_refresh.py src/checkout/rakuten.mjs public/sw.js docs/rakuten-release.md
- Stack: Python 3, Node 22, Playwright, Firebat cron, GitHub Pages, synthetic JSON
- Build: Review the existing Firebat job and anonymous pagination. Use one browser session per scheduled scan and keep live experimental crawling on Firebat. Review deduplication and merchant matching, preserve last good data, and distinguish partial coverage and stale data. Verify a static delivery path on the existing HTTPS origin using a synthetic snapshot. Keep the public production build free of real financial data and secrets. Do not mirror or publish live scraped Rakuten data where source terms do not permit it. Document how to replace the source with an authorized feed, disable the job and roll back the frontend.
- Pass: Verify the existing cron entry and its output or record why recurring execution is unverified. Test match, unrelated store, wrong merchant variant, stale, malformed, pagination failure, offline and ambiguous rate. The card pick remains available. Observe one explicit activation link only for a current positive match. No credential, account state, activation request or personal coordinates cross the public feed boundary. Demonstrate that Pages can consume a fixture without stale service worker data and document the live feed gate.
- Test: `node --test tests/T32/*.test.mjs`

## T33 Prototype private read-only transaction sync

- Model: GLM
- Needs: T03
- Owns: src/transaction-sync/ jobs/transactions/ docs/transaction-sync.md
- Stack: Node 22, documented provider API, private local storage, fixtures, node:test
- Build: Recheck Plaid Trial eligibility and bank coverage. Prototype with the provider sandbox or synthetic responses. Define a documented boundary for account mapping, posted transactions, modifications, removals, reconnect and sync cursor. Make sync private to Firebat or the device, with a clear reconnect status. Keep production credentials out of GitHub and the PWA. Record cost and coverage by provider. Leave real enrollment behind a deliberate user authorization and use a paid provider only with spending approval.
- Pass: Test duplicate and retried pages, transaction removal or correction, two shoppers, ambiguous card mapping, provider outage, and reconnect. Commit the cursor only after preserving the corresponding data. Prove all personal data stays outside static files, logs and fixtures. Document live connection blockers without claiming verified bank coverage.
- Test: `node --test tests/T33/*.test.mjs`

## T34 Track monthly points and bonus progress

- Model: GLM
- Needs: T33 T06 T16
- Owns: src/monthly-rewards/ docs/monthly-rewards.md
- Stack: Browser ES modules, existing catalog, Node fixtures, Playwright
- Build: Reuse earning rules with the T33 transaction seam. Group by shopper, period and rewards program. Use confirmed categories and verified terms when available and show uncertainty when merchant codes, caps, cycle bonus, or rules are unknown. Add a compact monthly view through an existing feature registration seam. Track welcome bonus progress with explicit dates, threshold and terms. Support optional evidence that explicitly states credited rewards. Keep PDF upload optional, and avoid adding a mail integration unless actionable reward data is verified and access is authorized.
- Pass: Show program-specific estimates without adding points across programs. Compare with confirmed issuer activity when available and leave unverified bonuses unconfirmed. Cover a refund, duplicate or corrected transaction, cross-cycle posting, shared issuer point balances, Costco cash back, and ambiguous base or bonus attribution. The workflow works with synthetic sync and needs no monthly upload.
- Test: `node --test tests/T34/*.test.mjs`

## T35 Verify the travel bonus source and alert gates

- Model: GLM
- Needs: T24
- Owns: jobs/bonuses/ docs/trips.md
- Stack: Existing Node feed adapter, iOS Shortcuts, synthetic and permitted public inputs
- Build: Review the existing manual import and refresh job. Verify a free permitted public machine-readable source before enabling recurring retrieval. If none is verified, exercise the existing flow with fixtures and document the coverage gap. Keep offer terms, timestamp and provenance. Keep watchlists private. Verify any phone-only checks during T25 with access to the device.
- Pass: A supported bonus surfaces once, an amended rate can trigger a new notice, and an expired or stale item gives no actionable recommendation. Record whether a live source is authorized, reachable and successfully checked. No automated points transfer or silent dependency on a paid source.
- Test: `node --test tests/T35/*.test.mjs`
