# Plan: purge `.env` files from git history

Status: **written, not run.** The history rewrite and any force push are for Allen to do.
No secret values appear here. Variable and file names only.

## What is in history

`.env.local` (from `2b6f5cb`, 2026-01-15) and `src/.env` (from `d090537`, 2026-01-26) were committed until their
removal in `b39ae75` (2026-06-23). Commits in that range still carry them.

| Commit | What it has |
|---|---|
| `b39ae75` | Deletes `.env.local`, `src/.env`, `env-example.txt`, `env_report.json`, `sendMail.js`; adds `.env.example`. The deleted content is still readable from its parent. |
| `f24ece5` | Its diff touches **no** `.env` file (it added the admin password page and export). Its tree does contain `.env.local`, `src/.env`, `env-example.txt`, `env_report.json`, `sendMail.js`. |

Variable names in the last historical versions:

- `.env.local`: `MONGODB_URI`, `JWT_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `EMAIL_USER`, `EMAIL_PASS`,
  `EMAIL_USER_2`, `EMAIL_PASS_2`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `CRON_SECRET`,
  `PAYMENT_BYPASS_CODE`, `NEXTAUTH_URL`, `NEXT_PUBLIC_*`
- `src/.env`: `MONGODB_URI`, `JWT_SECRET`, `NEXTAUTH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `RAZORPAY_KEY_ID`,
  `RAZORPAY_KEY_SECRET`, `EMAIL_HOST`, `EMAIL_USER`, `EMAIL_PASS`, `REDIS_HTTP_TOKEN` and non-secret settings

`env-example.txt`, `env_report.json` (short status strings) and `sendMail.js` (reads `process.env`) showed no
secrets in this check.

The lists above come from the **last** versions. History holds several distinct values for some credentials
(counted across all versions of both files; "placeholder" means the text looks like a template value):

| Variable | Distinct values | Note |
|---|---|---|
| `EMAIL_PASS` | 3 | plus 1 for `EMAIL_PASS_2`: 4 mail passwords |
| `RAZORPAY_KEY_SECRET` | 4 | 2 look like placeholders; key IDs likewise |
| `MONGODB_URI` | 3 | 1 Atlas URI with credentials, 2 local URIs without |
| `JWT_SECRET` | 2 | both read like defaults, but may have signed real sessions |
| payment bypass code | 2 | public and server variable names together |
| `ADMIN_PASSWORD`, `REDIS_HTTP_TOKEN` | 1 each | |
| `CRON_SECRET`, `UPSTASH_REDIS_REST_TOKEN`, `NEXTAUTH_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | 1 each | placeholder-like | Separately, four Supabase scripts (added at the repo root in `fa42720`, still tracked under
`scripts/`) hard-code a Supabase **publishable** key. Disable that key or project if unused; this plan does not
remove those files.

## 1. Rotate first (before any rewrite)

A rewrite does not revoke anything. **Every value ever committed must be revoked, not only the latest one:**
delete every Razorpay key pair and mail app password ever issued for the project, and change every database user
password that appeared. Treat all of them as compromised, in this order:

1. MongoDB user password in `MONGODB_URI` (full user data, including legacy plain-text passwords). Review Atlas
   network access and access logs.
2. `JWT_SECRET` and `NEXTAUTH_SECRET` (forged admin sessions). All users must log in again.
3. `RAZORPAY_KEY_SECRET` with its key ID; set a fresh `RAZORPAY_WEBHOOK_SECRET`.
4. Email app passwords: `EMAIL_PASS`, `EMAIL_PASS_2`.
5. `ADMIN_PASSWORD`: change it on every admin account that used it.
6. `UPSTASH_REDIS_REST_TOKEN`, `REDIS_HTTP_TOKEN`.
7. `CRON_SECRET` (at least one historical value equals the example placeholder) and `PAYMENT_BYPASS_CODE`.

Then run the `generatedPassword` migration (`scripts/migrations/`, `-- --apply` to write), and reset student passwords: they sat in plain
text in a database whose URI was in the repository.

## 2. Prepare

- Merge or push every branch that must survive. Anything only in an old clone will need re-applying by hand.
- Tell collaborators to stop pushing. Pause auto-deploys. Note forks (repository Insights, Forks).
- Install `git-filter-repo` 2.47 or newer (not installed on the machine where this was written).
- Keep a private backup. It contains the secrets; delete it once the result is verified.

```sh
git clone --mirror <repo-url> etamax-backup.git
git clone --mirror <repo-url> etamax-purge.git   # fresh mirror; never your working copy
```

## 3. Rewrite

```sh
cd etamax-purge.git
git filter-repo --sensitive-data-removal --invert-paths \
  --path .env --path .env.local --path src/.env
```

`.env.example` and `.env.production.example` are kept. Save the output and the `filter-repo/` directory
(`commit-map`, `changed-refs`, first changed commit): GitHub Support asks for them.

## 4. Verify (before pushing)

```sh
git log --all --oneline -- .env .env.local src/.env                  # must print nothing
git log --all --format= --name-only | grep -E '(^|/)\.env' | sort -u # only the two example files
gitleaks git --redact --log-opts=--all .                             # review each remaining hit
grep -E '^(b39ae75|f24ece5)' filter-repo/commit-map                  # both mapped to new hashes
```

gitleaks is expected to still report the Supabase publishable keys (`fa42720` descendants).
Gitleaks can miss connection strings, so also search for the old values without printing them
(run inside `etamax-purge.git`; prints variable names only):

```sh
for file in .env.local src/.env; do
  for rev in $(git -C ../etamax-backup.git log --all --format=%h -- "$file"); do
    git -C ../etamax-backup.git show "$rev:$file" 2>/dev/null |
      grep -E '^[A-Z0-9_]*(SECRET|TOKEN|PASS|URI|CODE)[A-Z0-9_]*='
  done
done | sort -u |
while IFS='=' read -r name value; do
  value=$(printf '%s' "$value" | tr -d "\"'\r")
  [ ${#value} -ge 8 ] && [ -n "$(git log --all --format=%h -S"$value")" ] && echo "still present: $name"
done
```

This checks every committed version. A hit can be a placeholder that also appears in an example file; check each.

## 5. Force push (Allen only)

Allow force pushes on protected branches for this step, then restore the protection.

```sh
git remote add origin <repo-url>      # filter-repo removes it; skip if still present
git push --force --mirror origin
```

`--mirror` makes the remote match this clone, including deleting refs that are not in it. Errors for
`refs/pull/*` are expected: GitHub makes those read-only. Any other rejected ref must be fixed and pushed again.

## 6. Collaborators and deployments

- Delete every old clone and worktree and clone again. Do **not** pull or merge from an old clone; that brings the
  old history back.
- Unpushed work: export with `git format-patch` from the old clone and apply to the new one.
- Redeploy from the new history. Commit hashes cited in `docs/` change; use `commit-map` to update them.

## 7. GitHub caveats and support request

- Old commits can stay reachable by hash, through cached views, through `refs/pull/*` of past pull requests, and in
  forks. A force push does not remove them.
- Open a GitHub Support ticket asking to remove cached views and affected pull request refs and to run garbage
  collection. Include the owner and repository name, the number of affected pull requests
  (`grep -c '^refs/pull/.*/head$' filter-repo/changed-refs`), the first changed commit from the filter-repo output,
  and any orphaned LFS objects it reported.
- GitHub may decline where rotating the credential already removes the risk, and cannot clean other people's
  forks or clones. This is why step 1 comes first.
- Check the current GitHub article "Removing sensitive data from a repository" before running this.
