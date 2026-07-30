import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
  assert.match(dashboard, /Monthly spending/);
  assert.match(dashboard, /Recent transactions/);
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
