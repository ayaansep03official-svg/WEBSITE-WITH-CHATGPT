# GenXultra Quiz Admin setup

The quiz manager uses Cloudflare Pages Functions + a Cloudflare D1 database. The public website shows only Day and quiz title. It does not collect answers or scores.

## 1. Create the D1 database

1. Open Cloudflare Dashboard → Workers & Pages → D1 SQL Database.
2. Create a database, for example `genxultra-quizzes`.
3. Open its SQL console and run the complete contents of `quiz-schema.sql`.

## 2. Connect D1 to the Pages project

1. Open the Cloudflare Pages project that deploys this repository.
2. Go to Settings → Bindings → Add → D1 database.
3. Set the variable name to exactly `QUIZ_DB`.
4. Select the database you created and save.
5. Trigger a new deployment so the Pages Function receives the binding.

## 3. Add admin secrets

In the Pages project, open Settings → Variables and Secrets and add these as encrypted secrets:

- `QUIZ_ADMIN_PASSWORD`: choose a strong, private password for the admin page.
- `QUIZ_ADMIN_SECRET`: a separate random secret with at least 32 characters. Do not share it or put it in website code.

Add them to the Production environment (and Preview too only if you intend to test the admin panel on preview deployments). Redeploy after saving.

## 4. Open the admin panel

Visit `/admin.html` on your deployed website and sign in with the password you set.

- Select Day 1, Day 2, Day 3, and so on (up to Day 365).
- Enter a topic such as `Say Hello with Python`.
- Save Quiz. The public Quiz section updates from the shared database.
- Select an existing day to edit its title, or use Delete to remove it.

The same day can have one title; saving that day again updates its title. The session expires after 8 hours.

## Notes

- Never put the admin password or signing secret in `index.html`, `admin.html`, or any public repository file.
- If the API reports that the database or table is not configured, check the D1 binding name and run `quiz-schema.sql`.
