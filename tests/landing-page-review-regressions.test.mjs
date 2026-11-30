import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("landing keeps analytics disabled when browser storage is unavailable", async () => {
  const source = await readFile(new URL("../app/landing-page.tsx", import.meta.url), "utf8");
  assert.match(source, /function readAnalyticsConsent\(\)[\s\S]*?try\s*\{[\s\S]*?localStorage\.getItem/);
  assert.match(source, /catch\s*\{[\s\S]*?return null/);
  assert.match(source, /function acceptConsent[\s\S]*?localStorage\.setItem[\s\S]*?catch/);
});

test("WhatsApp analytics callback has a bounded navigation fallback", async () => {
  const source = await readFile(new URL("../app/landing-page.tsx", import.meta.url), "utf8");
  assert.match(source, /eventCallback: navigate, eventTimeout: 800/);
  assert.match(source, /window\.setTimeout\(navigate, 900\)/);
  assert.match(source, /track\([\s\S]*?defaultWhatsAppUrl/);
});

test("lead form keeps the API honeypot field and serializes its value", async () => {
  const source = await readFile(new URL("../app/landing-page.tsx", import.meta.url), "utf8");
  assert.match(source, /name="website"/);
  assert.match(source, /tabIndex=\{-1\}/);
  assert.match(source, /new FormData\(event\.currentTarget\)\.get\("website"\)/);
  const api = await readFile(new URL("../app/api/leads/route.ts", import.meta.url), "utf8");
  assert.match(api, /if \(data\.website\.trim\(\)\)/);
});

test("Next image optimizer allows the exact Unsplash image host", async () => {
  const config = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");
  assert.match(config, /hostname: "images\.unsplash\.com"/);
  assert.match(config, /pathname: "\/\*\*"/);
});

test("TypeScript incremental build cache is ignored", async () => {
  const ignore = await readFile(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(ignore, /\*\.tsbuildinfo/);
});
