#!/usr/bin/env node

/**
 * Smoke test: validates the full auth chain against a live Domo instance.
 * Run: npx tsx src/test-auth.ts [instance]
 */

import { DomoAuth } from "./auth/index.js";
import { listRyuuInstances, getMostRecentInstance } from "./auth/ryuu-store.js";

const targetInstance = process.argv[2];

console.log("── Ryuu Store ──");
const instances = listRyuuInstances();
console.log(`Found ${instances.length} instances:`);
instances.forEach((i) => console.log(`  • ${i}`));

const mostRecent = getMostRecentInstance();
console.log(`Most recent: ${mostRecent}`);

console.log("\n── Auth Resolution ──");
const auth = new DomoAuth({ instance: targetInstance });

try {
  const instance = await auth.getInstance();
  console.log(`Resolved instance: ${instance}`);

  console.log("\n── Token Exchange ──");
  const headers = await auth.getHeaders();
  const headerName = Object.keys(headers)[0];
  const headerValue = Object.values(headers)[0];
  console.log(`Header: ${headerName}`);
  console.log(`Value:  ${headerValue.slice(0, 20)}...${headerValue.slice(-10)}`);

  console.log("\n── API Test: /api/content/v2/users/me ──");
  const res = await auth.fetch("/api/content/v2/users/me");
  console.log(`Status: ${res.status}`);

  if (res.ok) {
    const user = await res.json() as Record<string, unknown>;
    console.log(`User:   ${user.displayName ?? user.name ?? "unknown"}`);
    console.log(`Email:  ${user.emailAddress ?? user.email ?? "unknown"}`);
    console.log(`Role:   ${user.roleId ?? user.role ?? "unknown"}`);
    console.log("\n✓ Auth chain validated successfully.");
  } else {
    const text = await res.text();
    console.log(`Body:   ${text.slice(0, 200)}`);
    console.log("\n✗ API call failed — check token freshness.");
  }
} catch (err) {
  console.error("\n✗ Auth failed:", (err as Error).message);
  process.exit(1);
}
