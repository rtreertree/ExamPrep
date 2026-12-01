# Phonet Exam

A private exam and flashcard application. TypeScript, React/Vite, Hono, Better Auth, Prisma 7, and Neon PostgreSQL. AI authoring happens outside the app. The repository's requirements, implementation plan, design, and authoring skill remain the product references; their earlier “planning only” wording predates this implementation.

## Start locally

Use Node **24.14+** (the tested version is 24.14.0) and npm. All direct dependencies are exact-pinned; commit and use `package-lock.json` with `npm ci`.

1. Create a **dedicated Neon test/development branch**. Keep production data separate.
2. `cp .env.example .env`. Set `DATABASE_URL` to the pooled Neon URL, `DATABASE_URL_UNPOOLED` to the direct migration URL, `BETTER_AUTH_URL=http://127.0.0.1:8787`, and separate cryptographically random `BETTER_AUTH_SECRET` and `PASSWORD_PEPPER` values of at least 32 characters each. Keep an encrypted backup of the pepper: it must remain stable to verify existing passwords. These files are ignored. Never use `VITE_` prefixes for secrets.
3. `npm ci`
4. `npm run db:migrate`
5. `npm run build`
6. `npm start` and open [Phonet Exam](http://127.0.0.1:8787).

Register an account in the application. There are no seeded users, sets, or simulated saves. Use Create → Create with your AI to customize and copy a complete prompt. Bring the generated JSON or file back to preview and save. The optional instructions and examples are also available under `public/downloads`.

For frontend development, set `BETTER_AUTH_URL=http://127.0.0.1:5173` in `.env`, run `npm run dev:api` and `npm run dev` in separate terminals, and visit port 5173. Vite proxies `/api` to port 8787. Use one consistent hostname; cookies and trusted origins depend on it. Rebuild and restore the public origin when testing the packaged app.

## Cloudflare Workers

The Worker serves the API and Vite static assets on one origin. Copy the four **runtime** settings (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `PASSWORD_PEPPER`) into an ignored `.dev.vars` for local `npm run dev:worker`; keep its URL equal to the local Worker origin. Node and Worker must use the same pepper when sharing a database. Do not put the migration connection into Worker secrets.

```sh
npm run build
npm run worker:check
npm run dev:worker
```

PR checks use simulated data and run without credentials. On `main`, **Release** verifies the dedicated test database, applies pending migrations, and smoke-tests the packaged Worker before deploying. Run **Database acceptance** manually for the full live Node and Worker suites. See the CI/CD, secrets, migrations, and rollback instructions in [DEPLOYMENT.md](DEPLOYMENT.md).

The release runs `cloudflare:check` against the deployment database. It verifies the runtime connection, probes password hashing, and rejects old-format credentials. Use `npm run cloudflare:check -- --local` for local development checks. `/api` and `/api/*` reach Hono. Public version previews are disabled to keep production resources private.

The configuration targets **Workers Free**: there is no paid-only CPU setting, the Worker is minified, and static assets bypass application execution. Better Auth still owns registration, sign-in, password changes, sessions, and throttling. Its password callbacks delegate slow hashing to native PostgreSQL `pgcrypto` bcrypt at cost **12**, installed by the second migration. The Worker performs only a small native HMAC-SHA384 pre-hash with a separate secret pepper, then awaits the database. Its 64-character base64 output avoids bcrypt's 72-byte truncation and NUL limitations without truncating Unicode passwords. This follows [OWASP's peppered bcrypt pre-hash recipe](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pre-hashing-passwords-with-bcrypt). No plaintext password or pepper is sent to SQL; SQL parameters must still be treated as sensitive. Keep TLS enabled and do not log query parameters.

The deployment check enforces a conservative 3-MiB compressed Worker budget, static asset limits, HTTPS/TLS settings, pepper configuration, pgcrypto availability, and credential migration readiness. Cloudflare Free still has platform quotas, including **10 ms CPU per request** and **100,000 Worker requests per day**. Moving password work to Neon removes that expensive calculation from Worker CPU; it does not guarantee every allowed large document or peak workload fits 10 ms. Local workerd does not enforce production CPU accounting. Before production reliance, measure registration, sign-in, password changes, maximum-size imports, grading, and retries on the actual free account. Neon compute/storage quotas are separate. [Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/).

### Existing password migration

Old Better Auth scrypt hashes cannot be converted without a successful password verification. Apply migrations, configure the stable pepper, and run the updated **Node** application with `npm start`. Each existing account owner saves any editor drafts, signs out, and signs in once with their current password. Normal sign-out clears device drafts; alternatively, sign in through a separate private browser window to preserve the current browser session. A successful verification upgrades that credential with compare-and-set; account IDs, sessions, study sets, and historical attempts remain intact. Incorrect passwords do not change records. Then run `npm run cloudflare:check` against the database intended for deployment. It blocks deployment readiness until every credential uses the supported format. Workers deliberately refuse old hashes instead of falling back to CPU-heavy scrypt. Do not delete users, reset passwords, or reduce hashing strength to bypass the check. Keep the Node migration path available until all required accounts have upgraded.

`PASSWORD_PEPPER` is a long-lived credential, separate from the rotatable session secret. Use different peppers for production and test databases, and the same pepper across runtimes sharing one database. Changing or losing it makes its existing hashes unverifiable. Restore the original pepper if configuration drifts. A rollback to the old application cannot read new password hashes, so retain this password adapter when rolling back other application changes.

Prisma generates separate Node and Cloudflare loaders from the **same schema** because their WebAssembly loading mechanisms differ. Both use the Neon adapter; both call the same Hono routes and domain rules. Each request creates a client and disconnects it in `finally`, including auth and failure paths. No database pools or request state are reused across Worker requests.

## Container package

```sh
docker build -t exam-prep .
docker run --rm --env-file .env -p 8787:8787 exam-prep
```

Use an HTTPS reverse proxy and set `BETTER_AUTH_URL` to its exact external origin for production. The image uses Node 24.14.0, a non-root user, production dependencies, static assets, a health check, `PORT`, and graceful shutdown. Secrets are injected at runtime and excluded from build context. Neon holds all durable account data; local container disk is disposable. Migrations are never applied automatically during startup.

The Node server replaces incoming IP headers with the actual socket address before authentication throttling. Behind a proxy, requests may share a proxy IP counter; do not blindly trust arbitrary forwarded headers. The Worker trusts only Cloudflare's `cf-connecting-ip`. Better Auth's database-backed rate limiter permits five requests per minute on registration, sign-in, and password changes, with a broader per-route limit elsewhere.

## Verification

```sh
npm test
npm run typecheck
npm run test:e2e:mock
npm run build
npm run worker:check
```

`npm test` runs the database-free suite. For live acceptance, follow the [dedicated test database setup](DEPLOYMENT.md#local-database-acceptance) and put the test connection URLs and test auth secrets in the ignored `.env.test` file:

```sh
npm run build
npm exec -- playwright install chromium
node --env-file=.env.test --import tsx scripts/acceptance.ts
```

The wrapper starts Node and Worker on ports 8791 and 8792, verifies both use the marked database, and runs the live API, browser, and smoke checks. The live suites delete their disposable accounts afterward. Keep browser runs sequential because the persistent auth limiter is enabled.

The simulated-data suite (`npm run test:e2e:mock`) starts its own Vite server on `127.0.0.1:5173` and needs no account or database. For a direct live browser run, start a built local runtime in test mode, supply its exact loopback origin in `TEST_BASE_URL`, then select `--project=live`. Direct Vitest runs also require `RUN_DATABASE_TESTS=1`. Screenshots and browser output go to `/tmp`. See [verification notes](VERIFICATION.md).

## Notation input

Text fields include Math keyboard and Chemistry keyboard tools, available on desktop and mobile. Select text or place the cursor inside an existing `$...$`/`$$...$$` formula, open a keyboard, and insert or edit it with the visual field, touch keys, or LaTeX source. The keyboards include fractions, roots, powers, functions, calculus, matrices, vectors, sets, Greek letters, and chemistry; hold keys for variants. The preview uses the same renderer as practice and review. Formulas remain portable Markdown/LaTeX, and mhchem supports reactions, ions, isotopes, and units.

Written questions have an optional `answerType` of `simple`, `math`, or `chem`. Choose it in the editor to highlight the preferred keyboard in authoring and practice. This is an extension to **schema version 1**; files that omit it remain valid and keep the field absent on export. Scoring still uses self-assessment or the marking rubric. Keyboard code and fonts are served locally, and the editor loads when first opened.

## Implementation notes

- [Portable contract](skills/exam-prep-author/SKILL.md), [generated JSON Schema](public/downloads/examprep.schema.json), and [additional validation](VALIDATION.md). `npm run generate` republishes the skill and extracts/validates its two canonical examples.
- Editor drafts and practice checkpoints use account-scoped IndexedDB. Recovery is explicit. The practice restore compares each local answer with the current server revision and asks before replacing conflicting answers. Sign-out clears local study data for that account.
- Practice saves show confirmation only after the server responds. Recovery downloads can be restored from the matching practice screen. Editor conflicts offer Save as new or Discard. Browser unload and navigation warn about unconfirmed work.
- Attempts snapshot content at creation. Source deletion clears the reference, preserving historical content/results. Server grading and assessments use only that snapshot. Submission is idempotent. Completed answers and scores are frozen, and private study annotations remain editable.
- The API caps ordinary request bodies at 8 MiB. Study-set files have a 2 MiB limit, and the paired backup files have a combined 16 MiB limit. Library/history pages contain 30 metadata records; SQL projections keep full documents and response snapshots out of list payloads. Authoring exports include answer keys intentionally.
- `/api/health` checks the process; authenticated `/api/ready` also checks the database. Private responses use `no-store`; same-origin mutations, secure HTTPS cookies, content security policy, and safe Markdown/KaTeX rendering are enforced.
- Fonts and math assets are bundled locally with licenses. There are no AI SDKs, analytics calls, external fonts, or external content/media loads.

## v1 study workflows

The application remains **1.0.0** and study-set files still use **schemaVersion 1**. Apply `202611090001_study_workflows` through the existing migration workflow before using the new routes.

- Organize the library with folders, pin active sets, and archive finished sets. Sort sets by title or recent activity, or choose Manual to arrange folders and their contents. Resume uses the saved attempt snapshot and shows when the set has been edited. The editor supports item search, duplication, and moving items by position.
- Apply migration `202611150001_library_folders` before starting this version. It converts existing course assignments into private folders for each owner.
- Choose a session size, order, and optional pacing timer before starting. Quick practice and Exam simulation provide reusable settings. The timer starts when the attempt is created, keeps running while away, and leaves submission under the student's control.
- Flags, confidence, and private notes belong to attempts. Completed sessions can start focused practice from flagged or low-confidence items. History compares full exam attempts on the same revision and separates automatic scores from self-assessments.
- From a completed attempt, choose **Create review set** to save selected questions or cards to your library. Start with a selection preset, search by text or item number (such as `#12`), and use **Selected only** to check your choices. The copy uses the original attempt content and includes its answer key. Your responses and study notes stay with the attempt.
- Choose **Print worksheet** from the library menu, the saved editor preview, or directly after saving a review set. Print prompts, solutions, or both. You can choose how many lines to leave for handwritten answers. Printing both puts the answer key on a new page. Use the browser print dialog to save a PDF.
- Use Due review for per-deck spaced repetition. Only completed due sessions update the schedule. Edits to either side reset the changed card's schedule. Daily limits reset at midnight UTC, displayed in local time.
- Use Account → Library backup to download study sets, folders, and manual order, and optionally a separate history file with attempts, private notes, and scheduled cards. Restore previews how many sets it will create or reuse. It preserves current library preferences when it reuses an exact primary-owned match. Individual study-set exports still contain only study content.

### Sharing and co-ownership

From a saved exam or flashcard deck, choose **Share and manage access** in its editor or library menu. Choose **Copy view-only link** to share the latest saved version, including answers and the primary owner’s display name. New links open without an account. Older links require sign-in until their owner chooses **Allow guests**. Readers can sign in and choose **Save to my library** to keep a live reference and practice with private progress. Reopening or returning to the reader picks up owner edits. Turning off the link revokes access through that link. A separately saved Discover listing stays available while published.

Choose **Invite an editor** and invite a registered account by email to edit the same set together. The recipient accepts in **Your library**. Each owner has private library settings, practice history, notes, and review schedules. The primary owner manages access and can delete the original for everyone. Previous attempts stay in each person's History when access ends.

Backups include sets you co-own and your own study data. Restore reuses exact primary-owned matches and creates private copies for other sets. Practice history also backs up your review schedules for view-only decks. To restore those schedules, save the original decks in your library before restoring. Apply the study-set sharing migration before deploying the app update. After co-ownership is in use, fix regressions forward so owners retain access during recovery.

### Password recovery

Set `RESEND_API_KEY` and `RESET_EMAIL_FROM` in the Node environment or Worker bindings to enable recovery. Use a sending-only Resend key and an address on a verified sending domain. Use test inboxes when checking delivery. Requests return the same confirmation for registered and unregistered addresses. Links expire after 30 minutes and a successful reset revokes active sessions. See [Resend's domain setup](https://resend.com/docs/dashboard/domains/introduction).

### Discover and Admin

Signed-in users can search Discover by title, filter exams and flashcards, preview a published set, and save the live set to their library. **Make an editable copy** creates an independent clone. A clone belongs to the recipient and starts with fresh progress.

Admins can search accounts, change account details and access, inspect libraries, grant copies or co-ownership, manage sharing, and publish live sets in Discover. Removing a primary-owned set removes it for all co-owners. The confirmation shows the impact before deletion. See [deployment instructions](DEPLOYMENT.md#first-administrator) to grant the first admin role.
