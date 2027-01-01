# First store visit

## Run locally

The current release is built in `dist/`. From the project directory run `node tools/server.mjs dist`. To rebuild from source, run `npm ci`, then `npm run build`. The build prints its output directory. Pass that directory to `node tools/server.mjs <build-directory>` and open `/index.html` on the printed loopback origin. A loopback server on Firebat is reachable from Firebat only. The packaged demo still lives at `/src/checkout/preview.html` and uses synthetic cards and offers.

## Put it on iPhone

Serve the build directory over a trusted HTTPS origin that you control and can reach from the iPhone. Serve the directory's `index.html` as its default page and keep the files and their relative paths together. Use one shared origin for that installation. Any browser-origin change starts its own local data store. Personal records are written to browser storage after setup. Build files contain the app source and synthetic previews.

Open the page in Safari, tap Share and Add to Home Screen. If needed enable **Open as Web App**. Open the Home Screen app and perform its setup there, since storage can differ from the Safari tab. Set the shopper label, add only payment methods available to that shopper, and enter program point valuations. On checkout choose **Use my location** and allow location access. For unfamiliar stores, the app asks before sending rounded coordinates to OpenStreetMap's Overpass service. It can then suggest a nearby store automatically, or ask you to choose if several are close. Review the store and recommendation, and enter the eligible subtotal if known. You can change the online lookup setting under Local data or use manual search. Detection works while the app is open; automatic background detection is not supported by this web app. Test offline after one successful online load.

In Arrival alerts, export the file to Files and follow the [arrival setup recipe](../shortcuts/arrival/README.md). Verify the branch ID and review the private reminder option. Replace the file and confirm replacement in TapWise. Keep the previous file until the Shortcut can read the new one. The phone setup is separate from the static web deployment.

## Manual evidence needed

Use a physical iPhone. Record iOS version, timezone, launch path, whether the phone was locked and the elapsed time. Test first arrival, leaving and returning, updated file after changing a card, on-demand shortcut, private reminder and offline lookup using a local file. Test the expired offer and independently valid base case. Confirm device notification and location permissions. Avoid recording account identifiers or exact location in shared evidence.

## Reset

To start again with a separate profile, use **Add shopper**. To erase the installation, export any wanted local data first, then clear this app's website data in Safari settings and remove its Home Screen icon and the arrival JSON file. Remove the personal automation in Shortcuts if you no longer want the reminder. That device operation has not been run from Firebat.
