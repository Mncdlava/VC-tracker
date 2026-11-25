# Supabase database

This folder holds the structure of the database that replaces Notion.

| File | What it is |
|---|---|
| `schema.sql` | Creates the three tables (`companies`, `funding_detections`, `detection_sources`), the rules that keep data clean, who can see what, the Approve / Reject actions and the public views. Contains no data. |

## Setting it up (one time)

1. **Create a Supabase project** at https://supabase.com (the free plan is enough).
   Pick a European region (e.g. Frankfurt or Paris).
2. **Create the structure.** In the project, open **SQL Editor**, paste the whole
   content of `schema.sql`, click **Run**. It should end with "Success".
   It runs as one block: if anything fails, nothing is created, and you can
   simply fix the problem and run it again.
3. **Close public sign-ups**, so nobody else can create an account:
   **Authentication → Sign In / Providers → turn off "Allow new users to sign up"**.
4. **Create your own account:** **Authentication → Users → Add user**, with your
   email and a password you choose.
5. **Make yourself the admin.** In the SQL Editor, run (with your email):

   ```sql
   update auth.users
      set raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'
    where email = 'your-email@example.com';
   ```

   Only an account marked like this can see private data, approve and reject.
   If you were already logged in somewhere, log out and in again.

## Changing the design while the database is still empty

Run `reset_empty_database.sql` in the SQL Editor, then `schema.sql` again.
The reset refuses to run if any table contains data, and it does not touch
your login or admin setting. Once real data is in, design changes need a
dedicated change script instead.

## How figures are stored

Valuation, total funding, ARR and headcount are never stored as a single
number that could hide an estimate. Each has a lowest value (`_min`), a
highest value (`_max`) and an estimate flag (`_is_estimate`):

| Source says | min | max | estimate | Shown as |
|---|---|---|---|---|
| $4.1B | 4.1B | 4.1B | no | $4.1B |
| ~$60M | 60M | 60M | yes | ~$60M |
| $8–15B | 8B | 15B | yes | $8–15B |
| $850M+ | 850M | – | yes | $850M+ |
| <20 people | – | 20 | yes | fewer than 20 |

Currency is a separate column, and `_as_of` is the month the figure was
true (always the 1st of the month, shown as "Jan 2026").

## The keys (Project Settings → API)

| Key | Who uses it | Secret? |
|---|---|---|
| Project URL | frontend, dashboard, scraper | no |
| `anon` / publishable key | the public frontend and the dashboard login page | no - it only gives public rights |
| `service_role` / secret key | **the scraper only**, stored in GitHub Secrets | **yes** - it bypasses every rule. Never put it in the frontend. |

## Who can see what

- **Public visitors:** companies without the private columns (`note`,
  `a_creuser`, `etat`, `date_derniere_verif`), detected rounds (approved or still waiting,
  never rejected ones) and their articles. Easiest to read through the views
  `public_companies`, `funding_rounds`, `public_detections`, `public_sources`.
- **You (admin, logged in):** everything; you can edit, approve and reject.
- **The scraper (secret key):** everything.
- **Anyone else who logs in:** nothing.

## The review actions (called by the dashboard)

| Action | What it does |
|---|---|
| `approval_suggestions(detection, company)` | Lists the company updates to offer in the approval panel (new investors, later stage, newer valuation, funding total, missing sector) with current value, suggested value and default tick. Changes nothing. |
| `approve_detection(...)` | Creates or picks the company, applies only the ticked updates, records the article's spelling as an alias, marks the detection "Promu", and links other pending detections of the same company. All-or-nothing. |
| `reject_detection(detection, note)` | Marks the detection "Rejeté" with an optional reason. |

## Not done yet

- Importing the Notion data (Entreprises, À valider, Levées).
- Making the scraper write here instead of Notion.
- The dashboard and the frontend connection.
