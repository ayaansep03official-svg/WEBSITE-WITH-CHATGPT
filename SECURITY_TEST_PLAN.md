# Safe SQL Injection & API Security Test Plan

This plan is intended for a local or private staging deployment with a disposable D1 database.
**Do not run write, delete, login-brute-force, or injection tests against the public production site.**
Back up any staging data first. Use test records only.

## 1. Static review checks

- [ ] Every SQL statement containing user-controlled values uses D1 `prepare(...)` with placeholders and `.bind(...)`.
- [ ] No user input is concatenated into SQL text or used to construct table/column names.
- [ ] All API inputs have type, length, and format validation before database operations.
- [ ] Admin-only operations verify the signed session on the server; hiding admin UI controls is not authorization.
- [ ] Error responses do not expose SQL text, stack traces, secrets, or database details.

## 2. Safe SQL-input tests (staging only)

Use a disposable quiz and a disposable support ticket. Submit each value through the normal UI/API validation path, where accepted:

| Test value | Expected result |
| --- | --- |
| `O'Reilly` | Stored or rejected by validation; never causes a SQL syntax error. |
| `double " quotes` | Stored or rejected cleanly; no SQL error. |
| `semi;colon` | Treated as ordinary text; no extra query/action occurs. |
| `unicode বাংলা পরীক্ষা` | Stored or rejected according to validation; no encoding failure. |
| A string longer than the documented field limit | Rejected with a safe 4xx response; no database write. |
| Empty string / wrong JSON type | Rejected with a safe 4xx response. |

After each accepted test, verify that only the intended test record changed. Remove test records using the staging admin UI.

## 3. Endpoint checks

### `/api/quizzes`
- [ ] Public GET returns quiz data but does not disclose answer keys or admin secrets.
- [ ] Create, update, and delete requests without a valid admin session are rejected.
- [ ] Invalid day, category, URL, quiz ID, question, and option values are rejected.
- [ ] SQL-special-character test values are handled as ordinary text or rejected safely.
- [ ] A valid staging admin session can perform only the intended operation.

### `/api/quizzes/help`
- [ ] Public ticket creation validates required fields and message length.
- [ ] Ticket lookup requires the expected ticket/access-code information.
- [ ] Incorrect access codes do not reveal ticket contents.
- [ ] Admin reply/status/delete actions fail without a valid admin session.
- [ ] SQL-special-character test values do not cause SQL errors or affect other tickets.

### `/api/visits`
- [ ] Valid UUID visitor IDs are accepted.
- [ ] Invalid and oversized visitor IDs are rejected.
- [ ] Repeating the same visitor ID does not create duplicate rows.
- [ ] GET exposes only the intended aggregate count, not visitor identifiers.
- [ ] Requests from an unexpected Origin are rejected by the browser-facing API policy.

## 4. Authentication and abuse-resistance checks

- [ ] Admin login uses a strong secret stored only in Cloudflare environment variables, never in frontend files or Git.
- [ ] Failed admin logins are rate-limited or otherwise throttled.
- [ ] Ticket creation and ticket lookups have reasonable rate limits.
- [ ] Request body sizes are capped.
- [ ] Session cookies remain `HttpOnly`, `Secure`, and `SameSite=Strict` in production.
- [ ] Sessions expire and logout invalidates the session as intended.
- [ ] Origin checks are treated as a browser/CSRF control, not as authentication; non-browser clients can forge an Origin header.

## 5. How to run safely

1. Create a private staging deployment connected to a separate, disposable D1 database.
2. Set staging-only secrets; never copy production credentials into test scripts.
3. Run the checks above using the site's normal forms or a local API client pointed only at staging.
4. Record the endpoint, test case, HTTP status, and whether any unexpected data changed.
5. Delete the disposable database or test records after the test.
6. If any SQL error or unexpected change appears, stop testing and inspect the relevant prepared statement and validation path.

## 6. Current code-review baseline

The previously reviewed `quizzes.js`, `quizzes/help.js`, and `visits.js` files used prepared statements and bound parameters for the visible database operations. That is a good SQL-injection defense, but this checklist is not proof that the deployed site is vulnerability-free. Runtime testing, schema/migration review, Cloudflare configuration review, and output-escaping review are still separate tasks.
