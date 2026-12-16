# ServeWell.Net

[ServeWell.Net](https://ServeWell.Net) is a Cloudflare Workers site focused on Bible reading, comparative views, and tools that help people serve others well.

Most product details now live on the website itself:

- [/features](https://ServeWell.Net/features) for currently available capabilities
- [/whats-next](https://ServeWell.Net/whats-next) for roadmap items and direction
- [/about](https://ServeWell.Net/about) for mission and contribution context

## Project Guidance

- For architecture/modularity principles and coding guardrails, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Local Development

Requirements:

- Node.js 22+
- npm

Install dependencies:

```bash
npm install
```

Run locally (Wrangler):

```bash
npm run dev
```

Useful commands:

- `npm run deploy` deploy Worker + assets
- `npm run cf-typegen` regenerate Cloudflare types
- `npm run test` run tests
- `npm run build:servewell-app-shell` bundle browser app shell

## Auth Setup (Magic Links)

Implemented auth endpoints:

- `POST /api/auth/request-link`
- `GET /auth/verify?token=...`
- `POST /api/auth/consume`
- `POST /api/auth/logout`
- `GET /api/auth/me`

Required auth config:

- `AUTH_DB` as a D1 database binding
- `AUTH_FROM_EMAIL` as a Wrangler `vars` value
- `RESEND_API_KEY` as a Wrangler secret

Optional:

- `AUTH_ORIGIN` as a Wrangler `vars` value when you want magic links to use an explicit canonical origin
- `AUTH_DEVELOPER_EMAILS` as a Wrangler secret or var (comma/space-separated emails) for granting `developer` role at sign-in without hardcoding personal emails in source control
- `AUTH_MODERATOR_EMAILS` as a Wrangler secret or var (comma/space-separated emails) for granting `moderator` role at sign-in without hardcoding moderation access in source control

Local development (recommended):

- Put local-only auth values in `.dev.vars` (already gitignored) so personal email lists are never committed.
- Use `.dev.vars.example` as the template and keep real addresses only in your untracked `.dev.vars` file.

Notes:

- Magic link tokens are single-use and expire in 15 minutes.
- Sessions use secure cookies with 30-day idle timeout and 90-day absolute lifetime.
- On localhost, if email settings are missing, the API returns a `dev_magic_link` for testing.

Suggested Cloudflare setup:

```bash
npx wrangler d1 create servewell-auth
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put AUTH_DEVELOPER_EMAILS
npx wrangler secret put AUTH_MODERATOR_EMAILS
```

Then update `wrangler.jsonc` with the returned D1 `database_id`, and add these vars:

```jsonc
"vars": {
	"AUTH_FROM_EMAIL": "noreply@example.com",
	"AUTH_ORIGIN": "https://servewell.net"
}
```

Finally redeploy:

```bash
npx wrangler deploy
```

## Content Generation Scripts

This repository includes phased data-processing scripts used to generate chapter pages and related assets.

- `npm run p2-3` regenerates chapter HTML into `public/-/`
- `npm run p1a-2`, `npm run p1b-2`, and related review scripts support earlier data phases

## Source Data and Attribution

ServeWell.Net uses and derives from generous upstream Bible data/resources, including:

- STEPBible data: https://github.com/STEPBible/STEPBible-Data
- UBS dictionaries (`bible/definitions/`, licensed CC BY-SA 4.0): https://github.com/ubsicap/ubs-open-license
- Berean Standard Bible resources: https://berean.bible/

Please preserve and extend attribution where required when updating data workflows.

