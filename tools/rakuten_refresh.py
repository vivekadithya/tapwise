"""Offer snapshots for checkout.

Three commands share one schema, `version: 1`, `coverage`, UTC `checkedAt` and an `offers` list of
merchant names and advertised rates. Nothing else may appear in a snapshot.

  rakuten_refresh.py OUTPUT            Read Rakuten's public directory once per UTC day (the local experiment).
  rakuten_refresh.py OUTPUT --html-file PAGE
                                       Parse saved public HTML. No network request.
  rakuten_refresh.py OUTPUT --synthetic
                                       Write the demo snapshot that the public build is allowed to serve.
  rakuten_refresh.py --verify-static DIRECTORY
                                       Fail if a static build holds live offer data, a precached snapshot
                                       or private files. Used by the Pages workflow before publishing.
"""

import argparse
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

RATE = re.compile(r"(\d{1,3}(?:\.\d{1,2})?%|\$\d{1,4}(?:\.\d{2})?)\s*In-Store", re.I)
SNAPSHOT_KEYS = {"version", "coverage", "checkedAt", "offers"}
FEED = "rakuten-offers.json"
# The only offers a public build may carry. They name no real merchant.
DEMO_OFFERS = [{"merchant": "Demo Market", "rate": "3%"}, {"merchant": "Demo Bistro", "rate": "5%"}]
PRIVATE_FILE = re.compile(r"(^|/)(\.env(\..*)?|test-results|node_modules|\.git|\.claude)(/|$)|\.(pem|key|p12|pfx)$", re.I)


def instant(now):
    return now.strftime("%Y-%m-%dT%H:%M:%SZ")


class OfferTiles(HTMLParser):
    """Available offer tiles. The first two text spans hold the merchant and the advertised rate."""

    def __init__(self):
        super().__init__()
        self.depth = 0
        self.span = None
        self.fields = []
        self.offers = []

    def handle_starttag(self, tag, attrs):
        if tag == "div":
            attributes = dict(attrs)
            if self.depth:
                self.depth += 1
            elif (attributes.get("data-testid") == "offer_tile"
                  and attributes.get("offerstatus") == "available"):
                self.depth = 1
                self.fields = []
        elif self.depth and tag == "span" and self.span is None:
            self.span = []

    def handle_data(self, data):
        if self.span is not None:
            self.span.append(data)

    def handle_endtag(self, tag):
        if tag == "span" and self.span is not None:
            self.fields.append("".join(self.span).strip())
            self.span = None
        elif tag == "div" and self.depth:
            self.depth -= 1
            if not self.depth and len(self.fields) >= 2:
                merchant, rate = self.fields[:2]
                match = RATE.fullmatch(rate)
                if 0 < len(merchant) <= 120 and match:
                    self.offers.append({"merchant": merchant, "rate": match[1]})


def parse_html(html):
    """Offers from public directory HTML, with repeated tiles removed and order kept."""
    tiles = OfferTiles()
    tiles.feed(html)
    unique = list(dict.fromkeys((offer["merchant"], offer["rate"]) for offer in tiles.offers))
    return [{"merchant": merchant, "rate": rate} for merchant, rate in unique]


def write_atomic(output, snapshot):
    output.parent.mkdir(parents=True, exist_ok=True)
    temp = output.with_name(output.name + ".tmp")
    temp.write_text(json.dumps(snapshot, ensure_ascii=False) + "\n", encoding="utf-8")
    temp.replace(output)


def distinct_merchants(offers):
    rates = {}
    for offer in offers:
        rates.setdefault(offer["merchant"], set()).add(offer["rate"])
    return rates


def refresh(output, html_file=None):
    now = datetime.now(timezone.utc)
    if html_file:
        html = html_file.read_text(encoding="utf-8")
        now = datetime.fromtimestamp(html_file.stat().st_mtime, timezone.utc)
    else:
        # The folder may be missing on a first run or after a cleanup, so it is created before the stamp.
        output.parent.mkdir(parents=True, exist_ok=True)
        # Exclusive creation limits the experiment to one request per UTC day, even after a failure.
        stamp = output.with_name("." + output.name + "." + now.date().isoformat())
        try:
            with stamp.open("x"):
                pass
        except FileExistsError:
            print("Public directory already requested today (UTC). Nothing to do.")
            return 0
        browser_script = Path(__file__).with_name("rakuten-page.mjs")
        try:
            html = subprocess.run(["node", str(browser_script)], check=True, timeout=240,
                                  stdout=subprocess.PIPE, text=True).stdout
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
            print(f"Directory could not be read ({type(error).__name__}). Kept the previous snapshot.", file=sys.stderr)
            return 1
    offers = parse_html(html)
    if not offers:
        # An empty or changed page must not replace a good snapshot with an empty one.
        print("No recognized offer tiles. Kept the previous snapshot.", file=sys.stderr)
        return 1
    rates = distinct_merchants(offers)
    ambiguous = sum(1 for values in rates.values() if len(values) > 1)
    write_atomic(output, {"version": 1, "coverage": "partial", "checkedAt": instant(now), "offers": offers})
    print(f"Indexed {len(offers)} public offers for {len(rates)} merchants, coverage partial. "
          f"{ambiguous} merchant(s) advertise more than one rate and will not be matched.")
    return 0


def synthetic(output):
    write_atomic(output, {"version": 1, "coverage": "synthetic",
                          "checkedAt": instant(datetime.now(timezone.utc)), "offers": [dict(o) for o in DEMO_OFFERS]})
    print(f"Synthetic snapshot with {len(DEMO_OFFERS)} demo offers written. It contains no live or personal data.")
    return 0


def verify_static(directory):
    """Problems that would publish live offer data, a stale-cached snapshot or private files."""
    root = Path(directory)
    problems = []
    if not root.is_dir():
        return [f"{directory} is not a directory"]
    files = sorted(path for path in root.rglob("*") if path.is_file())
    for path in files:
        relative = path.relative_to(root).as_posix()
        if PRIVATE_FILE.search(relative):
            problems.append(f"private or local file in the public build: {relative}")
        if path.name.startswith("rakuten-offers") and path.suffix == ".json" and relative != FEED:
            problems.append(f"unexpected offer file in the public build: {relative}")
    feed = root / FEED
    if feed.exists():
        try:
            data = json.loads(feed.read_text(encoding="utf-8"))
        except ValueError:
            data = None
            problems.append(f"{FEED} is not valid JSON")
        if data is not None:
            if not isinstance(data, dict) or set(data) != SNAPSHOT_KEYS:
                problems.append(f"{FEED} has fields outside the documented snapshot")
            else:
                if data.get("coverage") != "synthetic":
                    problems.append(f"{FEED} is not synthetic (coverage {data.get('coverage')!r}). "
                                    "Live offer data must not be published.")
                elif data.get("offers") != DEMO_OFFERS:
                    problems.append(f"{FEED} must contain only the demo offers")
    manifest = root / "asset-manifest.json"
    if manifest.exists():
        try:
            assets = json.loads(manifest.read_text(encoding="utf-8"))["assets"]
            if not isinstance(assets, list) or any(not isinstance(a, str) for a in assets):
                raise ValueError("bad manifest")
            if any(asset.startswith("rakuten-offers") for asset in assets):
                problems.append(f"{FEED} is listed as a build asset. The service worker must not precache it.")
        except (ValueError, KeyError, TypeError):
            problems.append("asset-manifest.json could not be checked")
    worker = root / "sw.js"
    if worker.exists() and FEED not in worker.read_text(encoding="utf-8"):
        problems.append("sw.js does not bypass the offer snapshot")
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("output", nargs="?", type=Path, help="snapshot file to write")
    parser.add_argument("--html-file", type=Path, help="Parse saved public HTML without a network request")
    parser.add_argument("--synthetic", action="store_true", help="Write the demo snapshot for a public build")
    parser.add_argument("--verify-static", type=Path, metavar="DIRECTORY", help="Check a static build before publishing")
    args = parser.parse_args()
    if args.verify_static:
        problems = verify_static(args.verify_static)
        for problem in problems:
            print(problem, file=sys.stderr)
        if problems:
            return 1
        print("Public build checked: no live offer data, no precached snapshot, no private files.")
        return 0
    if not args.output:
        parser.error("an output path is required")
    if args.synthetic:
        return synthetic(args.output)
    return refresh(args.output, args.html_file)


if __name__ == "__main__":
    sys.exit(main())
