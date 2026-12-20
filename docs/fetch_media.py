#!/usr/bin/env python3
"""Mirror every image the catalogue points at, sorted by brand and model.

Reads Research/microphones.json — the master dataset, not the generated
docs/data/ files — and writes:

    Media/<Brand>/<Model>/thumb.jpg          the list thumbnail
    Media/<Brand>/<Model>/full.jpg           the full-size photo
    Media/<Brand>/<Model>/graph-*.png        frequency-response charts
    Media/<Brand>/<Model>/image-*.jpg        the page's other photos
    Media/<Brand>/<Model>/inline-*.jpg       images embedded in the description
    Media/<Brand>/<Model>/manifest.json      what each file is and where it came from
    Media/_failures.tsv                      anything that could not be fetched

Media/ is gitignored: it is roughly 7,000 files of someone else's photography.
The dataset is derived from recordinghacks.com and used for research under the
terms in README.md — so is this mirror. The defaults here are deliberately
polite (four workers, a pause between requests, robots.txt honoured); raise
them only if you know you are entitled to.

Runs are resumable: a file already on disk is never fetched again, so an
interrupted run can simply be repeated. Partial writes land on a .part file
and are renamed only once complete, so a killed download cannot masquerade as
a finished one.

Run:  python3 docs/fetch_media.py                     # everything
      python3 docs/fetch_media.py --brand Shure       # one brand
      python3 docs/fetch_media.py --limit 5 --dry-run # see the plan first
"""

import argparse
import json
import os
import re
import shutil
import sys
import threading
import time
import urllib.robotparser as robotparser
from collections import namedtuple
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SOURCE = os.path.join(ROOT, "Research", "microphones.json")
OUT = os.path.join(ROOT, "Media")

USER_AGENT = ("MicrophonesLikeAudio-media/1.0 (research mirror; "
      "https://github.com/LikeDotAudio/Microphones.Like.audio)")

# One image tag's `src` attribute, however the scraped markup quoted it.
IMAGE_SOURCE = re.compile(r"<img[^>]+src=[\"']([^\"']+)[\"']", re.I)

KNOWN_EXTENSIONS = {"jpg", "jpeg", "png", "gif", "webp", "bmp", "tif", "tiff", "svg"}
CONTENT_TYPE_EXTENSIONS = {
    "image/jpeg": "jpg", "image/pjpeg": "jpg", "image/png": "png",
    "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp",
    "image/tiff": "tif", "image/svg+xml": "svg",
}

Job = namedtuple("Job", "kind url name alternative_text")


# ------------------------------------------------------------------ naming

def safe_slug(value):
    """Filesystem-safe path segment. Same rule build_data.py uses for files."""
    return re.sub(r"[^A-Za-z0-9._-]", "_", value or "").strip("_") or "unknown"


def short_slug(value, limit=40):
    """A readable, lowercase fragment for inside a filename."""
    fragment = re.sub(r"[^a-z0-9]+", "-", (value or "").lower()).strip("-")
    return fragment[:limit].strip("-")


def extension_of(url, content_type=None):
    """Extension for a saved file: the URL (Uniform Resource Locator) path's if it looks like one, else the
    server's content type. Some graph URLs carry no suffix at all."""
    tail = urlparse(url).path.rsplit("/", 1)[-1]
    if "." in tail:
        extension = tail.rsplit(".", 1)[-1].lower()
        if extension in KNOWN_EXTENSIONS:
            return "jpg" if extension == "jpeg" else extension
    return CONTENT_TYPE_EXTENSIONS.get(content_type or "", "bin")


# ------------------------------------------------------------------- plan

def jobs_for(microphone, options):
    """Every image one microphone record points at, named and de-duplicated.

    The same URL turns up more than once — a frequency graph is both a
    frequency_graphs entry and an `<img>` in the description — so the first
    claim on a URL wins and the rest are dropped. Ordering therefore matters:
    the named, meaningful slots come first.
    """
    media = microphone.get("media") or {}
    base = (microphone.get("source") or {}).get("url") or ""
    jobs, seen = [], set()

    def add(kind, url, name, alternative_text=None):
        if not url:
            return
        url = urljoin(base, url.strip())
        if not urlparse(url).scheme.startswith("http") or url in seen:
            return
        seen.add(url)
        jobs.append(Job(kind, url, name, alternative_text))

    photo = media.get("primary_photo") or {}
    add("primary-thumb", photo.get("thumb_url"), "thumb", photo.get("alt"))
    add("primary-full", photo.get("full_url"), "full", photo.get("alt"))

    for graph_number, graph in enumerate(microphone.get("frequency_graphs") or [], 1):
        tag = short_slug(graph.get("pattern")) or "response"
        graph_identifier = safe_slug(graph.get("graph_id") or str(graph_number))
        add("graph", graph.get("image_url"), "graph-%s-%s" % (tag, graph_identifier), graph.get("alt"))

    for image_number, image in enumerate(media.get("images") or [], 1):
        # The pattern icons are site furniture — the same 27px glyph on every
        # page that offers that pattern — and the app draws its own.
        thumb = image.get("thumb_url") or ""
        if not options.icons and "/icons/" in thumb:
            continue
        stem = short_slug(image.get("alt")) or short_slug(
            urlparse(thumb).path.rsplit("/", 1)[-1].rsplit(".", 1)[0])
        label = "image-%02d%s" % (image_number, "-" + stem if stem else "")
        add("image", thumb, label, image.get("alt"))
        add("image-full", image.get("full_url"), label + "-full", image.get("alt"))

    if options.inline:
        html = (microphone.get("content") or {}).get("description_html") or ""
        for inline_number, source in enumerate(IMAGE_SOURCE.findall(html), 1):
            stem = short_slug(urlparse(source).path.rsplit("/", 1)[-1].rsplit(".", 1)[0])
            add("inline", source, "inline-%02d%s" % (inline_number, "-" + stem if stem else ""))

    return jobs


def wanted(microphone, options):
    """Does this record pass the --brand / --model filters?"""
    source, identity = microphone.get("source") or {}, microphone.get("identity") or {}
    brand = (source.get("brand_slug") or identity.get("manufacturer") or "").lower()
    model = (source.get("model_slug") or identity.get("model") or "").lower()
    if options.brand and not any(brand_filter.lower() in brand for brand_filter in options.brand):
        return False
    if options.model and not any(model_filter.lower() in model for model_filter in options.model):
        return False
    return True


# --------------------------------------------------------------- fetching

class Fetcher:
    """One shared HTTP (HyperText Transfer Protocol) client: robots rules per host, a URL→path cache so a
    shared image is pulled once, and a delay so we stay a polite guest."""

    def __init__(self, options):
        self.options = options
        self.robots = {}
        self.done = {}                    # url -> path already on disk
        self.lock = threading.Lock()
        self.next_at = 0.0                # earliest time the next request may go

    def allowed(self, url):
        if self.options.ignore_robots:
            return True
        host = urlparse(url).netloc
        with self.lock:
            robots_parser = self.robots.get(host)
        if robots_parser is None:
            robots_parser = robotparser.RobotFileParser()
            robots_parser.set_url("%s://%s/robots.txt" % (urlparse(url).scheme, host))
            try:
                robots_parser.read()
            except Exception:
                robots_parser.allow_all = True       # no robots.txt served: nothing to obey
            with self.lock:
                self.robots[host] = robots_parser
        return robots_parser.can_fetch(USER_AGENT, url)

    def _pace(self):
        """Serialise the *start* of requests, so --delay is a site-wide rate
        rather than a per-worker one."""
        with self.lock:
            wait = self.next_at - time.monotonic()
            self.next_at = max(self.next_at, time.monotonic()) + self.options.delay
        if wait > 0:
            time.sleep(wait)

    def read(self, url):
        """Bytes for one URL, or an exception describing why not."""
        last = None
        for attempt in range(self.options.retries):
            self._pace()
            try:
                request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "image/*,*/*"})
                with urlopen(request, timeout=self.options.timeout) as response:
                    data, content_type = response.read(), response.headers.get_content_type()
                if not data:
                    raise ValueError("empty response")
                if content_type.startswith("text/"):
                    # An error page dressed as a 200 — saving it would poison
                    # the mirror with HTML (HyperText Markup Language) named .jpg.
                    raise ValueError("served %s, not an image" % content_type)
                return data, content_type
            except HTTPError as fetch_error:
                if fetch_error.code in (401, 403, 404, 410):
                    raise                 # a retry cannot change any of these
                last = fetch_error
            except (URLError, ValueError, OSError) as fetch_error:
                last = fetch_error
            time.sleep(0.6 * (2 ** attempt))
        raise last

    def save(self, url, folder, stem):
        """Fetch one URL into folder/<stem>.<ext>. Returns (path, bytes, note)."""
        with self.lock:
            cached = self.done.get(url)
        if cached and os.path.exists(cached):
            path = os.path.join(folder, stem + "." + cached.rsplit(".", 1)[-1])
            if not os.path.exists(path):
                shutil.copyfile(cached, path)   # shared image, already paid for
            return path, os.path.getsize(path), "copied"

        # Resume: any extension of this stem already on disk counts as done.
        if not self.options.overwrite:
            for extension in sorted(KNOWN_EXTENSIONS) + ["bin"]:
                path = os.path.join(folder, stem + "." + extension)
                if os.path.exists(path) and os.path.getsize(path):
                    with self.lock:
                        self.done.setdefault(url, path)
                    return path, os.path.getsize(path), "kept"

        if not self.allowed(url):
            raise PermissionError("robots.txt disallows " + url)

        data, content_type = self.read(url)
        path = os.path.join(folder, stem + "." + extension_of(url, content_type))
        part = path + ".part"
        with open(part, "wb") as file_handle:
            file_handle.write(data)
        os.replace(part, path)              # only a whole file gets the real name
        with self.lock:
            self.done[url] = path
        return path, len(data), "fetched"


# ------------------------------------------------------------------- work

class Tally:
    def __init__(self):
        self.lock = threading.Lock()
        self.models = self.fetched = self.kept = self.copied = self.failed = 0
        self.bytes = 0
        self.failures = []

    def add(self, note, size=0):
        with self.lock:
            setattr(self, note, getattr(self, note) + 1)
            self.bytes += size

    def fail(self, brand, model, job, error):
        with self.lock:
            self.failed += 1
            self.failures.append((brand, model, job.kind, job.url, str(error)))


def do_model(microphone, options, fetcher, tally, say):
    source, identity = microphone.get("source") or {}, microphone.get("identity") or {}
    brand = safe_slug(source.get("brand_slug") or identity.get("manufacturer"))
    model = safe_slug(source.get("model_slug") or identity.get("model"))
    jobs = jobs_for(microphone, options)
    if not jobs:
        return

    folder = os.path.join(options.out, brand, model)
    if options.dry_run:
        say("%s/%s  %d file%s" % (brand, model, len(jobs), "" if len(jobs) == 1 else "s"))
        for job in jobs:
            say("    %-13s %s" % (job.kind, job.url))
        tally.add("models")
        return

    os.makedirs(folder, exist_ok=True)
    files, missing = [], []
    for job in jobs:
        try:
            path, size, note = fetcher.save(job.url, folder, job.name)
        except Exception as error:                      # noqa: BLE001 — logged, not raised
            tally.fail(brand, model, job, error)
            missing.append({"kind": job.kind, "url": job.url, "error": str(error)})
            continue
        tally.add(note, size if note == "fetched" else 0)
        files.append({
            "file": os.path.basename(path), "kind": job.kind,
            "url": job.url, "alt": job.alternative_text, "bytes": size,
        })

    manifest = {
        "brand": identity.get("manufacturer") or brand,
        "model": identity.get("model") or model,
        "full_name": identity.get("full_name"),
        "mic_id": source.get("mic_id"),
        "source": source.get("url"),
        "files": files,
        "missing": missing,
    }
    with open(os.path.join(folder, "manifest.json"), "w") as file_handle:
        json.dump(manifest, file_handle, indent=1)
        file_handle.write("\n")

    tally.add("models")
    say("%-28s %-24s %2d file%s%s" % (
        brand, model, len(files), " " if len(files) == 1 else "s",
        "  (%d missing)" % len(missing) if missing else ""))


def main(arguments=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--out", default=OUT, help="destination folder (default: Media/)")
    parser.add_argument("--brand", action="append", help="only brands matching this (repeatable)")
    parser.add_argument("--model", action="append", help="only models matching this (repeatable)")
    parser.add_argument("--limit", type=int, help="stop after this many microphones")
    parser.add_argument("--workers", type=int, default=4, help="parallel microphones (default: 4)")
    parser.add_argument("--delay", type=float, default=0.25,
                    help="seconds between requests, site-wide (default: 0.25)")
    parser.add_argument("--timeout", type=float, default=30.0, help="per-request timeout")
    parser.add_argument("--retries", type=int, default=3, help="attempts per URL (default: 3)")
    parser.add_argument("--overwrite", action="store_true", help="re-fetch files already on disk")
    parser.add_argument("--no-inline", dest="inline", action="store_false",
                    help="skip images embedded in the description text")
    parser.add_argument("--icons", action="store_true",
                    help="also save the shared polar-pattern icons")
    parser.add_argument("--ignore-robots", action="store_true", help="do not read robots.txt")
    parser.add_argument("--dry-run", action="store_true", help="list what would be fetched")
    parser.add_argument("--quiet", action="store_true", help="only print the summary")
    options = parser.parse_args(arguments)

    if not os.path.exists(SOURCE):
        sys.exit("Not found: %s" % SOURCE)
    with open(SOURCE) as file_handle:
        microphones = json.load(file_handle)

    picked = [microphone for microphone in microphones if wanted(microphone, options)]
    if options.limit:
        picked = picked[:options.limit]
    if not picked:
        sys.exit("No microphones matched those filters.")

    print("%d microphone%s → %s%s" % (
        len(picked), "" if len(picked) == 1 else "s", options.out,
        "   (dry run)" if options.dry_run else ""))

    print_lock = threading.Lock()

    def say(line):
        if options.quiet:
            return
        with print_lock:
            print(line, flush=True)

    fetcher, tally = Fetcher(options), Tally()
    started = time.monotonic()
    try:
        with ThreadPoolExecutor(max_workers=max(1, options.workers)) as pool:
            list(pool.map(lambda microphone: do_model(microphone, options, fetcher, tally, say), picked))
    except KeyboardInterrupt:
        print("\nStopped. Re-run the same command to pick up where this left off.")

    if tally.failures and not options.dry_run:
        os.makedirs(options.out, exist_ok=True)
        report = os.path.join(options.out, "_failures.tsv")
        with open(report, "w") as file_handle:
            file_handle.write("brand\tmodel\tkind\turl\terror\n")
            for row in sorted(tally.failures):
                file_handle.write("\t".join(row) + "\n")
        print("%d could not be fetched — see %s" % (len(tally.failures), report))

    print("%d microphones · %d fetched · %d already there · %d shared · %d missing · %.1f MB · %.0fs"
          % (tally.models, tally.fetched, tally.kept, tally.copied, tally.failed,
             tally.bytes / 1e6, time.monotonic() - started))
    return 0


if __name__ == "__main__":
    sys.exit(main())
