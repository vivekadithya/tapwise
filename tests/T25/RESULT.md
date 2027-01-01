# T25 release checkpoint

- Verified all project modules in the Node suite and all local UI fixtures in Chromium. See the work order RESULT files for acceptance evidence and model routing.
- Verified a real static build at a subpath: setup, checkout, arrival export, offline reload, failed asset update retaining the old cache, successful retry, large-text width checks and keyboard focus. The rendered screenshot is in `artifacts/installed-checkout-preview.png`.
- Verified local backup preview without a write, restored the shopper backup, and erased the synthetic data. The private arrival payload omitted addresses, coordinates, shopper and card identities, and trip data.
- Verified the T17 offer redemption and reversal integration, and T24 resort/bonus integration with a separate funding account. Transfer recommendations require verified current terms and inventory, and public bonuses remain hypothetical.
- The physical device checks for T12, optional Wallet triggers for T16, and background alerts for T22/T24 are not available on Firebat. No authorized reachable bonus endpoint was found, so no scheduler or live feed was installed. No paid infrastructure was provisioned.
- Reviewer disposition: browser implementation and personal deployment instructions verified. Release remains pending the physical iPhone and configured-source checks.

## Terra implementation pass

Terra workers handled the T32 test isolation and offer layout, the T33 private synthetic transaction sync, the T34 monthly rewards screen, and the T35 public bonus adapter and informational leads. The coordinator registered the monthly feature in the production entry point and ran the release checks. See the respective task result files for code and fixture coverage.

The built application opens Monthly rewards from More, imports a synthetic shopper file offline and calculates the one-tap demo offline. Checkout detection and correction, quick-start card setup, offer snapshot refresh, backup and the service worker interrupted-update recovery passed local tests. No bank account, statement, Rakuten account or private profile was connected. The AwardClaw endpoint returned an empty public list and the local adapter produced a valid empty feed. Nonempty live coverage, product eligibility, scheduled notification delivery, the hosted release and physical iPhone behavior remain open.

Final combined verification passed 174 Node tests, 20 browser fixtures at 375 px and the 35-order plan check. The release candidate built with only the browser-safe transaction snapshot module. The private file store and Plaid Sandbox adapter are excluded from the static bundle. The monthly built-app check generated and imported a real synthetic CLI export while offline, then ran the one-tap demo. Reviewed the built 375 px monthly layout.
