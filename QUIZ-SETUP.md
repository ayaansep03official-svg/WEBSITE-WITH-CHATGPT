# GenXultra Quiz Admin setup

The quiz manager uses Cloudflare Pages Functions + a Cloudflare D1 database. Visitors see quiz topics grouped under each day. A day badge opens that day's first available YouTube video, and each quiz has its own Watch Video link.

## 1. Create the D1 database

1. Open Cloudflare Dashboard → Workers & Pages → D1 SQL Database.
2. Create a database, for example `genxultra-quizzes`.
3. For a NEW database, run the complete contents of `quiz-schema.sql`.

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

## 4. Upgrade an EXISTING quiz database for multiple quizzes per day

**Do not run this section on a new database that already uses the updated `quiz-schema.sql`.**

1. Open the existing D1 database → Console.
2. Check the current columns with:
   `PRAGMA table_info(quizzes);`
3. If `category` is missing, run:
   `ALTER TABLE quizzes ADD COLUMN category TEXT NOT NULL DEFAULT 'Python';`
4. If `video_url` is missing, run:
   `ALTER TABLE quizzes ADD COLUMN video_url TEXT NOT NULL DEFAULT '';`
5. After both columns exist, run the complete `quiz-multi-quiz-migration.sql` file ONCE. It preserves your existing Day 1 quiz and gives every quiz a unique ID.

The migration replaces the old day-as-primary-key table with an ID-based table, allowing several quizzes to share the same day. Do not run it twice.

## 5. Use the admin panel

Visit `/admin.html` and sign in.

- Choose a day and add a quiz title plus its YouTube link.
- Click **Save Quiz** again to add another quiz to the same day.
- Use **Edit** to update one specific quiz, or **Delete** to remove only that quiz.
- The public Quiz Library groups all topics under their Day badge. Clicking the Day badge opens the first available video for that day; each quiz also has its own **WATCH VIDEO** link.

## Notes

- Never put the admin password or signing secret in `index.html`, `admin.html`, or any public repository file.
- If the API reports that the database or table is not configured, check the D1 binding name and the schema/migration steps.
