# Prompt for building the VC tracker frontend

Paste everything below the line into the tool that builds your page (Lovable, v0, Bolt, Cursor…), and attach your mock-up.
Lines marked **[CHOOSE]** are decisions for you: change them before pasting if you want something else.

---

## Context

Build the web frontend for a **VC funding tracker**. A scraper (already running, not part of this job) reads startup news twice a day, uses an AI to spot funding rounds, and saves each one as a **detection** waiting for review. This frontend has two parts:

1. **Private admin area** (build this first). A single admin reviews detections: approve or reject each one, and manage the curated company database.
2. **Public dashboard** (build second). Anyone can browse the companies and their approved funding rounds.

Follow the attached mock-up for look and layout. Where the mock-up and these requirements disagree on data or behaviour, the requirements win. List any such conflicts in your answer instead of silently picking one.

Interface language: **French** **[CHOOSE]**. Database values such as `À valider`, `Promu`, `Rejeté`, `Series A` must be sent to the database exactly as written here, whatever the interface language.

## Non-negotiable technical rules

1. **The database already exists and is final. Do not create, change or migrate anything in it.** No new tables, columns, policies, functions, migrations or Supabase Edge Functions. If something seems missing, say so in your answer instead of adding it.
2. **Stack:** React + TypeScript single-page app, using the official `@supabase/supabase-js` client to talk to Supabase directly from the browser. No backend server of our own. Hosted as a static site (e.g. Vercel or Netlify) **[CHOOSE]**.
3. **Keys:** the app uses only two values, both read from environment variables (e.g. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`):
   - the Supabase project URL;
   - the **publishable / anon** key.

   Never use, ask for or reference the `service_role` / secret key. Provide a `.env.example` with placeholder values, and make sure `.env` is in `.gitignore`.
4. **Security lives in the database** (row-level security). The frontend must not try to enforce access itself beyond hiding screens. In particular it must never filter "private" data out after downloading it: anything a visitor isn't allowed to see is simply not returned by the database.
5. **All approve / reject logic is already inside the database** as functions, called with `supabase.rpc(...)`. **Do not re-implement any of it in the frontend.** That means no updating company figures, investors, stage or status yourself when approving or rejecting. The frontend only collects the admin's choices and calls the function.
6. Show database error messages to the user in plain text (they are written to be readable, e.g. *"A company called "X" already exists - link the detection to it instead"*). Never fail silently.

## The database (read-only description)

### Table `companies`: the curated company database

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `name` | text, required | unique ignoring case and extra spaces |
| `aliases` | text[] | other names the news uses ("Mistral" for "Mistral AI"); grows automatically on approval |
| `stade` | text | one of `Pre-seed, Seed, Series A, Series B, Series C, Series D, Series E, Series F, Series G, Pre-IPO, Public, Acquired` |
| `secteur` | text | free text |
| `modele_de_revenue` | text | one of `SaaS, Usage-based, Marketplace, Fintech, Deep tech, Open source` |
| `marche_cible` | text | one of `B2B, B2C, B2B2C, Gov` |
| `hq_city`, `hq_country`, `website` | text | |
| `valuation_min`, `valuation_max`, `valuation_is_estimate`, `valuation_currency`, `valuation_as_of` | numeric, numeric, boolean, text, date | see "Figures" below |
| `funding_total_min`, `funding_total_max`, `funding_total_is_estimate`, `funding_total_currency`, `funding_total_as_of` | same pattern | total raised |
| `arr_min`, `arr_max`, `arr_is_estimate`, `arr_currency`, `arr_as_of` | same pattern | annual recurring revenue |
| `employees_min`, `employees_max`, `employees_is_estimate` | integer, integer, boolean | headcount, no currency |
| `figures_note` | text | context the numbers can't hold ("secondary sale", "market cap") |
| `figures_source_url` | text | evidence for the figures |
| `investors` | text[] | |
| `concurrents` | text | competitors, free text |
| `note` | text | **private** |
| `a_creuser` | boolean | **private**: "to dig into" flag |
| `etat` | text[] | **private**: any of `Hot (new), Hot, Mild` |
| `date_derniere_verif` | date | **private**: last time the admin checked the figures |
| `created_at`, `updated_at` | timestamptz | `updated_at` is set automatically |

Currencies everywhere are one of `EUR, USD, GBP, Autre`.

### Table `funding_detections`: one funding round found by the scraper

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `company_id` | uuid or null | link to `companies`. Null = the company isn't in the database yet → show a **"New company"** badge |
| `company_name` | text | the name as written in the article |
| `round_type` | text | one of `Pre-seed, Seed, Series A, Series B, Series C, Series D, Series E, Series F, Series G, Bridge, Extension, Debt, Grant, Secondary, IPO` |
| `amount`, `currency` | numeric, text | round amount (full number, e.g. 67500000) |
| `valuation_amount`, `valuation_currency` | numeric, text | only when the article states one exact valuation |
| `investors` | text[] | |
| `sector_detected` | text | |
| `summary` | text | one-line summary written by the AI, in English |
| `announced_on` | date | |
| `status` | text | `À valider` (waiting for review), `Promu` (approved), `Rejeté` (rejected) |
| `origin` | text | `scraper`, `manual` or `notion_import` |
| `ai_extraction` | jsonb | the AI's original raw answer. **Locked**: the database refuses any change. Show it read-only, e.g. in a collapsible "What the AI said" section |
| `review_note` | text | the admin's note |
| `reviewed_at` | timestamptz | |
| `created_at`, `updated_at` | timestamptz | `created_at` = when it was detected |

Rule enforced by the database: a `Promu` detection must have a `company_id`.

### Table `detection_sources`: the news articles behind each detection

`id`, `detection_id` (→ `funding_detections.id`), `url` (unique), `title`, `outlet` (e.g. "Sifted", "Tech.eu"), `published_at`, `added_at`. One detection can have several articles (the same story covered by several outlets).

### Public views (for the public dashboard)

- `public_companies`: companies **without** the private columns.
- `funding_rounds`: approved detections only, with the company name as `company`. Columns: `id, company_id, company, round_type, amount, currency, valuation_amount, valuation_currency, investors, sector_detected, summary, announced_on`.
- `public_sources`: articles of approved rounds only. Columns: `id, detection_id, url, title, outlet, published_at`.

### Figures: never show an estimate as an exact number

Each figure is stored as a **lowest** value (`_min`), a **highest** value (`_max`), an **estimate** flag (`_is_estimate`), a currency and an "as of" month (`_as_of`, always the 1st of the month). Display rules:

| min | max | estimate | Display |
|---|---|---|---|
| 4.1B | 4.1B | no | $4.1B |
| 60M | 60M | yes | ~$60M |
| 8B | 15B | — | $8–15B |
| 850M | empty | — | $850M+ |
| empty | 20 | — | fewer than 20 / up to 20 |
| empty | empty | — | "Not disclosed" |

Show the month next to the figure when present ("Jan 2026"). Format large numbers readably ($67.5M, €1.2B). The same rules apply in edit forms: the admin edits min, max, the estimate checkbox, currency and month, never one "exact" field.

## Who can do what (enforced by the database)

- **Visitors (not logged in):** read `public_companies`, `funding_rounds`, `public_sources` only.
- **Admin (logged in):** read and edit everything in the three tables, and call the three review functions below.
- **Anyone else who logs in:** sees only what visitors see. Public sign-up is disabled in Supabase.

Login is **email + password** with `supabase.auth.signInWithPassword`. There is no sign-up screen. A user is admin when `session.user.app_metadata.role === 'admin'`. If someone logs in without it, show "This account has no access" and a log-out button.

## Part 1: private admin area (behind login)

### 1a. Review queue

- List of detections with `status = 'À valider'`, newest first (`created_at` desc), with pagination or infinite scroll (there are several hundred).
- Show a count of waiting detections.
- Each item shows:
  - company name;
  - "New company" badge if `company_id` is null, otherwise the linked company's name;
  - round type, amount and currency, valuation if any;
  - investors, sector, the summary and date;
  - the list of articles (outlet, title, link opening in a new tab).
- Filters: search by company name; "new company only" / "linked only"; round type.
- Useful query shape: `supabase.from('funding_detections').select('*, detection_sources(*), companies(id, name)').eq('status', 'À valider').order('created_at', { ascending: false }).range(from, to)`.
- The admin can **correct a detection's fields** before approving (company name, round type, amount, currency, valuation, investors, sector, summary, date) with a normal update on `funding_detections`, respecting the allowed values above. Never touch `ai_extraction` or `status` this way.

### 1b. Approve panel

Opens from a detection. Steps:

1. **Choose the company:**
   - If the detection already has a `company_id`, preselect that company, with an option to change it.
   - Otherwise, offer either **"Link to an existing company"**, with a search over `companies` by `name` and `aliases`, or **"Create a new company"**, with a short form pre-filled from the detection:
     - `name` ← `company_name`;
     - `secteur` ← `sector_detected`;
     - `stade` ← `round_type` when it's one of the stage values, and `Public` for `IPO`.

     The admin can edit these and fill in the other company fields.
2. **Review the suggested company updates** (existing company only). Call `supabase.rpc('approval_suggestions', { p_detection_id, p_company_id })`. Call it again whenever the chosen company changes. It returns rows of `field, current_value, suggested_value, ticked_by_default, reason`, where `field` is `investor` (one row per new investor), `stade`, `valuation`, `funding_total` or `secteur`. Show each row as a checkbox with current → suggested value and the reason, pre-ticked according to `ticked_by_default`. It returns nothing when no company is chosen yet.
3. **For a new company**, the function can't preview (the company doesn't exist yet), so show instead:
   - one checkbox per investor of the detection, all ticked;
   - "Use this round's valuation" (ticked if the detection has one);
   - "Set total raised to this round's amount" (not ticked by default).
4. Optional review note.
5. **Approve** button calls:

   ```ts
   supabase.rpc('approve_detection', {
     p_detection_id,          // the detection
     p_company_id,            // existing company id, OR null
     p_new_company,           // OR a JSON object of company fields, e.g. { name, secteur, stade, hq_country, ... }; null otherwise
     p_apply,                 // array of the ticked items among 'stade', 'valuation', 'funding_total', 'secteur'
     p_investors_to_add,      // array of the ticked investor names
     p_review_note            // text or null
   })
   ```

   Give **either** `p_company_id` **or** `p_new_company`, never both (if neither is given, the database uses the detection's own linked company). The function returns the company id. It does everything in one all-or-nothing step: creates or picks the company, applies only the ticked updates, remembers the article's spelling as an alias, marks the detection `Promu`, and links other waiting detections of the same company. After success, refresh the queue, because other items may now show a linked company.

### 1c. Reject

**Reject** button with an optional note calls `supabase.rpc('reject_detection', { p_detection_id, p_review_note })`. The row is kept as `Rejeté`, which stops the same story coming back. Add a "Rejected" tab listing them (read-only).

### 1d. Companies (admin)

- List and search all companies.
- Detail page: all fields, including the private ones, editable with a normal update on `companies` (figures follow the min/max/estimate rules). Show the company's approved rounds (`funding_detections` with `status = 'Promu'` and this `company_id`) with their articles.
- "Add company" form, creating a row in `companies` directly.
- Don't offer deleting a company in this first version.

## Part 2: public dashboard (no login)

Read only from `public_companies`, `funding_rounds` and `public_sources`:

- Company list with search and filters (sector, stage, country, target market), showing key figures with the display rules above.
- Company page with its figures, investors, competitors and **funding history** (its rows in `funding_rounds`, newest first, each with its articles from `public_sources`).
- Optional "Latest rounds" feed: `funding_rounds` ordered by `announced_on` desc.
- Never query the base tables from public pages.

## What to hand back

- The full code. The app should run with `npm install` then `npm run dev`, after copying `.env.example` to `.env` and filling in the two values.
- A short README covering: setup, environment variables, how to deploy, and which mock-up parts were not built or were changed.
- No secrets anywhere in the code.
