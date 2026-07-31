import argparse
import json
import os
import re
import socket
import threading
import time
from datetime import datetime, timedelta, timezone

import feedparser
import requests
from dotenv import load_dotenv

load_dotenv()

NETWORK_CHECK_HOST = "tech.eu"
NETWORK_MAX_WAIT_SECONDS = 120
NETWORK_CHECK_INTERVAL_SECONDS = 10
NETWORK_SINGLE_CHECK_TIMEOUT_SECONDS = 5

FEEDS = [
    "https://tech.eu/feed/",
    "https://sifted.eu/feed",
    "https://www.eu-startups.com/feed/",
    "https://www.maddyness.com/feed/",
    "https://a16z.substack.com/feed",
    "https://medium.com/feed/kima-ventures",
    "https://scalingeurope.substack.com/feed",
]

SEEN_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seen_articles.json")
FEED_HEALTH_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "feed_health.json")

# A feed whose newest article is older than this is treated as dead or broken.
# Measured against the article's own publication date, not against whether our
# 24h window happened to catch anything - a quiet day is normal, a feed whose
# most recent post is from 2024 is not.
FEED_STALE_AFTER_DAYS = 30
LOOKBACK_HOURS = 24
PRUNE_AFTER_DAYS = 30
DEDUP_LOOKBACK_DAYS = 7

# The exact-URL duplicate check runs over every recent entry (it is free), but the
# LLM "is this the same story?" comparison only sees the most recent N. Sending the
# model a very long candidate list degrades its accuracy and costs more, and near
# all cross-outlet duplicates are reported within a day or two of each other.
DEDUP_MAX_LLM_CANDIDATES = 40

# Free pre-filter: an article whose title+summary contains none of these is very
# unlikely to be a funding story, so it is dropped before any paid API call.
# Deliberately GENEROUS - a false positive just costs one cheap Haiku call, while
# a false negative silently loses a real funding round. When in doubt, add a word.
FUNDING_KEYWORDS = (
    # English - raising
    "raise", "raises", "raised", "raising", "funding", "fund", "round", "seed",
    "series", "investment", "invests", "invested", "investor", "backing",
    "backed by", "led by", "venture", "capital", "secures", "secured", "closes",
    "closed", "bags", "lands", "nets", "oversubscribed", "valuation", "valued",
    "grant", "debt", "ipo", "stake", "financing",
    # Milestone / status wording that signals a round without naming one.
    # "Kraken Technology hits unicorn status" contains none of the words above.
    "unicorn", "licorne", "post-money", "pre-money", "term sheet", "war chest",
    "acquisition", "acquires", "acquired", "acquiert", "rachète", "rachete",
    "crowdfunding", "subvention", "bpifrance", "recapitalisation",
    # French
    "lève", "leve", "levée", "levee", "lèvent", "levent", "financement",
    "tour de table", "amorçage", "amorcage", "valorisation", "investissement",
    "investit", "investisseur", "boucle", "décroche", "decroche", "million",
    "milliard", "fonds", "rachat",
    # Magnitudes and currency symbols
    "billion", "€", "$", "£",
)

# Valid Notion select values. The model is told to use these exactly, but its
# output is still validated against these sets before sending - an unrecognised
# select value makes the Notion API reject the whole page with a 400.
VALID_DEVISES = {"EUR", "USD", "GBP", "Autre"}
VALID_ROUND_TYPES = {
    "Pre-seed", "Seed", "Series A", "Series B", "Series C", "Series D",
    "Series E", "Series F", "Series G", "Bridge", "Extension", "Debt",
    "Grant", "Secondary", "IPO",
}

ENTREPRISES_DATA_SOURCE_ID = "383b475f-11a2-8007-aea0-000b80d134ea"

ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY")
CLAUDE_MODEL = "claude-haiku-4-5-20251001"

NOTION_API_KEY = os.environ.get("NOTION_API_KEY")
NOTION_DATA_SOURCE_ID = os.environ.get("NOTION_DATA_SOURCE_ID")
NOTION_VERSION = "2025-09-03"

EXTRACTION_SYSTEM_PROMPT = """You are helping a VC analyst triage startup news articles.
Given an article's title and summary, decide whether it describes a specific startup \
or company raising capital (e.g. seed, Series A/B/C/D, growth equity, venture debt, PIPE).

Mark is_funding as false for anything that is NOT a startup/company raising capital, including:
- general market roundups or "weekly funding digest" articles covering many deals at once
- a VC firm raising or closing its own fund (LP capital), since that's not a startup being funded
- acquisitions / M&A (a company buying or being bought), since that's not a capital raise
- opinion pieces, layoffs, product launches, event announcements, or general commentary
- vague teaser posts from VC blogs that announce an investment but give no concrete details \
(no amount, no round, no clear description of what the company does)

CRITICAL - do not hallucinate. Use ONLY facts explicitly stated in the title and summary you \
are given. Never invent or guess a sector, funding amount, valuation, product, business model, \
industry, investor, round type, or founder that is not stated in the text. If a value is not \
stated, return an empty string (or null for the amount) for that field. An empty field is \
always correct when the source is silent; a guessed field is always wrong. Your one-line \
summary must not add any specifics (like what the company makes) that are not present in the \
source text.

Field rules:
- montant: the amount raised, as an ABSOLUTE number in the currency's base unit, digits only, \
no separators or symbols. "€411 million" -> 411000000. "$1.8bn" -> 1800000000. "£4.65M" -> \
4650000. Use null if no amount is stated. If the text gives a valuation but no amount raised, \
montant is null - they are different things.
- devise: the currency OF THE AMOUNT RAISED. Exactly one of: EUR, USD, GBP, Autre. Empty \
string if no amount/currency is stated.
- type_de_tour: exactly one of: Pre-seed, Seed, Series A, Series B, Series C, Series D, \
Series E, Series F, Series G, Bridge, Extension, Debt, Grant, Secondary, IPO. Use the exact \
spelling from that list. If the text does not clearly state the round type, use an empty \
string - do NOT infer a round type from the size of the amount. Do NOT map a round name that \
is not on the list onto the closest one that is: "pre-Series A", "Series A+" and "seed \
extension" are NOT "Pre-seed"/"Series A"/"Seed" - if the stated round is not exactly one of \
the listed options, return an empty string.
- valorisation_annoncee: the company valuation as written in the text, e.g. "$1.35B" or \
"€2.4 billion". Empty string if no valuation is stated. This is NOT the amount raised.
- investisseurs: the investors named in the text, comma-separated, e.g. \
"Lightspeed (lead), Accel". Empty string if no investor is named. Only names actually present \
in the text.

Respond with ONLY a single JSON object, no other text, no markdown fences, in this exact shape:
{"is_funding": true or false, "company": "company name or empty string", \
"sector": "short sector label or empty string", "summary": "one-line plain-English summary", \
"montant": number or null, "devise": "EUR|USD|GBP|Autre or empty string", \
"type_de_tour": "exact option or empty string", \
"valorisation_annoncee": "text or empty string", \
"investisseurs": "text or empty string"}"""


# Round names that are real but are NOT any of the VALID_ROUND_TYPES options.
# If the source says one of these, the round type must be left empty rather than
# snapped to the nearest listed option ("pre-Series A" is not "Pre-seed").
AMBIGUOUS_ROUND_PHRASES = ("pre-series", "pre series", "series a+", "series b+", "pre-ipo")


def sanitise_round_type(round_type, title, summary):
    """Drop a round type the source text does not actually support.

    Prompting alone did not stop the model mapping "pre-Series A funding" onto
    "Pre-seed", which is a different stage. Two code-level checks:
      1. the source must not use a round name that is absent from our option list
      2. the chosen option must literally appear in the source text
    Anything else is blanked - an empty field beats a confidently wrong one.
    """
    round_type = (round_type or "").strip()
    if round_type not in VALID_ROUND_TYPES:
        return ""

    haystack = f"{title} {summary}".lower()
    if any(phrase in haystack for phrase in AMBIGUOUS_ROUND_PHRASES):
        return ""
    if round_type.lower() not in haystack:
        return ""
    return round_type


def looks_like_funding_news(title, summary):
    """Cheap keyword gate so obviously non-funding articles never reach the API.

    Intentionally permissive: this only needs to exclude the clear negatives
    (opinion pieces, event write-ups, product launches). Anything that squeaks
    through is still judged properly by classify_article().
    """
    haystack = f"{title} {summary}".lower()
    return any(keyword in haystack for keyword in FUNDING_KEYWORDS)


def classify_article(title, summary):
    user_content = f"Title: {title}\n\nSummary: {summary}"

    response = requests.post(
        "https://api.anthropic.com/v1/messages",
        headers={
            "x-api-key": ANTHROPIC_API_KEY,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        json={
            "model": CLAUDE_MODEL,
            "max_tokens": 300,
            "system": EXTRACTION_SYSTEM_PROMPT,
            "messages": [{"role": "user", "content": user_content}],
        },
        timeout=30,
    )
    response.raise_for_status()
    text = response.json()["content"][0]["text"].strip()

    # In case the model wraps the JSON in ```json fences despite instructions.
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if not match:
        raise ValueError(f"No JSON object found in Claude's response: {text!r}")

    result = json.loads(match.group(0))

    # Sanitise here rather than at write time, so --dry-run shows exactly what
    # would actually be stored.
    result["type_de_tour"] = sanitise_round_type(
        result.get("type_de_tour"), title, summary
    )
    if (result.get("devise") or "").strip() not in VALID_DEVISES:
        result["devise"] = ""

    return result


def normalise_company_name(name):
    """Lowercase + collapse whitespace, so 'Helsing ' matches 'helsing'."""
    return " ".join((name or "").split()).lower()


def fetch_entreprises_index():
    """Build {normalised company name: page_id} for the Entreprises database.

    Used to populate the 'Entreprise existante' relation. Paginated, since
    Entreprises is already past 80 rows and Notion caps responses at 100.
    """
    index = {}
    payload = {"page_size": 100}

    while True:
        response = requests.post(
            f"https://api.notion.com/v1/data_sources/{ENTREPRISES_DATA_SOURCE_ID}/query",
            headers={
                "Authorization": f"Bearer {NOTION_API_KEY}",
                "Notion-Version": NOTION_VERSION,
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=30,
        )
        response.raise_for_status()
        data = response.json()

        for page in data["results"]:
            title_parts = page["properties"].get("Name", {}).get("title", [])
            name = normalise_company_name("".join(t["plain_text"] for t in title_parts))
            if name:
                index.setdefault(name, page["id"])

        if not data.get("has_more"):
            return index
        payload["start_cursor"] = data["next_cursor"]


def match_entreprise(company, entreprises_index):
    """Exact (normalised) name match only - deliberately no fuzzy matching.

    A near-match would silently link a funding round to the wrong company, which
    is worse than leaving the relation empty for you to set by hand.
    """
    return entreprises_index.get(normalise_company_name(company))


def create_notion_page(result, source_url, entreprise_page_id=None):
    title_text = result.get("company") or source_url
    today = datetime.now(timezone.utc).date().isoformat()

    properties = {
        "Nom": {"title": [{"text": {"content": title_text}}]},
        "Date détection": {"date": {"start": today}},
        "Résumé": {"rich_text": [{"text": {"content": result.get("summary", "")}}]},
        "Secteur détecté": {"rich_text": [{"text": {"content": result.get("sector", "")}}]},
        "Source": {"rich_text": [{"text": {"content": source_url}}]},
        "Statut": {"select": {"name": "À valider"}},
        "Valorisation annoncée": {
            "rich_text": [{"text": {"content": result.get("valorisation_annoncee", "") or ""}}]
        },
        "Investisseurs": {
            "rich_text": [{"text": {"content": result.get("investisseurs", "") or ""}}]
        },
    }

    # Only send optional fields when there is a real, valid value. Sending an
    # unknown select option makes Notion reject the entire page with a 400.
    montant = result.get("montant")
    if isinstance(montant, (int, float)) and not isinstance(montant, bool):
        properties["Montant"] = {"number": montant}

    devise = (result.get("devise") or "").strip()
    if devise in VALID_DEVISES:
        properties["Devise"] = {"select": {"name": devise}}

    round_type = (result.get("type_de_tour") or "").strip()
    if round_type in VALID_ROUND_TYPES:
        properties["Type de tour"] = {"select": {"name": round_type}}

    if entreprise_page_id:
        properties["Entreprise existante"] = {"relation": [{"id": entreprise_page_id}]}

    payload = {
        "parent": {"type": "data_source_id", "data_source_id": NOTION_DATA_SOURCE_ID},
        "properties": properties,
    }

    response = requests.post(
        "https://api.notion.com/v1/pages",
        headers={
            "Authorization": f"Bearer {NOTION_API_KEY}",
            "Notion-Version": NOTION_VERSION,
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=30,
    )
    response.raise_for_status()
    return response.json()


def fetch_recent_valider_entries():
    """Pull 'À valider' rows from the last DEDUP_LOOKBACK_DAYS, for duplicate checking.

    Notion returns at most 100 rows per request, so this pages through the whole
    result set (same start_cursor pattern as get_companies.fetch_all_pages).
    Without paging, anything past row 100 was invisible to the duplicate check
    and duplicates slipped through.

    Results come back newest-first so that callers which only look at the first
    N entries (see DEDUP_MAX_LLM_CANDIDATES) see the most recent ones.
    """
    cutoff = (datetime.now(timezone.utc) - timedelta(days=DEDUP_LOOKBACK_DAYS)).date().isoformat()

    payload = {
        "filter": {"property": "Date détection", "date": {"on_or_after": cutoff}},
        "sorts": [{"property": "Date détection", "direction": "descending"}],
        "page_size": 100,
    }

    entries = []
    while True:
        response = requests.post(
            f"https://api.notion.com/v1/data_sources/{NOTION_DATA_SOURCE_ID}/query",
            headers={
                "Authorization": f"Bearer {NOTION_API_KEY}",
                "Notion-Version": NOTION_VERSION,
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=30,
        )
        response.raise_for_status()
        data = response.json()

        for page in data["results"]:
            props = page["properties"]
            name = "".join(t["plain_text"] for t in props.get("Nom", {}).get("title", []))
            summary = "".join(t["plain_text"] for t in props.get("Résumé", {}).get("rich_text", []))
            source_text = "".join(t["plain_text"] for t in props.get("Source", {}).get("rich_text", []))
            entries.append({
                "page_id": page["id"],
                "name": name,
                "summary": summary,
                "source_text": source_text,
            })

        if not data.get("has_more"):
            return entries
        payload["start_cursor"] = data["next_cursor"]


def find_duplicate(title, summary, source_url, recent_entries):
    """Return the page_id of a matching 'À valider' entry, or None if this looks new."""
    if not recent_entries:
        return None

    # Cheap check: this exact URL is already listed as a source on some entry.
    for candidate in recent_entries:
        existing_urls = [line.strip() for line in candidate["source_text"].splitlines()]
        if source_url in existing_urls:
            return candidate["page_id"]

    # Ask Claude whether this is the same underlying story, just reported differently.
    # Only the most recent N go into the prompt - a long candidate list makes the
    # model less accurate. recent_entries is ordered newest-first.
    # NOTE: the number the model replies with indexes into llm_candidates, NOT into
    # recent_entries. Indexing into the wrong list would attach an article to the
    # wrong company, so both the prompt and the lookup below must use llm_candidates.
    llm_candidates = recent_entries[:DEDUP_MAX_LLM_CANDIDATES]

    candidates_text = "\n".join(
        f"{i + 1}. {candidate['name']}: {candidate['summary']}"
        for i, candidate in enumerate(llm_candidates)
    )

    prompt = f"""Here is a new article:
Title: {title}
Summary: {summary}

Here are existing entries from the last {DEDUP_LOOKBACK_DAYS} days:
{candidates_text}

Does the new article describe the SAME funding event or company news as any \
existing entry (even if worded differently, or reported by a different \
outlet)? Reply with ONLY the number of the matching entry (e.g. "3") or \
"NONE" if it's a distinct story. No other text."""

    response = requests.post(
        "https://api.anthropic.com/v1/messages",
        headers={
            "x-api-key": ANTHROPIC_API_KEY,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        json={
            "model": CLAUDE_MODEL,
            "max_tokens": 10,
            "messages": [{"role": "user", "content": prompt}],
        },
        timeout=30,
    )
    response.raise_for_status()
    answer = response.json()["content"][0]["text"].strip()

    if answer.isdigit():
        idx = int(answer) - 1
        if 0 <= idx < len(llm_candidates):
            return llm_candidates[idx]["page_id"]

    return None


def append_source_to_existing(page_id, existing_source_text, new_source_url):
    """Add a source URL to an existing entry's Source text instead of creating a duplicate row."""
    updated_text = existing_source_text.rstrip("\n")
    updated_text = f"{updated_text}\n{new_source_url}" if updated_text else new_source_url

    response = requests.patch(
        f"https://api.notion.com/v1/pages/{page_id}",
        headers={
            "Authorization": f"Bearer {NOTION_API_KEY}",
            "Notion-Version": NOTION_VERSION,
            "Content-Type": "application/json",
        },
        json={"properties": {"Source": {"rich_text": [{"text": {"content": updated_text}}]}}},
        timeout=30,
    )
    response.raise_for_status()
    return updated_text


def load_seen():
    if not os.path.exists(SEEN_FILE):
        return {}
    with open(SEEN_FILE, "r") as f:
        return json.load(f)


def save_seen(seen):
    with open(SEEN_FILE, "w") as f:
        json.dump(seen, f, indent=2)


def load_feed_health():
    if not os.path.exists(FEED_HEALTH_FILE):
        return {}
    try:
        with open(FEED_HEALTH_FILE, "r") as f:
            return json.load(f)
    except (ValueError, OSError):
        # A corrupt health file must never stop the run - it is diagnostics only.
        return {}


def save_feed_health(health):
    with open(FEED_HEALTH_FILE, "w") as f:
        json.dump(health, f, indent=2, sort_keys=True)


def update_feed_health(health, feed_stats):
    """Fold this run's stats into the persisted per-feed record."""
    now_iso = datetime.now(timezone.utc).isoformat()

    for feed_url, stats in feed_stats.items():
        record = health.get(feed_url, {})
        record["last_run_at"] = now_iso
        record["last_entry_count"] = stats["entry_count"]
        record["last_new_count"] = stats["new_count"]

        if stats["ok"]:
            record["last_fetch_ok_at"] = now_iso
            record["last_error"] = None
            # Keep the newest publication date ever observed. Feeds occasionally
            # drop older items or briefly serve a truncated list; taking the max
            # stops a blip from making a healthy feed look stale.
            previous = record.get("latest_article_at")
            current = stats["latest_article_at"]
            if current and (previous is None or current > previous):
                record["latest_article_at"] = current
        else:
            record["last_error"] = stats["error"]

        health[feed_url] = record

    # Drop feeds that are no longer in FEEDS, so the file mirrors the config.
    return {url: rec for url, rec in health.items() if url in set(FEEDS)}


def report_feed_health(health, feed_stats):
    """Print per-feed counts for this run, then loudly flag anything stale."""
    print("Feed health:")
    now = datetime.now(timezone.utc)
    problems = []

    for feed_url in FEEDS:
        stats = feed_stats.get(feed_url, {})
        record = health.get(feed_url, {})

        if not stats.get("ok", False):
            problems.append(f"{feed_url}\n      UNREACHABLE this run: {stats.get('error')}")
            print(f"  {feed_url}\n      FETCH FAILED")
            continue

        latest_iso = record.get("latest_article_at")
        age_note = "no dated articles"
        if latest_iso:
            try:
                age_days = (now - datetime.fromisoformat(latest_iso)).days
                age_note = f"newest article {age_days}d old"
                if age_days >= FEED_STALE_AFTER_DAYS:
                    problems.append(
                        f"{feed_url}\n      nothing published for {age_days} days "
                        f"(latest: {latest_iso[:10]})"
                    )
            except ValueError:
                age_note = "unparseable date"

        print(
            f"  {feed_url}\n"
            f"      {stats['entry_count']} in feed, {stats['new_count']} new this run, {age_note}"
        )

    if problems:
        print()
        print("!" * 72)
        print(f"!!  {len(problems)} FEED(S) NEED ATTENTION")
        print("!" * 72)
        for problem in problems:
            print(f"  - {problem}")
        print(
            "\n  A feed silent for 30+ days has usually moved, died, or gone behind\n"
            "  a paywall. Check the URL in a browser, then update FEEDS or remove it."
        )
        print("!" * 72)
    print()


def prune_seen(seen):
    cutoff = datetime.now(timezone.utc) - timedelta(days=PRUNE_AFTER_DAYS)
    kept = {}
    for link, processed_at in seen.items():
        try:
            if datetime.fromisoformat(processed_at) >= cutoff:
                kept[link] = processed_at
        except ValueError:
            kept[link] = processed_at
    return kept


def entry_published_at(entry):
    for field in ("published_parsed", "updated_parsed"):
        value = getattr(entry, field, None)
        if value:
            return datetime(*value[:6], tzinfo=timezone.utc)
    return None


def is_recent(entry, now):
    published_at = entry_published_at(entry)
    if published_at is None:
        # No timestamp available - treat as recent so we don't silently miss it.
        return True
    return now - published_at <= timedelta(hours=LOOKBACK_HOURS)


def find_new_articles(seen):
    """Collect new articles, and per-feed stats for health tracking.

    Returns (new_articles, scanned_count, feed_stats). feed_stats maps each feed
    URL to what happened this run, including the publication date of the newest
    article the feed is currently offering - that date, not our own hit count,
    is what tells us whether a publisher has gone quiet.
    """
    now = datetime.now(timezone.utc)
    new_articles = []
    scanned_count = 0
    feed_stats = {}

    for feed_url in FEEDS:
        try:
            parsed = feedparser.parse(feed_url)
            if parsed.bozo and not parsed.entries:
                raise parsed.bozo_exception
        except Exception as exc:
            print(f"WARNING: could not read feed {feed_url}: {exc}")
            feed_stats[feed_url] = {
                "ok": False,
                "error": str(exc),
                "entry_count": 0,
                "new_count": 0,
                "latest_article_at": None,
            }
            continue

        new_from_this_feed = 0
        latest_article_at = None

        scanned_count += len(parsed.entries)
        for entry in parsed.entries:
            published_at = entry_published_at(entry)
            if published_at and (latest_article_at is None or published_at > latest_article_at):
                latest_article_at = published_at

            link = getattr(entry, "link", None)
            if not link:
                continue
            if link in seen:
                continue
            if not is_recent(entry, now):
                continue
            new_articles.append(entry)
            new_from_this_feed += 1

        feed_stats[feed_url] = {
            "ok": True,
            "error": None,
            "entry_count": len(parsed.entries),
            "new_count": new_from_this_feed,
            "latest_article_at": latest_article_at.isoformat() if latest_article_at else None,
        }

    return new_articles, scanned_count, feed_stats


def _dns_resolves(host, timeout_seconds):
    """Try to resolve `host`, bounded to timeout_seconds no matter what.

    socket.gethostbyname() has no timeout of its own - on some networks (seen on
    this Mac after waking from sleep) the OS resolver call itself can hang
    indefinitely instead of failing fast, which would block forever no matter
    what timeout logic wraps around it. Running it in a daemon thread and only
    waiting up to timeout_seconds for that thread guarantees we always move on,
    even if the underlying call never returns.
    """
    result = {"ok": False}

    def _resolve():
        try:
            socket.gethostbyname(host)
            result["ok"] = True
        except OSError:
            pass

    thread = threading.Thread(target=_resolve, daemon=True)
    thread.start()
    thread.join(timeout=timeout_seconds)
    return result["ok"]


def wait_for_network():
    """Retry DNS resolution for a bit before giving up.

    When this runs right as the Mac wakes from sleep for the scheduled 8am job,
    Wi-Fi/DNS often isn't back online yet, which previously made the whole run
    fail instantly (every feed erroring at once). Give it a couple of minutes
    to reconnect first.
    """
    elapsed = 0
    while elapsed <= NETWORK_MAX_WAIT_SECONDS:
        if _dns_resolves(NETWORK_CHECK_HOST, NETWORK_SINGLE_CHECK_TIMEOUT_SECONDS):
            return True
        time.sleep(NETWORK_CHECK_INTERVAL_SECONDS)
        elapsed += NETWORK_CHECK_INTERVAL_SECONDS
    return False


def parse_args():
    parser = argparse.ArgumentParser(description="Watch RSS feeds for startup funding news.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview only: don't mark articles as seen (nothing is remembered between runs).",
    )
    parser.add_argument(
        "--lookback-hours",
        type=int,
        default=None,
        help=f"Override the lookback window in hours (default: {LOOKBACK_HOURS}).",
    )
    return parser.parse_args()


def main():
    global LOOKBACK_HOURS
    args = parse_args()
    if args.lookback_hours is not None:
        LOOKBACK_HOURS = args.lookback_hours

    if not wait_for_network():
        print(
            f"WARNING: no network connectivity after waiting "
            f"{NETWORK_MAX_WAIT_SECONDS}s - feeds will likely fail.\n"
        )

    seen = prune_seen(load_seen())
    new_articles, scanned_count, feed_stats = find_new_articles(seen)

    feed_health = update_feed_health(load_feed_health(), feed_stats)
    report_feed_health(feed_health, feed_stats)
    if not args.dry_run:
        save_feed_health(feed_health)

    written_count = 0
    duplicate_count = 0
    skipped_count = 0
    prefiltered_count = 0
    error_count = 0
    recent_entries = None  # lazily fetched on first funding article, and kept in sync as we go
    entreprises_index = None  # lazily fetched on first funding article

    print(f"Found {len(new_articles)} new article(s) in the last {LOOKBACK_HOURS}h:\n")
    for entry in new_articles:
        title = entry.title
        summary = getattr(entry, "summary", "")

        print(f"- {title}")
        print(f"  {entry.link}")

        # Free keyword gate - skip before spending anything on the API.
        if not looks_like_funding_news(title, summary):
            prefiltered_count += 1
            print("  -> skipped by keyword pre-filter (no API call made)\n")
            if not args.dry_run:
                seen[entry.link] = datetime.now(timezone.utc).isoformat()
            continue

        succeeded = False
        try:
            result = classify_article(title, summary)
            print(f"  -> {json.dumps(result, ensure_ascii=False)}")

            if result.get("is_funding"):
                if recent_entries is None:
                    recent_entries = fetch_recent_valider_entries()
                if entreprises_index is None:
                    entreprises_index = fetch_entreprises_index()

                entreprise_page_id = match_entreprise(result.get("company", ""), entreprises_index)
                if entreprise_page_id:
                    print(f"  -> matches existing Entreprises row: {result.get('company')}")

                dup_page_id = find_duplicate(title, result.get("summary", ""), entry.link, recent_entries)
                dup_entry = next((e for e in recent_entries if e["page_id"] == dup_page_id), None)

                if dup_entry:
                    if args.dry_run:
                        print(f"  -> (dry run) duplicate of '{dup_entry['name']}' - would append source\n")
                    else:
                        dup_entry["source_text"] = append_source_to_existing(
                            dup_entry["page_id"], dup_entry["source_text"], entry.link
                        )
                        print(f"  -> duplicate of '{dup_entry['name']}' - appended source\n")
                    duplicate_count += 1
                else:
                    if args.dry_run:
                        print("  -> (dry run) would create a new Notion page with:")
                        for label, value in (
                            ("Nom", result.get("company") or entry.link),
                            ("Montant", result.get("montant")),
                            ("Devise", result.get("devise")),
                            ("Type de tour", result.get("type_de_tour")),
                            ("Valorisation annoncée", result.get("valorisation_annoncee")),
                            ("Investisseurs", result.get("investisseurs")),
                            ("Secteur détecté", result.get("sector")),
                            ("Entreprise existante", result.get("company") if entreprise_page_id else None),
                        ):
                            shown = value if value not in (None, "") else "(empty)"
                            print(f"       {label}: {shown}")
                        print()
                        # Mirror the real path: register this story so a second
                        # outlet covering it later in the SAME run is reported as
                        # a duplicate. Without this the preview understates
                        # deduplication and looks like it creates two rows.
                        recent_entries.insert(0, {
                            "page_id": f"dry-run-{len(recent_entries)}",
                            "name": result.get("company", "") or entry.link,
                            "summary": result.get("summary", ""),
                            "source_text": entry.link,
                        })
                    else:
                        created = create_notion_page(
                            result,
                            source_url=entry.link,
                            entreprise_page_id=entreprise_page_id,
                        )
                        # Insert at the front, not the back: recent_entries is
                        # ordered newest-first and only the first
                        # DEDUP_MAX_LLM_CANDIDATES reach the model. A story just
                        # created in this same run is among the likeliest
                        # duplicates, so it must not fall outside that window.
                        recent_entries.insert(0, {
                            "page_id": created["id"],
                            "name": result.get("company", "") or entry.link,
                            "summary": result.get("summary", ""),
                            "source_text": entry.link,
                        })
                        print("  -> created Notion page\n")
                    written_count += 1
            else:
                skipped_count += 1
                print()
            succeeded = True
        except Exception as exc:
            error_count += 1
            print(f"  -> ERROR processing article: {exc}")
            print("  -> will retry this article on the next run\n")

        # Only mark as seen once fully processed, so a transient error (e.g. a
        # network hiccup) doesn't permanently skip the article - it gets retried
        # on the next run instead.
        if succeeded and not args.dry_run:
            seen[entry.link] = datetime.now(timezone.utc).isoformat()

    if args.dry_run:
        print("(dry run - seen_articles.json was not updated)")
    else:
        save_seen(seen)

    print(
        f"Summary: {scanned_count} articles scanned across {len(FEEDS)} feeds, "
        f"{len(new_articles)} new, {prefiltered_count} dropped by keyword pre-filter "
        f"(no API call), {written_count} written to Notion, "
        f"{duplicate_count} merged into existing entries as duplicates, "
        f"{skipped_count} skipped as non-funding by Claude, {error_count} errors."
    )


if __name__ == "__main__":
    main()
