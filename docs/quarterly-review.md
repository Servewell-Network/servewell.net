# Quarterly Review

On January 1, April 1, July 1, and October 1, `.github/workflows/bible-upstream-update.yml` sends one email with two parts:

1. The Bible upstream update (see `bible/upstream/REVIEWING.md`).
2. A retrospective of the quarter that just ended, compared with the one before.

This repository is public, so the retrospective goes only into the email, never into a pull request, log, or uploaded report.

## What the retrospective covers

| Part | Questions it helps answer | Where the numbers come from |
|---|---|---|
| Needs attention | What should I look at first? | Anything below that passes a limit |
| How the site is used | Are more people coming? Which parts do they use? | Cloudflare, saved daily |
| People | How many accounts, and how many are active? | Counts from our database |
| Cost | What did Cloudflare charge? | Cloudflare billing |
| Storage and bandwidth | Are we close to a limit? | Cloudflare, compared with its free plan |
| Speed and errors | Are pages quick? Do requests fail? | Five pages loaded during the review; Cloudflare |
| Security and upkeep | Are there open security notices, and are any used in real attacks? What did we update? | `npm audit`, GitHub's notices, CISA's list of known attacks |

Questions to ask yourself while reading it: What surprised me? Did we fix security problems quickly enough? Is there a cost or limit to plan for? What one thing should change next quarter?

## How it works

Cloudflare keeps most numbers for only 31 days. So once a day, shortly after 02:00 UTC, the Worker saves the last 30 days' totals in the `RECOVERY_LOG` storage under `site-history` (`src/siteReview.ts`). A missed day is filled in the next time, except for the page views by part of the site, which Cloudflare gives only a day at a time.

The quarterly job asks the site for those totals at `/api/site-review`. That address answers only to a key and returns only totals, so GitHub never holds a password that could read accounts or contacts.

Comparisons start once there are saved numbers: the first full comparison with the quarter before is in the July 1, 2027 email. Account counts can be compared from the start.

## Setup, once

1. In Cloudflare: My Profile → API Tokens → Create Token → Create Custom Token. Permissions, all **Read**: Account → Account Analytics; Account → Billing; Zone → Zone; Zone → Analytics. Limit it to the servewell.net zone. Then save it, pasting the token when asked:

   ```sh
   npx wrangler secret put SITE_REVIEW_CF_TOKEN
   ```

2. Make a key and save it in both places:

   ```sh
   key=$(openssl rand -hex 32); printf %s "$key" | npx wrangler secret put SITE_REVIEW_KEY; printf %s "$key" | gh secret set SITE_REVIEW_KEY; unset key
   ```

3. Let the job send email. Each command asks for the value: the Resend API key, and the address that should get the email.

   ```sh
   gh secret set RESEND_API_KEY
   gh variable set UPSTREAM_REPORT_EMAIL
   ```

   A repository variable is visible to people who can edit this repository.

4. In GitHub: Settings → Actions → General → allow GitHub Actions to create pull requests. Without this, the job fails when there are Bible changes to propose.

To try it any time: `gh workflow run bible-upstream-update.yml -f dry_run=true`. It sends the email without opening a pull request.
