# T25 release checkpoint

- Verified all project modules in the Node suite and all local UI fixtures in Chromium. See the work order RESULT files for acceptance evidence and model routing.
- Verified a real static build at a subpath: setup, checkout, arrival export, offline reload, failed asset update retaining the old cache, successful retry, large-text width checks and keyboard focus. The rendered screenshot is in `artifacts/installed-checkout-preview.png`.
- Verified local backup preview without a write, restored the shopper backup, and erased the synthetic data. The private arrival payload omitted addresses, coordinates, shopper and card identities, and trip data.
- Verified the T17 offer redemption and reversal integration, and T24 resort/bonus integration with a separate funding account. Transfer recommendations require verified current terms and inventory, and public bonuses remain hypothetical.
- The physical device checks for T12, optional Wallet triggers for T16, and background alerts for T22/T24 are not available on Firebat. No authorized reachable bonus endpoint was found, so no scheduler or live feed was installed. No paid infrastructure was provisioned.
- Reviewer disposition: browser implementation and personal deployment instructions verified. Release remains pending the physical iPhone and configured-source checks.
