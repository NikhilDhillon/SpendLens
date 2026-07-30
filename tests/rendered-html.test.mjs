import assert from "node:assert/strict";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the SpendLens dashboard", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>SpendLens — See your money clearly<\/title>/i);
  assert.match(html, /Good morning, Nikhil/);
  assert.match(html, /Monthly spending/);
  assert.match(html, /Recent transactions/);
  assert.match(html, /SpendLens insight/);
  assert.match(html, /Sandbox protected/);
});

test("does not expose bank credentials in rendered HTML", async () => {
  const response = await render();
  const html = await response.text();

  assert.doesNotMatch(html, /PLAID_SECRET|PLAID_CLIENT_ID|access_token/i);
  assert.doesNotMatch(html, /user_good|pass_good/i);
});
