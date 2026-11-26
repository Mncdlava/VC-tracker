import argparse
import json
import os
import re
import socket
import sys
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
    "https://scalingeurope.substack.com/feed",
]

SEEN_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seen_articles.json")
FEED_HEALTH_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "feed_health.json")

# A feed whose newest article is older than this is treated as dead or broken.
# Measured against the article's own publication date, not against whether our
# 24h window happened to catch anything - a quiet day is normal, a feed whose
# most recent post is from 2024 is not.
FEED_STALE_AFTER_DAYS = 30
# 48h, not 24h: GitHub often starts the scheduled runs many hours late (seen:
# up to 18h), and an article older than the window is never looked at again.
# Articles already handled are skipped through seen_articles.json, so the
# longer window costs nothing.
LOOKBACK_HOURS = 48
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

# Valid values for currency and round type. The model is told to use these
# exactly, but its output is still validated against these sets before sending -
# the database refuses any other value and would reject the whole detection.
VALID_DEVISES = {"EUR", "USD", "GBP", "Autre"}
VALID_ROUND_TYPES = {
    "Pre-seed", "Seed", "Series A", "Series B", "Series C", "Series D",
    "Series E", "Series F", "Series G", "Bridge", "Extension", "Debt",
    "Grant", "Secondary", "IPO",
}

ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY")
CLAUDE_MODEL = "claude-haiku-4-5-20251001"

# Supabase - the database that replaced Notion. The secret key bypasses the
# database's access rules, so it only ever lives in GitHub Secrets or your
# local .env - never in the frontend.
# Tolerate the API address being pasted with its "/rest/v1" suffix: the
# requests below add it themselves, and doubling it gives a confusing 404.
SUPABASE_URL = re.sub(r"(/rest/v1)?/*$", "", (os.environ.get("SUPABASE_URL") or "").strip())
SUPABASE_SECRET_KEY = os.environ.get("SUPABASE_SECRET_KEY") or ""

# Readable outlet names for the articles shown in the dashboard.
OUTLETS = {
    "tech.eu": "Tech.eu", "sifted.eu": "Sifted", "eu-startups.com": "EU-Startups",
    "maddyness.com": "Maddyness", "a16z.substack.com": "a16z",
    "scalingeurope.substack.com": "Scaling Europe",
}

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
- valorisation_montant: the company valuation, as an ABSOLUTE number like montant: \
"$1.35B" -> 1350000000. Only when the text states ONE specific valuation: if it gives a \
range, an approximation ("around", "more than", "nearly") or no valuation at all, use null. \
This is NOT the amount raised.
- valorisation_devise: the currency OF THE VALUATION. Exactly one of: EUR, USD, GBP, Autre. \
Empty string if valorisation_montant is null.
- investisseurs: the investors named in the text, as a list of names only, without roles \
like "(lead)", e.g. ["Lightspeed", "Accel"]. Empty list if no investor is named. Only names \
actually present in the text.
- pays: the country the COMPANY is based in, in English, e.g. "France", "Germany", "United \
Kingdom", "United States". Only when the text states it ("Munich-based" -> "Germany", "Swedish \
startup" -> "Sweden", "London's Perry AI" -> "United Kingdom"). A country where it expands, \
sells or finds investors does not count. Empty string if the text does not say.

Respond with ONLY a single JSON object, no other text, no markdown fences, in this exact shape:
{"is_funding": true or false, "company": "company name or empty string", \
"sector": "short sector label or empty string", "summary": "one-line plain-English summary", \
"montant": number or null, "devise": "EUR|USD|GBP|Autre or empty string", \
"type_de_tour": "exact option or empty string", \
"valorisation_montant": number or null, \
"valorisation_devise": "EUR|USD|GBP|Autre or empty string", \
"investisseurs": ["name", ...], "pays": "country or empty string"}"""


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
    # Claude's answer exactly as received - stored with the detection as
    # evidence of what the AI said, before any correction below or by you.
    raw = dict(result)

    # Sanitise here rather than at write time, so --dry-run shows exactly what
    # would actually be stored.
    result["type_de_tour"] = sanitise_round_type(
        result.get("type_de_tour"), title, summary
    )
    if (result.get("devise") or "").strip() not in VALID_DEVISES:
        result["devise"] = ""
    if as_number(result.get("valorisation_montant")) is None:
        result["valorisation_montant"] = None
    if (result.get("valorisation_devise") or "").strip() not in VALID_DEVISES:
        result["valorisation_devise"] = ""
    result["investisseurs"] = clean_investors(result.get("investisseurs"))
    pays = result.get("pays")
    result["pays"] = pays.strip() if isinstance(pays, str) else ""

    return result, raw


def as_number(value):
    """The value if it is a real number (not text, not true/false), else None."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    return None


def clean_investors(value):
    """A tidy list of investor names, whatever shape Claude returned."""
    if isinstance(value, str):
        value = value.split(",")
    if not isinstance(value, list):
        return []
    names, seen = [], set()
    for name in value:
        name = " ".join(str(name).split())
        if name and normalise_company_name(name) not in seen:
            seen.add(normalise_company_name(name))
            names.append(name)
    return names


def normalise_company_name(name):
    """Lowercase + collapse whitespace, so 'Helsing ' matches 'helsing'."""
    return " ".join((name or "").split()).lower()


def compact_company_name(name):
    """Only the letters and digits, lowercase: 'Black Forest Labs',
    'BlackForestLabs' and 'black-forest labs' all become 'blackforestlabs'.
    Same rule as the database's compact_name() and the dashboard's compactName()."""
    return "".join(c for c in (name or "").lower() if c.isalnum())


def supabase_request(method, path, **kwargs):
    """One call to Supabase's database API. Raises with Supabase's own
    explanation in the message, so a failure is readable in the run log."""
    headers = {"apikey": SUPABASE_SECRET_KEY, "Content-Type": "application/json"}
    # Older "service_role" keys are JWTs (they start with "eyJ") and also go in
    # the Authorization header; newer "sb_secret_..." keys go only in apikey.
    if SUPABASE_SECRET_KEY.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {SUPABASE_SECRET_KEY}"
    headers.update(kwargs.pop("headers", {}))

    response = requests.request(method, f"{SUPABASE_URL}/rest/v1/{path}",
                                headers=headers, timeout=30, **kwargs)
    if response.status_code >= 400:
        raise RuntimeError(f"Supabase {method} {path.split('?')[0]} failed "
                           f"({response.status_code}): {response.text[:300]}")
    return response.json() if response.content else None


def supabase_select(path, page_size=1000):
    """Read every matching row. Supabase returns at most 1000 rows per call,
    so this pages through the whole result (same idea as the old Notion paging)."""
    rows, offset = [], 0
    joiner = "&" if "?" in path else "?"
    while True:
        page = supabase_request("GET", f"{path}{joiner}limit={page_size}&offset={offset}")
        rows.extend(page)
        if len(page) < page_size:
            return rows
        offset += page_size


def fetch_companies_index():
    """Two lookups from your curated companies to their ids: "exact"
    (normalised names) and "compact" (names without spaces or punctuation).

    Used to link a detection to a company you already follow. Each company's
    aliases count too - the other spellings you confirmed while approving
    ("Mistral" for "Mistral AI").
    """
    exact, compact = {}, {}
    for company in supabase_select("companies?select=id,name,aliases&order=created_at"):
        for name in [company["name"]] + (company.get("aliases") or []):
            key = normalise_company_name(name)
            if key:
                exact.setdefault(key, company["id"])
            key = compact_company_name(name)
            if key:
                compact.setdefault(key, set()).add(company["id"])
    return {"exact": exact, "compact": compact}


def match_company(company, companies_index):
    """The same name or alias, ignoring capitals, spaces and punctuation -
    deliberately no fuzzy matching beyond that.

    A near-match would silently link a funding round to the wrong company, which
    is worse than leaving the link empty for you to set from the dashboard. For
    the same reason, a compact name shared by several companies links to none.
    """
    exact = companies_index["exact"].get(normalise_company_name(company))
    if exact:
        return exact
    ids = companies_index["compact"].get(compact_company_name(company)) or set()
    return next(iter(ids)) if len(ids) == 1 else None


def outlet_of(url):
    host = re.sub(r"^https?://(www\.)?", "", url).split("/")[0]
    return OUTLETS.get(host, host)


def article_source(entry):
    """The article as stored in detection_sources: link, title, outlet, date."""
    published_at = entry_published_at(entry)
    return {
        "url": entry.link,
        "title": getattr(entry, "title", None),
        "outlet": outlet_of(entry.link),
        "published_at": published_at.isoformat() if published_at else None,
    }


def create_detection(result, raw, entry, company_id=None):
    """Save a new detection and its article in Supabase, in one all-or-nothing
    step (the record_detection action). It always lands in your review queue
    as "À valider" - the scraper cannot approve anything.

    Returns {"id": ..., "created": True/False}: created is False when the
    article was already in the database, in which case nothing was added."""
    published_at = entry_published_at(entry)
    detection = {
        "company_id": company_id,
        "company_name": result.get("company") or None,
        "round_type": result.get("type_de_tour") or None,
        "amount": as_number(result.get("montant")),
        "currency": result.get("devise") or None,
        "valuation_amount": result.get("valorisation_montant"),
        "valuation_currency": result.get("valorisation_devise") or None,
        "investors": result.get("investisseurs") or [],
        "sector_detected": result.get("sector") or None,
        "summary": result.get("summary") or None,
        # Ignored by the database until supabase/changes/002 has been run.
        "country_detected": result.get("pays") or None,
        "announced_on": (published_at or datetime.now(timezone.utc)).date().isoformat(),
        "ai_extraction": raw,
    }
    return supabase_request("POST", "rpc/record_detection",
                            json={"p_detection": detection, "p_source": article_source(entry)})


def fetch_recent_detections():
    """Detections from the last DEDUP_LOOKBACK_DAYS with their article links,
    for duplicate checking - pending, approved AND rejected: a story you
    rejected must not come back into your queue via a second outlet.

    Results come back newest-first so that callers which only look at the first
    N entries (see DEDUP_MAX_LLM_CANDIDATES) see the most recent ones.
    """
    cutoff = (datetime.now(timezone.utc) - timedelta(days=DEDUP_LOOKBACK_DAYS)).date().isoformat()
    rows = supabase_select(
        "funding_detections?select=id,company_name,summary,detection_sources(url)"
        f"&created_at=gte.{cutoff}&order=created_at.desc"
    )
    return [{
        "id": row["id"],
        "name": row.get("company_name") or "",
        "summary": row.get("summary") or "",
        "urls": [source["url"] for source in row.get("detection_sources") or []],
    } for row in rows]


def find_duplicate(title, summary, source_url, recent_entries):
    """Return the id of a matching recent detection, or None if this looks new."""
    if not recent_entries:
        return None

    # Cheap check: this exact URL is already attached to some detection.
    for candidate in recent_entries:
        if source_url in candidate["urls"]:
            return candidate["id"]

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
            return llm_candidates[idx]["id"]

    return None


def add_source_to_detection(detection_id, entry):
    """Attach another outlet's article to an existing detection instead of
    creating a duplicate. A link that is already stored is silently skipped."""
    supabase_request(
        "POST", "detection_sources?on_conflict=url",
        headers={"Prefer": "resolution=ignore-duplicates,return=minimal"},
        json={"detection_id": detection_id, **article_source(entry)},
    )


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


# Several news sites sit behind Cloudflare, which from late October 2026 began
# answering GitHub's servers with a "checking your browser" web page instead of
# the feed when the request announced itself as a script (feedparser's default
# identity). Asking like a normal feed reader, and checking that what comes back
# really is a feed, turns that silent loss into a clear error.
FEED_REQUEST_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"
    ),
    "Accept": "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
    "Accept-Language": "en-GB,en;q=0.9,fr;q=0.8",
}


def fetch_feed(feed_url):
    """The feed's raw content. Raises with the start of the answer when the
    site sent back something other than a feed (an error or a bot-check page)."""
    response = requests.get(feed_url, headers=FEED_REQUEST_HEADERS, timeout=30)
    head = response.content[:600].lstrip().lower()
    if response.status_code != 200 or not (head.startswith(b"<?xml") or head.startswith(b"<rss") or head.startswith(b"<feed")):
        preview = re.sub(r"\s+", " ", response.text[:300])
        raise RuntimeError(f"HTTP {response.status_code}, not a feed: {preview!r}")
    return response.content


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
            parsed = feedparser.parse(fetch_feed(feed_url))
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

    if not SUPABASE_URL or not SUPABASE_SECRET_KEY:
        raise SystemExit(
            "ERROR: SUPABASE_URL and SUPABASE_SECRET_KEY must be set (GitHub Secrets, "
            "or your local .env file - see .env.example)."
        )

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
    companies_index = None  # lazily fetched on first funding article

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
            result, raw = classify_article(title, summary)
            print(f"  -> {json.dumps(result, ensure_ascii=False)}")

            if result.get("is_funding"):
                if recent_entries is None:
                    recent_entries = fetch_recent_detections()
                if companies_index is None:
                    companies_index = fetch_companies_index()

                company_id = match_company(result.get("company", ""), companies_index)
                if company_id:
                    print(f"  -> matches a company in your database: {result.get('company')}")

                dup_id = find_duplicate(title, result.get("summary", ""), entry.link, recent_entries)
                dup_entry = next((e for e in recent_entries if e["id"] == dup_id), None)

                if dup_entry:
                    if args.dry_run:
                        print(f"  -> (dry run) duplicate of '{dup_entry['name']}' - would add this article to it\n")
                    else:
                        add_source_to_detection(dup_entry["id"], entry)
                        dup_entry["urls"].append(entry.link)
                        print(f"  -> duplicate of '{dup_entry['name']}' - article added to it\n")
                    duplicate_count += 1
                else:
                    if args.dry_run:
                        print("  -> (dry run) would add to the review queue:")
                        investors = ", ".join(result.get("investisseurs") or [])
                        for label, value in (
                            ("Company", result.get("company")),
                            ("Amount", result.get("montant")),
                            ("Currency", result.get("devise")),
                            ("Round type", result.get("type_de_tour")),
                            ("Valuation", result.get("valorisation_montant")),
                            ("Valuation currency", result.get("valorisation_devise")),
                            ("Investors", investors),
                            ("Sector", result.get("sector")),
                            ("Country", result.get("pays")),
                            ("Summary", result.get("summary")),
                            ("Linked company", result.get("company") if company_id else None),
                        ):
                            shown = value if value not in (None, "") else "(empty)"
                            print(f"       {label}: {shown}")
                        print()
                        # Mirror the real path: register this story so a second
                        # outlet covering it later in the SAME run is reported as
                        # a duplicate. Without this the preview understates
                        # deduplication and looks like it creates two rows.
                        recent_entries.insert(0, {
                            "id": f"dry-run-{len(recent_entries)}",
                            "name": result.get("company", "") or entry.link,
                            "summary": result.get("summary", ""),
                            "urls": [entry.link],
                        })
                    else:
                        saved = create_detection(result, raw, entry, company_id=company_id)
                        # Insert at the front, not the back: recent_entries is
                        # ordered newest-first and only the first
                        # DEDUP_MAX_LLM_CANDIDATES reach the model. A story just
                        # created in this same run is among the likeliest
                        # duplicates, so it must not fall outside that window.
                        if saved["created"]:
                            recent_entries.insert(0, {
                                "id": saved["id"],
                                "name": result.get("company", "") or entry.link,
                                "summary": result.get("summary", ""),
                                "urls": [entry.link],
                            })
                            print("  -> added to the review queue in Supabase\n")
                            written_count += 1
                        else:
                            print("  -> article already in the database - nothing added\n")
                            duplicate_count += 1
                    if args.dry_run:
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

    unreadable = [url for url, stats in feed_stats.items() if not stats["ok"]]

    if args.dry_run:
        print("(dry run - seen_articles.json was not updated)")
    else:
        save_seen(seen)

    print(
        f"Summary: {scanned_count} articles scanned across {len(FEEDS)} feeds, "
        f"{len(new_articles)} new, {prefiltered_count} dropped by keyword pre-filter "
        f"(no API call), {written_count} added to the review queue, "
        f"{duplicate_count} merged into existing entries as duplicates, "
        f"{skipped_count} skipped as non-funding by Claude, {error_count} errors."
    )

    # A feed that could not be read makes the run fail (red on GitHub, with an
    # email), after everything readable has been processed. Before this, a
    # blocked feed only printed a warning and runs stayed green for weeks.
    if unreadable:
        print(f"\nFAILED: {len(unreadable)} feed(s) could not be read: {', '.join(unreadable)}")
        sys.exit(1)


if __name__ == "__main__":
    main()
