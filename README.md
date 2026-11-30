# Startup & VC Tracker

This project collects news about the European startup ecosystem, uses an AI model to spot funding rounds in it, and records the companies and rounds in a database. A small website lets me review each detected round before it is accepted.

**Why I built it:** to follow the European startup and VC ecosystem in a structured way instead of scrolling through news sites.

## How it works

1. **Collect.** Twice a day, a script reads the news feeds of six outlets: Tech.eu, Sifted, EU-Startups, Maddyness, a16z and Scaling Europe.
2. **Filter.** A free keyword check drops articles that are clearly not about funding, so only likely candidates go to the AI.
3. **Classify.** Claude (Anthropic's AI model) reads each remaining article. It decides whether it announces a funding round and extracts the facts: company, amount, round type, investors, sector and country. It is told to leave a field empty rather than guess. It also checks whether the same round was already reported by another outlet, so a round is recorded once with several sources.
4. **Review.** Each round is saved as "to review" in a Supabase database. On the website I approve it (linking it to an existing company or creating a new one) or reject it.

![Companies page of the review website](docs/website-screenshot.png)

## Status

- **Works:** collecting, classifying and saving rounds to the database; the review website (public pages plus a private review area), run on my own computer.
- **Changed:** the project started on Notion. In October 2026 I moved it to a Supabase (Postgres) database, which made the review website possible.
- **Known issue:** since November 2026, four of the six outlets block requests coming from GitHub's servers, where the script runs on a schedule. Only Sifted and Maddyness are read there for now. I am deciding between running it from my own computer and finding other sources.
- **Not done yet:** the website is not online, and a page showing trends by sector and over time is planned.

## Built with Claude Code

Designed and developed the project using Claude Code, made the product decisions and tested each step.

---

## Technical details

### What is in this repository

| Path | Role |
|---|---|
| `track_funding_news.py` | The collector: reads the feeds, filters, calls Claude (Haiku 4.5), deduplicates and writes to Supabase. |
| `.github/workflows/track-funding-news.yml` | Runs the collector on GitHub Actions at 06:00 and 16:00 UTC. |
| `supabase/` | Database structure (`schema.sql`), later changes (`changes/`) and setup notes. |
| `dashboard/` | The review website: React, TypeScript and Vite, talking to Supabase directly. See `dashboard/README.md`. |
| `migration/convert_notion.py` | One-off script used to move the old Notion data into Supabase. |
| `get_companies.py` | Old script from the Notion period, no longer used. |

### Environment variables

Copy `.env.example` to `.env` at the root and fill in real values. `.env` is ignored by git and must never be committed.

| Variable | Used by | Where to find it |
|---|---|---|
| `ANTHROPIC_API_KEY` | collector | console.anthropic.com, API keys |
| `SUPABASE_URL` | collector | Supabase, Project Settings, API |
| `SUPABASE_SECRET_KEY` | collector | Supabase, Project Settings, API keys. Full database access: keep it in `.env` and GitHub Secrets only. |

The website uses two other values in `dashboard/.env` (template: `dashboard/.env.example`): the Supabase address and the publishable key, which is safe to expose in a browser.

On GitHub Actions, the three collector variables are stored as repository secrets.

### Setup and running

1. **Database:** create a Supabase project and follow `supabase/README.md` (run `schema.sql`, then make your account the admin).
2. **Collector** (Python 3.9 or newer):

   ```bash
   pip install -r requirements.txt
   cp .env.example .env   # then fill in the values
   python3 track_funding_news.py --dry-run   # preview: reads feeds and asks Claude, writes nothing
   python3 track_funding_news.py             # real run
   ```

3. **Website** (Node.js 20 or newer):

   ```bash
   cd dashboard
   npm install
   cp .env.example .env   # then fill in the two values
   npm run dev            # open http://localhost:5173, admin area at /admin
   ```
