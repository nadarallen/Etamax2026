# Review: fix/no-plaintext-passwords (1c00938, 17419bd, 03683b9) vs master

Date: 2026-12-22. Verdict: **approve with fixes**. No blocker or major findings. Fix 1 and 2 are cheap and worth
doing before the migration is run; the rest can follow.

## Checks run

| Check | Result |
|---|---|
| `tsc --noEmit` (branch) | exit 0 |
| `npm test` | 2 passed, 0 failed |
| eslint, `master` (clean export) | 241 errors, 147 warnings, 129 files |
| eslint, branch | 241 errors, 147 warnings, 131 files; no per-file count differs |
| `gitleaks git --redact --log-opts=master..fix/no-plaintext-passwords .` | 3 commits, no leaks |
| `next build` (scratch copy of the branch, dummy env values) | exit 0 (first try without Razorpay variables failed on their absence) |
| Migration on a throwaway local mongod (stopped afterwards) | dry run counted 2 and wrote nothing; apply removed 2 of 2; rerun 0 of 0; `--dryrun` and missing URI exit 1; other fields kept |

Not verified: the app was not run in a browser and no server action was called over HTTP; the real database was
not touched; `git filter-repo` is not installed, so the purge commands were not executed. `quality.sh` was not used;
its relevant stages were run individually.

## Developer claims

- Field and all writes removed: confirmed. The only remaining references are the migration and its test.
- Admin export has no passwords: confirmed.
- Listing all students is safe: yes. `getAllUserPasswordsAction` still requires `SUPER_ADMIN`
  (`src/server-actions/admin.ts`, `session.user.user_metadata.role` matches what `getSession` returns). The
  projection holds no new fields. Removing the filter is necessary, because after the migration it would match nothing.
- `getUsersAction` allow-list: correct. It has no caller today and is not in the build's action manifest.
- Migration, tests, npm scripts: confirmed. Using the native collection is right.
- Lint counts: confirmed.
- Purge plan: the paths cover every env file with secrets ever in history (`.env.local`, `src/.env`; root `.env`
  never existed). `f24ece5` touches no env file and is inside the affected range: confirmed.

## Findings

### 1. minor: until the migration runs, unprojected queries now load the plain-text value
`src/models/User.ts` (field removed, was `select: false`).
On `master`, `User.findOne()` never returned `generatedPassword`. On the branch, the undeclared field is returned by
both `lean()` and `toJSON()` (reproduced on the throwaway mongod: keys `_id, name, generatedPassword`; master-shaped
schema: `_id, name`). Server code reads full documents, for example `registration.ts` populating `members.userId`.
I found no path that currently sends such a document to a client (all map or `select` fields), so this is lost
defence in depth, not a live leak. The sentence at `docs/security/2026-12-21-hardening-review.md:73` covers only one
query that nothing calls.
Fix: run the migration immediately after deploying this code, and say so in the docs. Deploy first: old code would
write the field again after a migration. If there will be a gap, keep the `select: false` declaration until then.
Failing test (against a database holding a legacy document):

```js
const doc = await User.findOne({ email: 'legacy@example.test' }).lean();
assert.equal('generatedPassword' in doc, false); // fails on the branch before migration
```

### 2. minor: forgetting `--` turns a dry run into a real run
`scripts/migrations/2026-12-22-unset-generated-password.js:32`.
`npm run migrate:unset-generated-password --dry-run` (no `--`): npm takes the flag itself and the script receives no
arguments, so it writes. Verified the argument handling with npm 12.2.3 on a scratch package: args `[]`,
`npm_config_dry_run=true`. The documented form with `--` is correct.
Fix: `const dryRun = args.includes('--dry-run') || process.env.npm_config_dry_run === 'true';`
Failing test (export `main`, or a helper that resolves the flag):

```js
process.env.npm_config_dry_run = 'true';
assert.equal(resolveDryRun([]), true);
```

### 3. minor (pre-existing, in a touched function): CSV export does not escape cells
`src/app/admin/passwords/page.jsx:51`.
`name` comes from public registration. A name containing `"` breaks the columns; a name starting with `=`, `+`, `-`
or `@` is run as a formula when a super admin opens the file in a spreadsheet.
Failing test (after extracting a `toCsvCell` helper):

```js
assert.equal(toCsvCell('a"b'), '"a""b"');
assert.equal(toCsvCell('=1+1'), '"\'=1+1"');
```

### 4. minor: purge plan understates what must be revoked
`docs/security/env-history-purge-plan.md:16` lists names from the last versions only. History holds several distinct
values: `EMAIL_PASS` 3, `RAZORPAY_KEY_SECRET` 3, `MONGODB_URI` 2, `JWT_SECRET` 2 (in one file or the other).
`RAZORPAY_WEBHOOK_SECRET` also appears in earlier versions.
Scenario: the owner rotates only the current key and an older Razorpay key or mail password stays valid.
Fix: in step 1, say to revoke every key pair and app password ever issued for the project, not just the latest.

### 5. nit
- `env-history-purge-plan.md:8-9`: `src/.env` first appears in `d090537` (2026-01-26), not `2b6f5cb`.
- `scripts/migrations/2026-12-22-unset-generated-password.js:6-7`: an inline `MONGODB_URI=...` puts the database
  password in shell history.
- `src/server-actions/admin.ts`: the list is unbounded (as before); the action name and `/admin/passwords` route
  still say "passwords".

## Noted, not fixed (outside this change)

- `scripts/seed-admin.js:8`: built-in default admin password fallback. It is no longer printed.
- Supabase publishable key in `scripts/create_admins.js:7`, `register_original.js:7`, `test_login.js:8`,
  `test_random_reg.js:7`.
- `src/server-actions/admin.ts` `approvePaymentAction` / `rejectPaymentAction` have no authorization check. They are
  not in the build's server-action manifest, so not callable today; they would be if a component imported them.
- `src/server-actions/email-controls.ts:134`: a `CLUB_ADMIN` can reset the password of any account, including a
  super admin. The new password goes by email to the account holder.
