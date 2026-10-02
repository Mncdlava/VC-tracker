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

## The keys (Project Settings → API)

| Key | Who uses it | Secret? |
|---|---|---|
| Project URL | frontend, dashboard, scraper | no |
| `anon` / publishable key | the public frontend and the dashboard login page | no - it only gives public rights |
| `service_role` / secret key | **the scraper only**, stored in GitHub Secrets | **yes** - it bypasses every rule. Never put it in the frontend. |

## Who can see what

- **Public visitors:** companies without the private columns (`note`,
  `a_creuser`, `etat`, `date_derniere_verif`), approved rounds and their articles.
  Easiest to read through the views `public_companies`, `funding_rounds`,
  `public_sources`.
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
