# SpendLens

SpendLens is a Sandbox-first personal finance web app that brings bank and
credit-card accounts into one monthly view. It includes a unified transaction
feed, deterministic spending analysis, category corrections, and a constrained
AI financial assistant.

## Included in the MVP

- Responsive overview, transaction, account, assistant, and settings views
- Email and password accounts through Supabase Auth, with email confirmation and
  password reset
- Supabase Postgres storage with user-scoped records
- Plaid Link, public-token exchange, encrypted access-token storage, and
  incremental `/transactions/sync`
- A credential-free simulated connection flow for local development
- Deterministic monthly income, spending, cash-flow, category, and merchant
  calculations
- A Vercel AI SDK `ToolLoopAgent` restricted to read-only financial tools
- An offline deterministic assistant fallback when no AI key is configured
- Category override persistence, manual synchronization, and disconnection
- Shared expenses: totals and budgets count only your share, and what you covered
  for others is shown separately
- Expenses someone else paid for you: your share counts in totals and budgets, with
  who paid noted. Bank balances are left alone

## Local setup

Requirements: Node.js 22.13 or newer and pnpm 11.

```bash
pnpm install
cp .env.example .env.local
```

Set up Supabase as described below, then run `pnpm dev`.

Open `http://localhost:3000` and create an account. New accounts start empty and
are asked to connect a bank. No bank credentials are required in test mode: pick
"Sample accounts" for made-up balances and transactions.

To use Plaid Link, add Sandbox credentials and a random token-encryption key to
`.env.local`. To enable model-generated answers, add an AI Gateway key. Secret
values must stay server-side and must never use a `NEXT_PUBLIC_` prefix.

Plaid's standard Sandbox test credentials are entered inside Plaid Link; they
are not stored in this repository.

## Setting up Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run each file in `supabase/migrations` once, oldest first.
3. From **Project Settings > API Keys**, copy the project URL and a **secret**
   key (`sb_secret_...`) into `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in
   `.env.local`. Never use a `NEXT_PUBLIC_` prefix or commit them.
4. In **Authentication > URL Configuration**, set the Site URL to the address
   people will use, and allow these redirect URLs:
   - `http://localhost:3000/auth/confirm**`
   - `http://localhost:3100/auth/confirm**`
   - `https://<your site>/auth/confirm**`

Before other people sign up:

- Connect an email provider under **Authentication > Emails > SMTP Settings**.
  Supabase's built-in email is for testing and sends 2 emails an hour.
- Turn on **IP address forwarding** in **Authentication > Rate Limits**. Without
  it, all visitors share one limit on sign-in attempts.
- Email links only work in the browser that asked for them. To let them work
  anywhere, change the link in these email templates:
  - Confirm sign up:
    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
  - Reset password:
    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`

The app talks to Supabase over HTTPS, so the host does not need a direct Postgres
connection.

## Deploying to Vercel

1. Run `vercel login`, then `vercel link` in this folder.
2. Add `SUPABASE_URL` and `SUPABASE_SECRET_KEY` to the project's **Production**
   environment variables, and mark the key as sensitive. Without a `PLAID_ENV`,
   the site uses simulated banks.
3. Run `vercel deploy --prod`.
4. In Supabase, set the Site URL to the live address and allow
   `https://<your site>/auth/confirm**` as a redirect URL.

## Connecting real banks

SpendLens only offers simulated banks until `PLAID_ENV` is `production`. In that mode it
never shows demo data, and any demo accounts and leftover Sandbox connections
for the signed-in user are removed.

1. Create a Plaid account. The free Trial plan covers Canadian banks and allows
   10 connections in total; removing one does not free its slot.
2. In your host's secret settings, not in a file you commit, set:
   - `PLAID_ENV=production`
   - `PLAID_CLIENT_ID` and the **production** `PLAID_SECRET`
   - `TOKEN_ENCRYPTION_KEY`, a random value of at least 24 characters, for
     example from `openssl rand -base64 32`. Keep a copy: without it, saved
     connections cannot be read and each bank has to be connected again.
3. Deploy, open the app and choose **Connect**.

**Before using real data:** anyone who can open the site can create an account,
though each account only sees its own data. Turn off new sign-ups in Supabase if
the site is only for you.

Good to know:

- Connected banks update when the app is opened, at most every six hours, or
  with **Sync all**. There is no webhook, so nothing updates while it is closed.
- Older history can take a few minutes to arrive after connecting.
- Totals add balances together as they are, so USD accounts are not converted.
- Ask SpendLens is turned off everywhere, including local development. It and its
  AI switch are hidden, and `/api/ai/ask` returns 404 (see `lib/features.ts`).
- If you turn it on with `AI_GATEWAY_API_KEY` set, it can send balances and
  transactions to the model unless the AI switch in Settings is off.

## Quality checks

```bash
pnpm exec tsc --noEmit
pnpm lint
pnpm test
```

`pnpm test` creates a production build before running the application contract
tests.

## Data and security

- Every finance API route derives the current user from their session,
  server-side.
- Supabase Auth handles passwords and sessions. Session cookies cannot be read by
  scripts in the page, and signing out ends the session at Supabase.
- Only the server can reach the tables. Row Level Security is on with no public
  policies, so a publishable key gives no access to them.
- Plaid access tokens are encrypted with AES-GCM before they are stored.
- Synchronization cursors advance only after all transaction pages succeed.
- AI tools receive scoped account and transaction data, never Plaid tokens or
  bank credentials.
- The app is read-only: it cannot initiate payments or transfers.
- By default all data is simulated and should not be treated as real.

See the [MVP development plan](./MVP_PLAN.md) for product scope, architecture,
calculation rules, and production-readiness work.
