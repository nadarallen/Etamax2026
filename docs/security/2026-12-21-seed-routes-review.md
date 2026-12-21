# Security review: removal of unprotected seed routes

- Date: 2026-12-21
- Branch: `fix/remove-unprotected-seed-routes`, commit `98c7ec5` (base `master` @ `2723606`)
- Reviewer role: security-engineer (read-only static review; no app run, no network, no DB access)
- All secret values are redacted as [REDACTED]. Only file, commit and kind of secret are listed.

## Verdict: APPROVE

The diff does exactly what it claims: it deletes the two route files and nothing else.
Nothing in the tree references them anymore. The change is safe to merge.
It is **not sufficient on its own**: see the findings below (two Critical/High items are
outside this diff) and the operational actions in section 4.

## 1. Diff verification

| Check | Command | Result |
|---|---|---|
| Scope of diff | `git diff master..HEAD --stat` | 2 files deleted, 106 deletions, no other change |
| Removed `/api/seed` | `src/app/api/seed/route.ts` deleted | GET: `User.deleteMany({})`, `Event.deleteMany({})`, created 3 users with a hard-coded shared password, returned the created user docs |
| Removed `/api/create-super-user` | `src/app/api/create-super-user/route.ts` deleted | GET: created SUPER_ADMIN with a hard-coded password and returned the credentials in JSON |
| No remaining references | `git grep -n -e "api/seed" -e "create-super-user" HEAD` | exit 1 (no matches): code, README, scripts, docs |
| No rewrites/redirects | `vercel.json`, `next.config.ts` | `vercel.json` only has a cron for `/api/cron/cleanup`; `next.config.ts` has no rewrites/redirects |
| Other branch | `git diff fix/remove-unprotected-seed-routes copilot/etamax-remove-seed-routes --stat` | identical |
| Type check | `npx tsc --noEmit` | exit 0 |

Accounts the deleted routes created (emails from the deleted code):
- `/api/seed`: `admin@etamax.com` (SUPER_ADMIN), `tech@etamax.com` (CLUB_ADMIN), `alice@student.com` (STUDENT), plus events `hackathon-2025`, `solo-singing`.
- `/api/create-super-user`: `super@etamax.com` (SUPER_ADMIN).

Note: both routes wrote a `password` field, but `src/models/User.ts:41` defines `passwordHash`
and `loginAction` (`src/server-actions/auth.ts` ~line 152-158) checks `passwordHash`. With Mongoose strict
mode, accounts created by the *current* versions of these routes probably have no usable
password hash and cannot log in. That is **unverified** (older model versions may have differed),
so the accounts must still be treated as compromised.

## 2. Other unauthenticated / effectively-unauthenticated paths

Middleware behaviour (`src/middleware.ts`): a junk `session` cookie fails `jwtVerify` (line 39-45, error
swallowed), then `userRole` falls back to STUDENT (line 83). Every `/api/*` route handler except
`/api/admin/seed` also calls `getSession()` (which verifies the JWT), so a junk cookie alone does
**not** reach any admin-creating or wiping API. The problems are elsewhere:

| # | Sev | Location | Issue | Evidence |
|---|---|---|---|---|
| F1 | Critical (conditional) | `src/lib/auth.ts:4`, `src/middleware.ts:40` | Hard-coded JWT fallback secret `super-secret-key-change-me`. If `JWT_SECRET` is unset in any deployment, anyone can forge a SUPER_ADMIN token and use `/api/admin/seed`, `users.ts` role changes, password listing, etc. | `process.env.JWT_SECRET \|\| '...'`. Production env not checked: **unverified** |
| F2 | High | `src/app/api/cron/cleanup/fix-orphans/route.ts:7-23` | Fully unauthenticated GET (auth commented out; `/api/cron` is public in middleware line 72) that runs `Registration.deleteMany({eventId: {$nin: validEventIds}})`. If the events collection is empty or the query misbehaves, it deletes **all** registrations. | Lines 8-11 commented-out session check |
| F3 | High | `src/server-actions/payment.ts:117-119` | `simulateMockPaymentAction` is reachable by any logged-in user (registration is open). It has no mock-mode server gate and no ownership check, and marks any order SUCCESS. Its action ID is in the client bundle (`src/hooks/useRazorpay.js:98`). This lets anyone register for paid events without paying. | session check only |
| F4 | High | `src/app/payment/confirm/page.jsx:114`, `src/server-actions/payment.ts:25` | Payment bypass code: in history `.env.local` @`2ecc4f2`, `PAYMENT_BYPASS_CODE` == `NEXT_PUBLIC_PAYMENT_BYPASS_CODE` (equality checked, value not printed). `NEXT_PUBLIC_*` is inlined into the browser bundle, so the server-side bypass secret ships to the client if prod uses the same setup. The client also falls back to a hard-coded code. | prod env **unverified** |
| F5 | Medium | `src/server-actions/auth.ts:51-53` | `registerAction` (public) grants SUPER_ADMIN/CLUB_ADMIN purely from the email string `superadmin@etamax.com` / `clubadmin@etamax.com`. If that account is ever deleted (e.g. by the old `/api/seed` wipe), whoever can receive mail at that address becomes super admin. Ownership of `etamax.com` is **unverified** (no network lookups were done). | |
| F6 | Medium | `src/middleware.ts:39-45,83` | Junk/invalid cookie silently treated as STUDENT (as the coordinator said). Currently defence-in-depth only, because the route handlers re-verify. It becomes exploitable for any future route that relies on middleware alone, which `/api/admin/seed` already does. Scheduled fix tomorrow. | |
| F7 | Medium | `src/app/api/admin/seed/route.ts:6-44` | No in-handler auth (middleware-only), so it depends on F1/F6. It is a state-changing GET, so a SameSite=Lax cookie is sent on top-level cross-site navigation (CSRF, low impact: it resets to the env password). It stores `ADMIN_PASSWORD` in plaintext as `generatedPassword` (line 28) and returns `String(error)` (line 43). | |
| F8 | Medium | `src/app/api/cron/cleanup/route.ts:14` | If `CRON_SECRET` is unset, the auth check is skipped entirely. It also accepts the secret as `?key=` query param (ends up in access logs). Impact is limited to cancelling >1h-old PENDING registrations. | |
| F9 | Medium (latent) | `src/server-actions/admin.ts:59,75` | `approvePaymentAction` / `rejectPaymentAction` have no auth at all. No page imports them (`grep` found no references), so Next probably does not register an action ID. **Unverified** whether they are reachable; they would become Critical once wired to a page. | |
| F10 | Low | `src/server-actions/registration.ts:432`, `party.ts:96` | `getRegistrationReceiptAction` / `getPartyDetails` have no session check (possible IDOR read). Not inspected in depth. | |
| F11 | Low | `src/app/api/register/route.js:6` | Mock endpoint logs the full request body (PII) to stdout. | |

Admin-gated API routes that verify the JWT in-handler (OK): `admin/events`, `admin/stats`, `club/events`,
`downloads/finance`, `auth/me`, `payments/*`. `webhooks/razorpay` checks the HMAC signature (non-constant-time compare, low).
`events`, `events/[id]`, `receipt` are public read-only.

## 3. Secrets in git history (values NOT shown)

Tools: `gitleaks git --redact --log-opts=--all` (7 hits) plus a manual inventory of env files across all commits
(key names only). All listed commits are on `origin/master` (GitHub `origin`), so they have been pushed.
Whether the GitHub repo is public is **unverified**.

| File | Commits (examples) | Kind of secret |
|---|---|---|
| `.env.local` | `2ecc4f2`, `a3183ea`, `33eabb2`, `e26827d`, `0c3d59e`, `161b665`, `d090537`, `9f77fad` ... (removed in `b39ae75`) | MongoDB Atlas URI with credentials; Razorpay **live** key id + key secret; Razorpay test key id (`9f77fad`); JWT secret; email account passwords (2 accounts); payment bypass code (server + NEXT_PUBLIC) |
| `src/.env` | `d090537`, `161b665`, `23b114e`, ... (removed in `b39ae75`) | JWT secret (different value), `ADMIN_EMAIL`/`ADMIN_PASSWORD`, Redis HTTP token, SMTP settings |
| `src/app/api/seed/route.ts` | added `77b1a9b`/`fb0521f`, present until `98c7ec5` | hard-coded seed user password |
| `src/app/api/create-super-user/route.ts` | added `137035d`, present until `98c7ec5` | hard-coded super-admin password |
| `scripts/seed-mongo.js` (still at HEAD) | lines 41, 68 | hard-coded passwords for `superadmin@etamax.com` / `clubadmin@etamax.com` |
| `scripts/create_admins.js`, `register_original.js`, `test_login.js`, `test_random_reg.js` (still at HEAD) | first `fa42720` | Supabase **publishable** key (public by design; Supabase appears unused now). Low |

The JWT secrets in history are not equal to the code fallback string (checked by comparison).

## 4. Actions the owner must take outside the code

1. **Rotate every secret in the table above**, not only the four already listed. Add to the list:
   `ADMIN_PASSWORD` (and the `ADMIN_EMAIL` account's password), the Upstash/Redis token, `PAYMENT_BYPASS_CODE`,
   both email account passwords (`EMAIL_PASS`, `EMAIL_PASS_2`), `CRON_SECRET`, and the Razorpay webhook secret if it was ever set.
   Rotating `JWT_SECRET` logs everyone out; that is expected.
2. **Production DB cleanup** (owner, by hand): delete or reset these accounts, unless they are known legitimate:
   `admin@etamax.com`, `tech@etamax.com`, `alice@student.com`, `super@etamax.com`; also review
   `superadmin@etamax.com` and `clubadmin@etamax.com` (seeded by `scripts/seed-mongo.js` with a password that is in git).
   Audit every user with role SUPER_ADMIN/CLUB_ADMIN against an allow-list. Check whether users/events
   were wiped at any point (Atlas logs, or a sudden drop in counts). Delete the test events `hackathon-2025` / `solo-singing` if present.
3. **Redeploy**: the routes stay live until the running build is replaced. Deployment is Docker
   (`scripts/deploy.sh` pulls `master` and runs `docker compose up -d --build`), so they stay reachable until the branch
   is merged to `master` **and** `deploy.sh` runs. If any Vercel deployments exist (`vercel.json`), their old
   immutable deployment URLs stay live too. Delete or protect them. Until the redeploy, consider blocking
   `/api/seed` and `/api/create-super-user` at the reverse proxy.
4. **History rewrite**: rotation is the real fix and is mandatory. A rewrite (`git filter-repo` over `.env.local`,
   `src/.env` and the two route files, then a force-push) only reduces future exposure. Forks, clones and caches keep the
   old objects, so do a rewrite only if the repo is public, and only after rotation. Ask GitHub support to purge cached views if it was public.
   This needs the owner's decision.
5. Check the Atlas network access list (avoid `0.0.0.0/0`) and the Razorpay dashboard for unexpected API usage or refunds during the exposure window.

## 5. Recommended code follow-ups (separate tasks)
- Remove the JWT fallback and fail closed when `JWT_SECRET` is missing (F1). Reject invalid tokens in middleware (F6).
- Add auth to `fix-orphans`, or delete it; require `CRON_SECRET` (fail closed) and drop the `?key=` param (F2, F8).
- Gate `simulateMockPaymentAction` server-side with an env flag that is off in production, and add an ownership check (F3).
- Remove `NEXT_PUBLIC_PAYMENT_BYPASS_CODE` and the hard-coded client fallback; validate the bypass server-side only (F4).
- Remove the email-based role assignment in `registerAction` (F5). Add in-handler auth and POST-only to `/api/admin/seed`, and stop storing plaintext passwords (F7, plus `generatedPassword` in general).
- Add auth to `admin.ts` approve/reject actions (F9). Remove the hard-coded passwords and Supabase scripts from `scripts/`.
