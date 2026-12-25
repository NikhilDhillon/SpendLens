import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const projectRoot = new URL("../", import.meta.url);

async function readProjectFile(path) {
  return readFile(new URL(path, projectRoot), "utf8");
}

test("defines the complete SpendLens dashboard experience", async () => {
  const [layout, dashboard, demoData] = await Promise.all([
    readProjectFile("app/layout.tsx"),
    readProjectFile("app/spendlens-app.tsx"),
    readProjectFile("lib/demo-data.ts"),
  ]);

  assert.match(layout, /SpendLens — See your money clearly/);
  assert.match(dashboard, /Good morning/);
  assert.match(dashboard, /Spent this month/);
  assert.doesNotMatch(dashboard, /Left after spending/);
  assert.match(dashboard, /Where your money went/);
  assert.match(dashboard, /Every spending category from this month/);
  assert.doesNotMatch(dashboard, /categories\.slice\(0, 4\)/);
  assert.match(dashboard, /All activity/);
  assert.match(dashboard, /SpendLens insight/);
  assert.match(dashboard, /Sandbox protected/);
  assert.match(dashboard, /Ask your money a question/);
  assert.match(demoData, /TD Canada Trust/);
  assert.match(demoData, /EQ Bank/);
});

test("keeps financial credentials out of browser code", async () => {
  const dashboard = await readProjectFile("app/spendlens-app.tsx");

  assert.doesNotMatch(
    dashboard,
    /PLAID_SECRET|PLAID_CLIENT_ID|access_token|TOKEN_ENCRYPTION_KEY/,
  );
  assert.doesNotMatch(dashboard, /user_good|pass_good/);
});

test("keeps accounts and data behind Supabase sign-in", async () => {
  const [page, auth, authClient, signOut, db, schema, dashboard] =
    await Promise.all([
      readProjectFile("app/page.tsx"),
      readProjectFile("lib/auth.ts"),
      readProjectFile("lib/supabase-auth.ts"),
      readProjectFile("app/api/auth/sign-out/route.ts"),
      readProjectFile("db/index.ts"),
      readProjectFile("supabase/migrations/20261223000000_initial.sql"),
      readProjectFile("app/spendlens-app.tsx"),
    ]);

  assert.match(page, /if \(!user\) redirect\("\/sign-in"\)/);
  // Nobody is signed in by default, or by a header a visitor could send.
  assert.doesNotMatch(auth, /demo@|NODE_ENV|oai-authenticated/);
  assert.match(auth, /auth\.getUser\(\)/);
  assert.match(authClient, /httpOnly: true/);
  assert.match(signOut, /auth\.signOut/);
  assert.match(db, /env\.SUPABASE_SECRET_KEY/);
  assert.match(dashboard, /fetch\("\/api\/auth\/sign-out"/);

  const tables = [...schema.matchAll(/create table public\.(\w+)/g)];
  assert.ok(tables.length > 0);
  for (const [, table] of tables) {
    assert.ok(
      schema.includes(`alter table public.${table} enable row level security`),
      `${table} needs Row Level Security`,
    );
  }
  assert.doesNotMatch(schema, /create policy|to (anon|authenticated)/);
});

test("keeps the Supabase secret key out of browser code", async () => {
  const dist = new URL(".next/static/", projectRoot);
  const files = (await readdir(dist, { recursive: true })).filter((file) =>
    file.endsWith(".js"),
  );
  for (const file of files) {
    const code = await readFile(new URL(file, dist), "utf8");
    assert.doesNotMatch(code, /SUPABASE_SECRET_KEY|sb_secret_/, file);
  }
});

test("shows every spending category and groups unknown expenses as Misc", async () => {
  const [dashboard, finance, plaid, demoData] = await Promise.all([
    readProjectFile("app/spendlens-app.tsx"),
    readProjectFile("lib/finance.ts"),
    readProjectFile("lib/plaid.ts"),
    readProjectFile("lib/demo-data.ts"),
  ]);

  assert.match(dashboard, /categories\.map/);
  assert.doesNotMatch(dashboard, /categories\.slice\(0, 4\)/);
  // Filters list the categories in use, not every category there is.
  assert.match(dashboard, /categories=\{usedCategories\}/);
  assert.match(dashboard, /onCategorySelect/);
  assert.match(dashboard, /setSelectedOverviewCategory/);
  assert.match(dashboard, /category-focus-view/);
  assert.match(dashboard, /startViewTransition/);
  assert.match(dashboard, /Back to all categories/);
  assert.doesNotMatch(dashboard, /navigate\("transactions"\)/);
  assert.match(finance, /export function normalizeSpendingCategory/);
  assert.match(finance, /: "Misc"/);
  assert.match(plaid, /return "Misc"/);
  assert.match(demoData, /Misc: "#8a94a6"/);
});

test("implements secure Plaid and constrained AI server flows", async () => {
  const [exchangeRoute, syncService, tokenCrypto, agent, aiRoute] =
    await Promise.all([
      readProjectFile("app/api/plaid/exchange/route.ts"),
      readProjectFile("lib/plaid-sync.ts"),
      readProjectFile("lib/token-crypto.ts"),
      readProjectFile("lib/spendlens-agent.ts"),
      readProjectFile("app/api/ai/ask/route.ts"),
    ]);

  assert.match(exchangeRoute, /itemPublicTokenExchange/);
  assert.match(exchangeRoute, /encryptToken/);
  assert.match(syncService, /transactionsSync/);
  assert.match(syncService, /next_cursor/);
  assert.match(syncService, /rpc\("save_plaid_sync"/);
  assert.match(tokenCrypto, /AES-GCM/);
  assert.match(agent, /ToolLoopAgent/);
  assert.match(agent, /getMonthlySummary/);
  assert.match(agent, /findTransactions/);
  assert.match(aiRoute, /requireApiUser/);
  assert.doesNotMatch(agent, /accessTokenEncrypted|PLAID_SECRET/);
});

test("saves the AI switch and checks it before calling the model", async () => {
  const [dashboard, settingsRoute, aiRoute] = await Promise.all([
    readProjectFile("app/spendlens-app.tsx"),
    readProjectFile("app/api/settings/route.ts"),
    readProjectFile("app/api/ai/ask/route.ts"),
  ]);

  assert.match(dashboard, /fetch\("\/api\/settings"/);
  assert.match(settingsRoute, /requireApiUser/);
  assert.match(settingsRoute, /\.eq\("id", user\.id\)/);
  const gate = aiRoute.indexOf("if (!aiEnabled ||");
  assert.ok(gate > 0);
  assert.ok(gate < aiRoute.indexOf("createSpendLensAgent({"));
});

test("keeps Ask SpendLens out of the production build", async () => {
  const dist = new URL(".next/static/", projectRoot);
  const files = (await readdir(dist, { recursive: true })).filter((file) =>
    file.endsWith(".js"),
  );
  const bundle = (
    await Promise.all(files.map((file) => readFile(new URL(file, dist), "utf8")))
  ).join("\n");

  assert.match(bundle, /Where your money went/);
  assert.doesNotMatch(
    bundle,
    /Ask SpendLens|Ask anything about your money|Ask your money a question|AI-powered insights|\/api\/ai\/ask/,
  );

  const aiRoute = await readProjectFile("app/api/ai/ask/route.ts");
  const gate = aiRoute.indexOf("if (!ASK_ENABLED)");
  assert.ok(gate > 0);
  assert.ok(gate < aiRoute.indexOf("await requireApiUser()"));
});

test("keeps demo data and real banks apart", async () => {
  const [bankMode, plaid, seed, demoConnect, exchange, dashboard] =
    await Promise.all([
      readProjectFile("lib/bank-mode.ts"),
      readProjectFile("lib/plaid.ts"),
      readProjectFile("db/seed.ts"),
      readProjectFile("app/api/plaid/demo-connect/route.ts"),
      readProjectFile("app/api/plaid/exchange/route.ts"),
      readProjectFile("app/spendlens-app.tsx"),
    ]);

  assert.match(bankMode, /\|\| "sandbox"/);
  assert.match(plaid, /PlaidEnvironments\[plaidEnvironment\(\)\]/);
  const profile = seed.slice(
    seed.indexOf("function ensureProfile"),
    seed.indexOf("function addSampleData"),
  );
  assert.ok(profile.length > 0);
  assert.doesNotMatch(profile, /demoAccounts|demoTransactions/);
  assert.match(demoConnect, /if \(usesRealBanks\(\)\)/);
  assert.match(seed, /if \(usesRealBanks\(\)\) \{\s+throw/);
  // New accounts start empty and are asked to connect a bank.
  assert.doesNotMatch(dashboard, /demoAccounts|demoTransactions/);
  assert.match(dashboard, /payload\.connections\.length === 0/);
  assert.match(dashboard, /!realBanks &&\s+demoInstitutions\.map/);
  // The connection is saved before the first import, which can fail.
  assert.ok(
    exchange.indexOf('from("plaid_items").insert(') <
      exchange.indexOf("await syncPlaidItem("),
  );
});

test("ships a complete social sharing card", async () => {
  const layout = await readProjectFile("app/layout.tsx");
  const card = await readFile(new URL("public/og.png", projectRoot));

  assert.match(layout, /summary_large_image/);
  assert.match(layout, /1200/);
  assert.match(layout, /630/);
  assert.ok(card.byteLength > 50_000);
});
