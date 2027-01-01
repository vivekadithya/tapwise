# Rakuten offers at checkout: release note

TapWise can show one line under the card pick when Rakuten's public in-store directory advertises a rate for the store: **Rakuten · 5% advertised in store**, with one link to the directory. It is advertising evidence, not a confirmed reward. The shopper verifies the location, links a card and activates on Rakuten. The feed never changes the card pick, the confirmed rewards or the payment method.

## What exists

| Piece | Where | State |
|---|---|---|
| Daily reader of the public directory | `tools/rakuten_refresh.py`, `tools/rakuten-page.mjs` | Runs on Firebat by cron. Output stays local. |
| Checkout reader and match | `src/checkout/rakuten.mjs` | Reads one same-origin file. Shows a lead only for a current, exact, unambiguous match. |
| Service worker bypass | `public/sw.js` | The snapshot is never served from the build cache. |
| Static delivery | `.github/workflows/pages.yml` | Publishes demo offers only, after a check of the build. |

The snapshot is same-origin JSON with exactly `version: 1`, `coverage`, a UTC `checkedAt` and `offers`, a list of `{merchant, rate}`. Any other field makes the app reject the whole file, so account state, credentials and positions cannot travel through it.

## What the app does with a snapshot

| Snapshot | Result |
|---|---|
| Current, one rate for the store's merchant | One lead and one link to `rakuten.com/in-store` |
| Unrelated store, or a name that is only similar (`Nordstrom` against `Nordstrom Rack`) | Nothing. The card pick stands alone. |
| A category, or a sub-store inside another merchant | Nothing |
| Two different rates for one merchant | Nothing |
| Older than 26 hours, dated in the future, malformed, too large, slow or missing | Nothing |
| `coverage: "synthetic"` | Treated like any other snapshot, and marked as demo in the data it returns |

Coverage is always partial: the reader sees the batches the public page offers, not every Rakuten merchant. No lead therefore means "nothing matched in what was read", never "no offer exists".

## The scheduled job

- The entry runs at 03:17 host time and writes `test-results/rakuten-site/rakuten-offers.json`, which is not committed.
- One anonymous browser session per scan. It sends only plain GET requests to Rakuten's own origins and carries no login, cookie or stored state.
- A stamp file limits the experiment to one request per UTC day, including after a failure.
- A failed or empty read leaves the previous snapshot in place. The app then shows nothing once it is 26 hours old.

Verified on 2027-01-01 (UTC): the entry is installed with the browser environment, and matches `test-results/rakuten.crontab`. The log file did not exist, so no scheduled run had executed. The first is due at 03:17 host time. The last manual run had indexed 80 offers with 80 distinct merchants.

The command line itself was exercised in a real browser against a synthetic directory page. It indexed 81 synthetic offers in one anonymous session, blocked the page's third-party request, honored the daily stamp, and kept the last good snapshot through an empty page and a failed browser start. That is the same code the cron entry runs, but it is not a run of the real page.

Request log. The experiment is meant to read the directory once a day. On 2027-01-01 (UTC) two extra reads happened by mistake while that command line was being tested: a test harness let the real page load twice. Both were anonymous, used plain GET requests, and their output went to temporary folders that were deleted. The test harness now cannot reach Rakuten unless its synthetic page is active.

To confirm the first scheduled run:

```bash
tail -n 5 test-results/rakuten-refresh.log
python3 -I -c "import json; print(json.load(open('test-results/rakuten-site/rakuten-offers.json'))['checkedAt'])"
```

Expect one `Indexed … public offers` line and a `checkedAt` from after 03:17 host time. `Public directory already requested today` means a manual run already used that UTC day.

## Disable the job

1. Remove the line with `tools/rakuten_refresh.py` from the `agentadmin` crontab (`crontab -e`). This stops new requests. No other change is needed: the app shows nothing once the last snapshot is 26 hours old.
2. To forget the data as well, delete `test-results/rakuten-site/rakuten-offers.json` and the stamp file `.rakuten-offers.json.<date>` beside it.

## Live feed gate

Live Rakuten data may leave Firebat only when all of these are true:

1. The source's terms, or a written permission from the source, allow automated retrieval and redistribution for this use.
2. The distribution path is reviewed and named here.
3. The owner approves the rollout.
4. The Pages workflow is changed on purpose in the same change that names the source.

Rakuten's terms restrict automated access and indexing. The owner approved the local experiment after that was discussed. That approval does not establish permission from the source and does not extend to redistribution. Until every gate holds, the workflow publishes demo offers only and `--verify-static` refuses anything else.

## Replace the source with an authorized feed

The app reads only `rakuten-offers.json` at the site root. An authorized source needs no change in the app.

1. Obtain a feed that is documented and permitted for this use, or an export the owner is allowed to publish.
2. Convert it to the snapshot shape. Merchant names must be the names the app sees, so keep exact merchant names and write rates as `5%`, `2.5%` or `$10.00`.
3. Publish it at the site root by the same path as the demo snapshot, with `coverage: "partial"`, and update the live feed gate above with the source and its terms.
4. Keep the file fresh. A file older than 26 hours shows nothing.

Keep credentials out of the workflow. If a feed needs a secret, store it as a GitHub Actions secret and never print it.

## Roll back the frontend

- **Remove the lead for every store:** run the Pages workflow with **offer snapshot** set to `none`. The next deploy has no snapshot file, so the app shows nothing. The card pick is unaffected.
- **Restore the previous site:** deploy the previous commit on `main`. The service worker keeps the prior shell until the new one has installed, and it never caches the snapshot.
- **Stop only the Rakuten line in code:** revert the checkout change that reads the snapshot.

## Verification in this change

- `node --test tests/T32/*.test.mjs` covers matching, the feed request, the service worker bypass, the scanner's request policy and pagination, the refresh script and the static check.
- `node tests/T32/app.mjs` builds the app the way the workflow does and serves it like Pages. It needs the Playwright browser path in the environment. It checks a demo snapshot consumed on the first screen, a changed snapshot seen without a rebuild, stale, malformed and missing files, a real merchant never matching a demo offer, and the cron command line against a synthetic directory page.
- Not verified here: a deploy of the revised workflow, and the first scheduled run. Both need the owner's push and the next cron execution.

One layout issue was seen at 375 px and is not fixed in this change, because the stylesheet belongs to another task: the lead lays out as three narrow columns. A grid layout for `.checkout-rakuten` in `src/checkout/checkout.css` would fix it.

## Related

- [Offers](offers.md) for saved and confirmed offers, which do change the pick.
- [First store visit](first-visit.md) for installation and location.
