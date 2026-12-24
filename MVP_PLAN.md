# SpendLens MVP Development Plan

## 1. Goal

Build a secure, read-only personal finance web application that lets a user:

- create a SpendLens account;
- connect multiple simulated financial institutions through Plaid Sandbox;
- see bank and credit-card accounts in one place;
- browse and filter a unified transaction history;
- understand monthly income, spending, and category trends;
- correct transaction categories; and
- ask AI-powered questions about their finances.

The MVP validates the product experience with simulated data. Connecting real
bank accounts and completing Plaid production approval are separate launch
activities.

## 2. MVP boundaries

### Included

- Email and password sign-in through Supabase Auth
- Plaid Link in Sandbox mode
- Multiple connected Plaid Items per user
- Depository and credit-card accounts
- Account balances reported by Plaid
- Incremental transaction synchronization
- Unified transaction list with search and filters
- Monthly income, spending, and net cash-flow summaries
- Spending by category and spending-over-time charts
- User-defined category corrections
- AI-generated monthly insights
- A constrained "Ask SpendLens" experience
- Connection health, last-synced state, and institution disconnection
- Responsive desktop and mobile layouts

### Excluded from the MVP

- Real production bank connections
- Money movement, payments, or transfers
- Investment accounts
- Shared or household accounts
- Native mobile applications
- Budgets and savings goals
- Credit scoring or lending recommendations
- Tax, legal, or investment advice
- Automatic financial decisions
- A general-purpose autonomous financial agent

## 3. Technical stack

| Area | Choice |
| --- | --- |
| Web application | Next.js and TypeScript |
| Styling | Responsive CSS design system |
| Database | Supabase Postgres |
| Data access | Supabase server client |
| Authentication | Supabase Auth with email and password |
| Bank data | Plaid Node SDK and Plaid Link |
| AI integration | Vercel AI SDK with a server-side model provider |
| Validation | Zod |
| Charts | Recharts |
| Unit/integration tests | Node test runner and route smoke tests |
| Browser checks | Local app preview |
| Deployment | OpenAI Sites |

The AI provider should remain configurable. Model calls must be made from the
server; provider credentials must never be exposed to the browser.

## 4. High-level architecture

```mermaid
flowchart LR
    User["SpendLens user"] --> Web["Next.js web app"]
    Web --> Auth["Authentication"]
    Web --> API["Authenticated server routes"]
    API --> Plaid["Plaid Sandbox"]
    API --> DB["Supabase Postgres"]
    Plaid --> Webhook["Plaid webhook endpoint"]
    Webhook --> Sync["Transaction sync service"]
    Sync --> DB
    API --> AITools["Constrained financial tools"]
    AITools --> DB
    AITools --> Model["AI model provider"]
    Model --> Web
```

Plaid access tokens are encrypted and stored only on the server. The AI model
receives the smallest amount of data necessary to answer a question and never
receives Plaid credentials or access tokens.

## 5. Core data model

### User

- Application identity and profile
- Display currency and timezone
- Onboarding state

### PlaidItem

- Owner
- Plaid Item identifier
- Institution metadata
- Encrypted access token
- Transaction sync cursor
- Connection and error state
- Last successful sync time

### Account

- Owner and Plaid Item
- Plaid account identifier
- Name, mask, type, and subtype
- Current and available balance
- Currency
- Active/hidden state

### Transaction

- Owner and account
- Plaid transaction identifier
- Pending transaction relationship
- Authorized and posted dates
- Merchant and original description
- Amount and currency
- Plaid category
- Effective user category
- Pending, removed, and transfer flags

### CategoryOverride

- User and transaction
- Selected category
- Optional normalized merchant rule
- Created and updated timestamps

### AIInsight

- User and reporting month
- Input summary version
- Structured insight payload
- Model/provider metadata
- Generation status and timestamps

### AIUsage

- User
- Feature name
- Request identifier
- Model/provider
- Token or usage counts where available
- Estimated cost and status

Raw prompts and full transaction payloads should not be stored by default.

## 6. Plaid Sandbox integration

Implement these server-side operations:

1. Create a Link token for the authenticated user.
2. Open Plaid Link in Sandbox mode.
3. Exchange the temporary public token on the server.
4. Encrypt and store the resulting access token.
5. Import the Item's accounts.
6. Synchronize transactions with `/transactions/sync`.
7. Persist the sync cursor only after all pages succeed.
8. Process added, modified, and removed transactions idempotently.
9. Receive and verify Plaid webhooks.
10. Allow the user to disconnect an Item with `/item/remove`.
11. Remove or anonymize associated local data according to the deletion policy.

Sandbox test scenarios must cover:

- a successful connection;
- multiple accounts under one institution;
- two institutions connected to one user;
- pending transactions becoming posted;
- modified and removed transactions;
- expired-login and institution-error states;
- pagination during synchronization; and
- repeated webhook delivery.

## 7. Financial calculation rules

All dashboard totals must be calculated in application code or deterministic
database queries, not by the AI model.

- Normalize Plaid's amount direction into explicit inflow and outflow values.
- Exclude pending transactions from settled totals by default.
- Avoid counting a pending and posted version of the same purchase twice.
- Identify internal transfers and credit-card payments so they do not inflate
  spending or income.
- Treat refunds as offsets to spending.
- Preserve the original Plaid category when a user applies an override.
- Scope all calculations to the user's timezone and selected calendar month.
- Do not combine different currencies without an explicit conversion policy.

## 8. AI scope and safety

### AI feature 1: Monthly insights

Generate a small structured set of observations based on deterministic monthly
metrics, for example:

- largest category changes;
- unusually large purchases;
- top merchants;
- recurring-looking spending patterns; and
- changes in income or net cash flow.

Each insight must include the figures used to produce it so the UI can show
supporting evidence. Insights should be presented as informational observations,
not financial advice.

### AI feature 2: Ask SpendLens

The model may answer questions only by calling authenticated, user-scoped tools:

- `getMonthlySummary`
- `compareMonths`
- `getCategoryBreakdown`
- `getTopMerchants`
- `findTransactions`
- `getAccountSummary`

The model must not:

- generate or execute arbitrary SQL;
- access another user's data;
- receive Plaid access tokens or full account numbers;
- initiate payments or alter financial data;
- make claims unsupported by tool results; or
- present tax, legal, investment, or lending advice as authoritative.

### AI feature 3: Category suggestions

Use Plaid's category as the default. AI may suggest a category when merchant
information is ambiguous, but the user remains in control. User corrections
should be stored as deterministic overrides and can later inform merchant rules.

### AI cost and privacy controls

- Apply per-user request limits.
- Set maximum model input and output sizes.
- Prefer aggregated summaries over raw transaction histories.
- Redact account identifiers and unnecessary personal information.
- Track feature-level usage and estimated cost.
- Cache monthly insights until underlying transactions change.
- Provide a clear notice that AI output can be incomplete or incorrect.
- Add a user setting to disable AI processing.

## 9. User experience

### Onboarding

1. User creates an account.
2. SpendLens explains that Sandbox uses simulated financial data.
3. User connects a Plaid test institution.
4. SpendLens imports and categorizes transactions.
5. User lands on the populated monthly dashboard.

### Dashboard

- Month selector
- Total spending, total income, and net cash flow
- Account balance overview
- Spending-by-category chart
- Spending trend chart
- AI-generated monthly observations
- Recent transactions
- Last synchronized status

### Transactions

- Unified list across all accounts
- Search by merchant or description
- Month, institution, account, category, and status filters
- Pending and transfer indicators
- Transaction details
- Category correction

### Ask SpendLens

- Chat-style question input
- Suggested starter questions
- Streaming answer state
- Supporting figures and referenced transactions
- Clear error, limit, and insufficient-data states

### Settings

- Connected institutions
- Connection health
- Refresh and reconnect actions
- Disconnect and delete actions
- AI processing preference

## 10. Delivery milestones

### Milestone 1: Foundation — 2 days

- Initialize the application and development tooling.
- Add authentication and protected routes.
- Configure PostgreSQL, ORM, and migrations.
- Build the application shell and navigation.
- Add environment validation.

**Exit criteria:** A user can register, sign in, and reach an empty authenticated
dashboard.

### Milestone 2: Plaid connection — 3 days

- Configure Plaid Sandbox.
- Implement Link-token creation and Plaid Link.
- Exchange and securely store access tokens.
- Import Items and accounts.
- Add connected-institution settings.

**Exit criteria:** A user can connect two Sandbox institutions and see all
associated accounts.

### Milestone 3: Reliable transaction sync — 3 days

- Implement cursor-based transaction synchronization.
- Process added, modified, and removed records.
- Add webhook handling and idempotency.
- Add sync status and recoverable errors.
- Test pending-to-posted transitions and pagination.

**Exit criteria:** Repeated synchronization produces a correct transaction set
without duplicates.

### Milestone 4: Transactions and dashboard — 4 days

- Build the unified transaction list and filters.
- Add category overrides.
- Implement deterministic monthly calculations.
- Detect likely transfers and credit-card payments.
- Build summary cards and charts.

**Exit criteria:** Dashboard totals reconcile with the underlying filtered
transactions for at least two test months.

### Milestone 5: AI features — 4 days

- Create the server-side AI service.
- Implement constrained financial tools and schemas.
- Generate evidence-backed monthly insights.
- Build the Ask SpendLens interface.
- Add category suggestions.
- Add limits, caching, usage tracking, and AI preferences.

**Exit criteria:** AI answers supported questions using only user-scoped tool
results, and monthly insights cite the figures behind each observation.

### Milestone 6: Security, quality, and staging — 3 days

- Encrypt Plaid tokens.
- Verify ownership in every server operation.
- Verify webhook authenticity.
- Remove sensitive logging.
- Add unit, integration, and browser tests.
- Test responsive layouts and accessibility.
- Deploy a Sandbox-only staging environment.

**Exit criteria:** The full acceptance checklist passes in staging.

Estimated implementation time for one developer: **19 working days**, with a
reasonable delivery range of **3–4 weeks**.

## 11. Testing strategy

### Unit tests

- Amount direction and monthly aggregation
- Refund handling
- Transfer and credit-card payment detection
- Category override precedence
- Timezone month boundaries
- AI tool input validation and user scoping

### Integration tests

- Plaid public-token exchange
- Account import
- Transaction sync pagination
- Added, modified, and removed transaction handling
- Sync idempotency
- Webhook retry handling
- Item disconnection and local deletion

### Browser tests

- Registration and sign-in
- First institution connection
- Second institution connection
- Dashboard rendering
- Transaction filtering and category correction
- Ask SpendLens question and answer
- Institution disconnection
- User data isolation

### AI evaluations

Use fixed transaction fixtures to verify:

- numerical claims match deterministic tool results;
- unsupported questions are declined appropriately;
- one user cannot request another user's information;
- prompt injection inside merchant descriptions is ignored;
- responses do not claim to provide professional financial advice; and
- output remains useful when transaction data is sparse.

## 12. MVP acceptance checklist

The MVP is complete when:

- [ ] A user can register, sign in, and sign out.
- [ ] A user can connect at least two Plaid Sandbox institutions.
- [ ] All accounts appear in a consolidated account overview.
- [ ] Transaction sync is incremental and idempotent.
- [ ] Pending, modified, and removed transactions are handled correctly.
- [ ] Monthly totals reconcile with the transaction list.
- [ ] Transfers and credit-card payments do not inflate spending.
- [ ] Category corrections persist after synchronization.
- [ ] AI monthly insights include supporting figures.
- [ ] Ask SpendLens uses constrained, user-scoped tools.
- [ ] AI usage is rate-limited, cached, and measurable.
- [ ] Plaid and AI credentials never reach the browser.
- [ ] Plaid access tokens are encrypted at rest.
- [ ] Users cannot access each other's records.
- [ ] Disconnecting an institution removes its Plaid Item and local data.
- [ ] Core workflows pass on desktop and mobile.
- [ ] Staging is clearly marked as using simulated Sandbox data.

## 13. Production follow-up

Moving from the Sandbox MVP to a public release requires a separate readiness
phase:

- Apply for Plaid Production access and obtain exact pricing.
- Replace Sandbox configuration with environment-controlled Production settings.
- Complete institution and OAuth requirements applicable to the launch market.
- Publish privacy, consent, retention, and deletion policies.
- Complete a focused security review and incident-response plan.
- Add monitoring, backups, audit logs, and support procedures.
- Test real institution behavior with Plaid's Trial plan.
- Establish subscription pricing and AI/Plaid usage budgets.
- Obtain legal and privacy advice appropriate to the operating jurisdictions.
