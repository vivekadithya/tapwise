# First store visit

## Run locally

From the project directory, install dependencies with `npm ci` if needed and run `npm run build`. The build prints its output directory. Pass that directory to `node tools/server.mjs <build-directory>` and open `/index.html` on the printed loopback origin. A loopback server on Firebat is reachable from Firebat only. The packaged demo still lives at `/src/checkout/preview.html` and uses synthetic cards and offers.

## Put it on iPhone

Serve the build directory over a trusted HTTPS origin that you control and can reach from the iPhone. Serve the directory's `index.html` as its default page and keep the files and their relative paths together. Use one shared origin for that installation. Any browser-origin change starts its own local data store. Personal records are written to browser storage after setup. Build files contain the app source and synthetic previews.

Open the page in Safari, tap Share and Add to Home Screen. If needed enable **Open as Web App**. Open the Home Screen app and perform its setup there, since storage can differ from the Safari tab.

1. Choose **Apple Pay**, **Physical** or **Both** for the cards you’re adding. Tap each card you use and continue. You can adjust individual cards in **Cards → Card details & preferences**. The app does not read your bank account or Apple Wallet.
2. Tap **Use my location** and allow access. For unfamiliar stores, **Look up online** lets TapWise send rounded coordinates to OpenStreetMap’s Overpass service. You can change this under **More → Local data**.
3. Open **Checkout** while shopping. A clear location match shows a card and payment method. If several places match, tap the right one. Use **Not this store?** to correct it, or choose a category when location is unavailable.
4. **Why this card?** shows the comparison. **Enter purchase amount** is optional and can affect offers or capped rates. Recording payment is optional. No payment is initiated by TapWise.

The starting estimates are 1.5 cents per Membership Rewards or Ultimate Rewards point, 1 cent per Wells Fargo point and 0.7 cents per Bonvoy point. These are editable assumptions for comparing rewards. Change them under **Card details & preferences → Point values**. The app cannot see your spending limits. Capped rates need a confirmed remaining amount and an eligible subtotal.

Detection runs while the web app is open. Test offline after one successful online load.

In **More → Arrival alerts**, export the file to Files and follow the [arrival setup recipe](../shortcuts/arrival/README.md). Verify the branch ID and review the private reminder option. Replace the file and confirm replacement in TapWise. Keep the previous file until the Shortcut can read the new one. The phone setup is separate from the static web deployment.

## Manual evidence needed

Use a physical iPhone. Record iOS version, timezone, launch path, whether the phone was locked and the elapsed time. Test first arrival, leaving and returning, updated file after changing a card, on-demand shortcut, private reminder and offline lookup using a local file. Test the expired offer and independently valid base case. Confirm device notification and location permissions. Avoid recording account identifiers or exact location in shared evidence.

## Reset

To start again with a separate profile, use **More → Add shopper**. To erase the installation, export any wanted local data first, then clear this app's website data in Safari settings and remove its Home Screen icon and the arrival JSON file. Remove the personal automation in Shortcuts if you no longer want the reminder. That device operation has not been run from Firebat.
