# T32 handoff

- Route: GLM 5.4 through Claude Code. Session metadata reports the model as `glm-5.4[1m]`; the provider host is `api.z.ai` (Z.ai), checked without printing credentials. No nested delegation.
- Tracker: no Firebat tracker tool or card ID was available in this session, so nothing was recorded there.
- Prerequisite: T31's result still reads "Reviewer disposition pending". This task started on the coordinator's handoff instruction, not on a recorded pass.
- Changed: `.github/workflows/pages.yml`, `tools/rakuten-page.mjs`, `tools/rakuten_refresh.py`, `src/checkout/rakuten.mjs`, `docs/rakuten-release.md`, `tests/T32/`. `public/sw.js` was reviewed and left as is. It already bypasses the snapshot, and a test now pins that.
- `node --test tests/T32/*.test.mjs`: 9 passed, 0 failed.
- `npm test`: 157 passed, 0 failed. `python3 plan.py`: 35 validated orders.
- `npm run test:browser`: 18 Chromium fixtures passed at 375px, including the new `browser-offer-feed.mjs`.
- `npm run build` passed. `node tests/T32/app.mjs` passed. It builds as the workflow does, serves the build at the site root like Pages, and passes the static check.
- The earlier built-app checks still pass on the new build: `node tests/T30/app.mjs`, `node tests/T12/quick-start.mjs`, and `node tests/T12/built-app.mjs` with two builds of different content.

## What was verified

- **Scheduled job.** The cron entry is installed with the browser environment and matches `test-results/rakuten.crontab`. Its log file did not exist, so no scheduled run had executed. Recurring execution is unverified until the first run, due at 03:17 host time on 2027-01-01.
- **Command line.** The cron command was exercised in a real browser against a synthetic directory page. It indexed 81 synthetic offers in one anonymous session, blocked the page's third-party request, honored the daily stamp, and kept the last good snapshot through an empty page and a failed browser start.
- **Matching.** One lead and one link appear only for a current, exact, unambiguous match. An unrelated store, a similar name, a sub-store, a category, two rates, a stale, future, malformed, offline or missing file each leave the card pick unchanged. Private mode never reads the feed.
- **Boundary.** The feed is a plain same-origin GET with no cookies and no redirect. A snapshot with any field outside `{version, coverage, checkedAt, offers:[{merchant, rate}]}` is rejected whole.
- **Static delivery.** The workflow now writes a demo snapshot after the build, so it is not a build asset and is never precached. In the built app a changed file was seen on the next opening without a rebuild. The demo offers name no real merchant.
- **Static check.** `rakuten_refresh.py --verify-static` refuses a live snapshot, a snapshot with extra fields, a precached snapshot, a worker without the bypass, and private or local files.
- **Hosted origin.** `https://tapwise.vivekadithya.com` now serves a valid certificate. `/rakuten-offers.json` there returns 404, so nothing is published yet.

## Incident: two unintended live reads

While testing the cron command line, a test harness let the real public directory load twice on 2027-01-01 (UTC). Both reads were anonymous and GET-only, and their output went to temporary folders that were deleted. They exceed the once-a-day agreement for the local experiment by two reads. The harness now starts with no browser path and restores it only when its synthetic page is active, so it cannot reach Rakuten otherwise. The check requires the synthetic content in the result.

## Defects found and fixed in files this task owns

- `tools/rakuten-page.mjs` compared paths wrongly in its run-as-a-command guard. Invoked by cron it would have exited 0 with no output, and the old snapshot would have stayed. This was found before the first scheduled run.
- `tools/rakuten_refresh.py` failed on a first run when the output folder did not exist, because the daily stamp was created before the folder.

## Behavior change to review

A snapshot without a `coverage` label now reads as partial. The existing T09 fixture supplies one, and the label does not affect safety. Unknown fields still fail the whole file.

## Returned to the coordinator

- `src/checkout/checkout.css` makes `.checkout-rakuten` a row of inline-flex items, so the lead renders as three cramped columns at 375px. See `artifacts/offer-lead.png`. A grid layout for that class would fix it. The file is outside this task's write scope.
- Consider running `npm test` in the Pages workflow before publishing. It is not part of this change.

## Not verified

- A deploy of the revised workflow, and the demo snapshot served from the hosted origin.
- The first scheduled cron run and its log.
- Any physical iPhone check.

## Follow-up fixture isolation and mobile layout

- Follow-up by Codex (current session; provider/model metadata not independently exposed). `tests/T32/offers.test.mjs` forces a nonexistent PATH for every Python refresh subprocess; even the output-only negative case cannot launch Node or Chromium. No live directory request was made in this follow-up.
- `src/checkout/checkout.css` stacks the lead's title, explanation and activation link; the T32 browser fixture checks their positions and horizontal containment.
- `node --test tests/T32/*.test.mjs`: passed (1 test file). Targeted 375px browser fixture passed with external requests blocked. Built-app fixture check passed, including scanner interception, 81 synthetic offers and static verification. A 375px screenshot was inspected: lead text and link are readable and stacked. No real device tested.
- `npm test`: 33 of 34 test files passed; T26 failed outside this follow-up's scope. Coordinator review pending.
