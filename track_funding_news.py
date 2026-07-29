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
LOOKBACK_HOURS = 24
PRUNE_AFTER_DAYS = 30
DEDUP_LOOKBACK_DAYS = 7

# The exact-URL duplicate check runs over every recent entry (it is free), but the
# LLM "is this the same story?" comparison only sees the most recent N. Sending the
# model a very long candidate list degrades its accuracy and costs more, and near
# all cross-outlet duplicates are reported within a day or two of each other.
DEDUP_MAX_LLM_CANDIDATES = 40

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
industry, or founder that is not stated in the text. If the sector is not stated, return an \
empty string for it. Your one-line summary must not add any specifics (like what the company \
makes) that are not present in the source text.

Respond with ONLY a single JSON object, no other text, no markdown fences, in this exact shape:
{"is_funding": true or false, "company": "company name or empty string", \
"sector": "short sector label or empty string", "summary": "one-line plain-English summary"}"""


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

    return json.loads(match.group(0))


def create_notion_page(company, sector, summary, source_url):
    title_text = company or source_url
    today = datetime.now(timezone.utc).date().isoformat()

    payload = {
        "parent": {"type": "data_source_id", "data_source_id": NOTION_DATA_SOURCE_ID},
        "properties": {
            "Nom": {"title": [{"text": {"content": title_text}}]},
            "Date détection": {"date": {"start": today}},
            "Résumé": {"rich_text": [{"text": {"content": summary}}]},
            "Secteur détecté": {"rich_text": [{"text": {"content": sector}}]},
            "Source": {"rich_text": [{"text": {"content": source_url}}]},
            "Statut": {"select": {"name": "À valider"}},
        },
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
    now = datetime.now(timezone.utc)
    new_articles = []
    scanned_count = 0

    for feed_url in FEEDS:
        try:
            parsed = feedparser.parse(feed_url)
            if parsed.bozo and not parsed.entries:
                raise parsed.bozo_exception
        except Exception as exc:
            print(f"WARNING: could not read feed {feed_url}: {exc}")
            continue

        scanned_count += len(parsed.entries)
        for entry in parsed.entries:
            link = getattr(entry, "link", None)
            if not link:
                continue
            if link in seen:
                continue
            if not is_recent(entry, now):
                continue
            new_articles.append(entry)

    return new_articles, scanned_count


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
    new_articles, scanned_count = find_new_articles(seen)

    written_count = 0
    duplicate_count = 0
    skipped_count = 0
    error_count = 0
    recent_entries = None  # lazily fetched on first funding article, and kept in sync as we go

    print(f"Found {len(new_articles)} new article(s) in the last {LOOKBACK_HOURS}h:\n")
    for entry in new_articles:
        title = entry.title
        summary = getattr(entry, "summary", "")

        print(f"- {title}")
        print(f"  {entry.link}")
        succeeded = False
        try:
            result = classify_article(title, summary)
            print(f"  -> {json.dumps(result, ensure_ascii=False)}")

            if result.get("is_funding"):
                if recent_entries is None:
                    recent_entries = fetch_recent_valider_entries()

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
                        print("  -> (dry run) would create a new Notion page for this\n")
                    else:
                        created = create_notion_page(
                            company=result.get("company", ""),
                            sector=result.get("sector", ""),
                            summary=result.get("summary", ""),
                            source_url=entry.link,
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
        f"{len(new_articles)} new, {written_count} written to Notion, "
        f"{duplicate_count} merged into existing entries as duplicates, "
        f"{skipped_count} skipped as non-funding, {error_count} errors."
    )


if __name__ == "__main__":
    main()
