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

## Local setup

Requirements: Node.js 22.13 or newer and pnpm 11.

```bash
pnpm install
cp .env.example .env.local
```

Set up Supabase as described below, then run `pnpm dev`.

Open `http://localhost:3000` and create an account. No bank credentials are
required for the default demo. Select RBC or Scotiabank in the connection dialog to persist
a simulated account.

To use Plaid Link, add Sandbox credentials and a random token-encryption key to
`.env.local`. To enable model-generated answers, add an AI Gateway key. Secret
values must stay server-side and must never use a `NEXT_PUBLIC_` prefix.

Plaid's standard Sandbox test credentials are entered inside Plaid Link; they
are not stored in this repository.

## Quality checks

```bash
pnpm exec tsc --noEmit
pnpm lint
pnpm test
```

`pnpm test` creates a production build before running the application contract
tests.

## Data and security

- Every API route derives the current user server-side.
- Plaid access tokens are encrypted with AES-GCM before D1 storage.
- Synchronization cursors advance only after all transaction pages succeed.
- AI tools receive scoped account and transaction data, never Plaid tokens or
  bank credentials.
- The app is read-only: it cannot initiate payments or transfers.
- Sandbox data is simulated and should not be treated as real financial data.

See the [MVP development plan](./MVP_PLAN.md) for product scope, architecture,
calculation rules, and production-readiness work.
