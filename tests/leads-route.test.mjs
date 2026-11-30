import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { NextRequest } from "next/server.js";
import { POST } from "../app/api/leads/route.ts";
import { __setRateLimitForTests } from "../app/api/leads/rate-limit.ts";
import { __setLeadStoreForTests, retryDelayMs } from "../app/api/leads/lead-store.ts";
import { HUBSPOT_CONTACTS_ENDPOINT } from "../lib/hubspot-api.ts";

let storedLeads;
let claimedLeads;

function makeRequest(url, init, { includeConsent = true } = {}) {
  const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
  const requestBody = body && typeof body === "object" && !Array.isArray(body)
    ? { ...(includeConsent ? { privacyAccepted: true } : {}), ...body }
    : body;
  return new NextRequest(url, { ...init, body: JSON.stringify(requestBody) });
}
beforeEach(() => {
  storedLeads = new Map();
  claimedLeads = new Set();
  __setRateLimitForTests(async () => ({ success: true, reset: Date.now() + 60_000 }));
  __setLeadStoreForTests({
    persistLead: async (lead) => { storedLeads.set(lead.requestId, structuredClone(lead)); },
    getLead: async (requestId) => storedLeads.get(requestId) ?? null,
    updateLead: async (lead) => { storedLeads.set(lead.requestId, structuredClone(lead)); },
    getDuePendingLeads: async () => [...storedLeads.values()].filter((lead) => lead.status === "pending"),
    claimLead: async (requestId) => {
      if (claimedLeads.has(requestId)) return false;
      claimedLeads.add(requestId);
      return true;
    },
    releaseLeadClaim: async (requestId) => { claimedLeads.delete(requestId); }
  });
});
afterEach(() => {
  __setRateLimitForTests(undefined);
  __setLeadStoreForTests(undefined);
});

test("falls back to Upstash rate limiting when infrastructure mode is not explicitly verified", async (t) => {
  const previousMode = process.env.LEADS_RATE_LIMIT_MODE;
  const previousVerified = process.env.LEADS_INFRA_RATE_LIMIT_VERIFIED;
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  process.env.LEADS_RATE_LIMIT_MODE = "infrastructure";
  delete process.env.LEADS_INFRA_RATE_LIMIT_VERIFIED;
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
    if (previousMode === undefined) delete process.env.LEADS_RATE_LIMIT_MODE;
    else process.env.LEADS_RATE_LIMIT_MODE = previousMode;
    if (previousVerified === undefined) delete process.env.LEADS_INFRA_RATE_LIMIT_VERIFIED;
    else process.env.LEADS_INFRA_RATE_LIMIT_VERIFIED = previousVerified;
  });

  let rateLimitCalls = 0;
  __setRateLimitForTests(async () => {
    rateLimitCalls += 1;
    return { success: true, reset: Date.now() + 60_000 };
  });

  const fetchMock = mock.method(globalThis, "fetch", async (url) => {
    if (String(url).endsWith("/contacts/search")) return new Response(JSON.stringify({ results: [] }), { status: 200 });
    return new Response(JSON.stringify({ id: "test-contact-id" }), { status: 201, headers: { "Content-Type": "application/json" } });
  });
  t.after(() => fetchMock.mock.restore());

  const request = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.9" },
    body: JSON.stringify({
      name: "QA Integration",
      email: "qa.integration@example.test",
      phone: "+54 261 555 0101",
      province: "Mendoza",
      city: "Mendoza",
      product: "auto",
      details: { make: "QA", model: "Test", year: "2024" }
    })
  });

  const response = await POST(request);
  assert.equal(response.status, 201);
  assert.equal(rateLimitCalls, 1, "the application limiter must remain active until firewall verification is explicit");
});

test("creates a lead using HubSpot properties without calling the live CRM", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });

  let captured;
  const fetchMock = mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).endsWith("/contacts/search")) return new Response(JSON.stringify({ results: [] }), { status: 200 });
    assert.equal(url, HUBSPOT_CONTACTS_ENDPOINT);
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer test-token-never-used");
    assert.equal(storedLeads.size, 1, "lead must be persisted before contacting HubSpot");
    captured = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: "test-contact-id" }), {
      status: 201,
      headers: { "Content-Type": "application/json" }
    });
  });
  t.after(() => fetchMock.mock.restore());

  const request = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.10" },
    body: JSON.stringify({
      name: "QA Integration",
      email: "qa.integration@example.test",
      phone: "+54 261 555 0101",
      province: "Mendoza",
      city: "Mendoza",
      product: "auto",
      details: { make: "QA", model: "Test", year: "2024" },
      attribution: {
        utm_source: "qa", utm_medium: "test", utm_campaign: "p0-validation",
        utm_content: "unit-test", utm_term: "test", gclid: "gclid-test", fbclid: "fbclid-test"
      }
    })
  });

  const response = await POST(request);
  assert.equal(response.status, 201);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.contactId, "test-contact-id");
  assert.match(payload.requestId, /^SOL-[A-F0-9]{8}$/);
  assert.equal(fetchMock.mock.callCount(), 2, "reconciliation search must precede contact creation");
  assert.equal(captured.properties.email, "qa.integration@example.test");
  assert.equal(captured.properties.firstname, "QA");
  assert.equal(captured.properties.lastname, "Integration");
  assert.equal(captured.properties.state, "Mendoza");
  assert.equal(captured.properties.insurance_product, "auto");
  assert.equal(captured.properties.utm_source, "qa");
  assert.equal(captured.properties.utm_campaign, "p0-validation");
  assert.equal(captured.properties.gclid, "gclid-test");
  assert.equal(captured.properties.fbclid, "fbclid-test");
  assert.equal(captured.properties.privacy_consent, "true");
  assert.ok(Number.isFinite(Date.parse(captured.properties.privacy_consent_at)));
  assert.equal(captured.properties.privacy_policy_version, "2026-10");
  assert.equal(captured.properties.insurance_request_id, payload.requestId);
  assert.match(captured.properties.insurance_request_details, /Producto: Auto/);
  assert.match(captured.properties.insurance_request_details, /Provincia: Mendoza/);
  assert.match(captured.properties.insurance_request_details, /Localidad: Mendoza/);
  assert.match(captured.properties.insurance_request_details, /Marca: QA/);
  assert.match(captured.properties.insurance_request_details, /Modelo: Test/);
  assert.match(captured.properties.insurance_request_details, /Año: 2024/);
});

test("rejects invalid input before contacting HubSpot", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    throw new Error("Fetch must not run for invalid input");
  });
  t.after(() => fetchMock.mock.restore());

  const request = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.11" },
    body: JSON.stringify({ name: "x", phone: "1", city: "Mendoza", product: "invalid" })
  });
  const response = await POST(request);
  assert.equal(response.status, 400);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("rejects missing privacy consent and missing location on the server", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    throw new Error("HubSpot must not be called for invalid consent or location");
  });
  t.after(() => fetchMock.mock.restore());

  const base = {
    name: "QA Consent",
    phone: "+54 261 555 0101",
    province: "Mendoza",
    city: "Godoy Cruz",
    product: "auto",
    details: { make: "QA", model: "Test", year: "2024" }
  };
  const missingConsent = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "192.0.2.81" },
    body: JSON.stringify(base)
  }, { includeConsent: false });
  assert.equal((await POST(missingConsent)).status, 400);

  const rejectedConsent = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "192.0.2.83" },
    body: JSON.stringify({ ...base, privacyAccepted: false })
  });
  assert.equal((await POST(rejectedConsent)).status, 400);

  const missingLocation = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "192.0.2.82" },
    body: JSON.stringify({ ...base, city: "" })
  });
  assert.equal((await POST(missingLocation)).status, 400);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("accepts only the six PMV products and omits blank attribution", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });

  const validProducts = [
    "auto", "moto", "hogar", "consorcio", "bicicleta", "caucion_alquiler"
  ];
  const unsupportedProducts = ["comercio", "vida", "accidentes_personales", "art", "viajes"];
  const capturedPayloads = [];
  const detailsByProduct = {
    auto: { make: "QA", model: "Test", year: "2024" },
    moto: { make: "QA", model: "Test", year: "2024" },
    hogar: { homeSqm: "80", location: "Mendoza", occupancy: "propia" },
    consorcio: { homeSqm: "800", location: "Mendoza", constructionMaterial: "hormigón", activity: "vivienda" },
    bicicleta: { make: "QA", model: "Test", year: "2024", wheelSize: "29", bikeMaterial: "aluminio", insuredAmount: "500000" },
    caucion_alquiler: { monthlyRent: "250000", contractDuration: "24" }
  };
  const fetchMock = mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).endsWith("/contacts/search")) return new Response(JSON.stringify({ results: [] }), { status: 200 });
    capturedPayloads.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: "test-contact-id" }), {
      status: 201,
      headers: { "Content-Type": "application/json" }
    });
  });
  t.after(() => fetchMock.mock.restore());

  for (const [index, product] of validProducts.entries()) {
    const request = makeRequest("https://preview.example.test/api/leads", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": `192.0.2.${20 + index}`
      },
      body: JSON.stringify({
        name: "QA Test",
        email: "qa.test@example.test",
        phone: "+54 261 555 0101",
        province: "Mendoza",
        city: "Godoy Cruz",
        product,
        details: detailsByProduct[product] || {},
        attribution: index === 0
          ? { utm_source: "google", utm_medium: "cpc", utm_campaign: "qa-campaign", utm_content: "banner", utm_term: "seguro", gclid: "gclid-qa", fbclid: "fbclid-qa" }
          : { utm_source: "  ", utm_medium: "", gclid: "  " }
      })
    });
    const response = await POST(request);
    assert.equal(response.status, 201, `product rejected: ${product}`);
  }

  for (const [index, product] of unsupportedProducts.entries()) {
    const request = makeRequest("https://preview.example.test/api/leads", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": `192.0.2.${100 + index}`
      },
      body: JSON.stringify({
        name: "QA Test",
        email: "qa.test@example.test",
        phone: "+54 261 555 0101",
        province: "Mendoza", city: "Godoy Cruz",
        product,
        details: {}
      })
    });
    const response = await POST(request);
    assert.equal(response.status, 400, `unsupported product accepted: ${product}`);
  }

  assert.equal(fetchMock.mock.callCount(), validProducts.length * 2, "each lead must reconcile before contact creation");
  assert.deepEqual(
    capturedPayloads.map(({ properties }) => properties.insurance_product),
    validProducts.map((product) => product === "caucion_alquiler" ? "caucion" : product)
  );
  const mapped = capturedPayloads[0].properties;
  for (const key of ["insurance_product", "insurance_request_id", "insurance_request_details", "lead_source", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"]) {
    assert.equal(typeof mapped[key], "string", `missing HubSpot custom property: ${key}`);
  }
  assert.equal(mapped.lead_source, "google");
  assert.equal(mapped.utm_source, "google");
  assert.equal(mapped.utm_medium, "cpc");
  assert.equal(mapped.utm_campaign, "qa-campaign");
  assert.equal(mapped.utm_content, "banner");
  assert.equal(mapped.utm_term, "seguro");
  assert.equal(mapped.gclid, "gclid-qa");
  assert.equal(mapped.fbclid, "fbclid-qa");
  for (const [index, { properties }] of capturedPayloads.entries()) {
    assert.equal(properties.city, "Godoy Cruz", "locality should be sent to HubSpot");
    if (index === 0) continue;
    assert.equal(properties.lead_source, "direct");
    for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"]) {
      assert.equal(Object.hasOwn(properties, key), false, `unexpected blank attribution property: ${key}`);
    }
  }
});

test("keeps email optional while requiring province, locality, consent, and product-specific risk data", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });

  let captured;
  const fetchMock = mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).endsWith("/contacts/search")) return new Response(JSON.stringify({ results: [] }), { status: 200 });
    captured = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: "test-contact-without-email" }), { status: 201 });
  });
  t.after(() => fetchMock.mock.restore());

  const request = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.79" },
    body: JSON.stringify({
      name: "QA Test",
      phone: "+54 261 555 0101",
      province: "Mendoza",
      city: "Godoy Cruz",
      product: "auto",
      details: { make: "Fiat", model: "Cronos", year: "2022", version: "Precision", usage: "particular" }
    })
  });
  const response = await POST(request);
  assert.equal(response.status, 201);
  assert.equal(captured.properties.firstname, "QA");
  assert.equal(captured.properties.lastname, "Test");
  assert.equal(captured.properties.phone, "542615550101");
  assert.equal(captured.properties.insurance_product, "auto");
  assert.equal("email" in captured.properties, false);
  assert.equal(captured.properties.state, "Mendoza");
  assert.equal(captured.properties.city, "Godoy Cruz");
  assert.equal(fetchMock.mock.callCount(), 2);

  const invalid = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.80" },
    body: JSON.stringify({
      name: "QA Test",
      phone: "+54 261 555 0101",
      product: "bicicleta",
      details: { make: "Trek" }
    })
  });
  const invalidResponse = await POST(invalid);
  assert.equal(invalidResponse.status, 400);
  assert.equal(fetchMock.mock.callCount(), 2, "incomplete risk data must not contact HubSpot");
});

test("keeps transient HubSpot failures queued and marks permanent rejections for review", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });

  const cases = [
    { upstreamStatus: 409, expectedStatus: 202, leadStatus: "needs_review", storedStatus: "failed" },
    { upstreamStatus: 429, expectedStatus: 202, leadStatus: "pending", storedStatus: "pending" },
    { upstreamStatus: 500, expectedStatus: 202, leadStatus: "pending", storedStatus: "pending" },
    { upstreamStatus: 400, expectedStatus: 202, leadStatus: "needs_review", storedStatus: "failed" }
  ];

  for (const [index, scenario] of cases.entries()) {
    const fetchMock = mock.method(globalThis, "fetch", async (url) => {
      if (String(url).endsWith("/contacts/search")) return new Response(JSON.stringify({ results: [] }), { status: 200 });
      return new Response(JSON.stringify({ message: "sensitive upstream details must not leak" }), { status: scenario.upstreamStatus, headers: { "Content-Type": "application/json" } });
    });
    t.after(() => fetchMock.mock.restore());

    const request = makeRequest("https://preview.example.test/api/leads", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": `192.0.2.${180 + index}`
      },
      body: JSON.stringify({
        name: "QA Failure",
        email: `qa.failure.${index}@example.test`,
        phone: "+54 261 555 0101",
        province: "Mendoza", city: "Godoy Cruz",
        product: "auto",
        details: { make: "QA", model: "Test", year: "2024" }
      })
    });

    const response = await POST(request);
    assert.equal(response.status, scenario.expectedStatus);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.status, scenario.leadStatus);
    assert.equal([...storedLeads.values()][index].status, scenario.storedStatus);
    assert.equal(storedLeads.size, index + 1);
    assert.doesNotMatch(JSON.stringify(body), /sensitive upstream details/);
    assert.equal(fetchMock.mock.callCount(), 2, "each failed create must be preceded by reconciliation");
    fetchMock.mock.restore();
  }
});


test("rejects honeypot submissions before contacting HubSpot", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });

  const fetchMock = mock.method(globalThis, "fetch", async () => {
    throw new Error("HubSpot must not be called for honeypot submissions");
  });
  t.after(() => fetchMock.mock.restore());

  const request = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.245" },
    body: JSON.stringify({
      website: "https://spam.example",
      name: "QA Bot",
      email: "qa.bot@example.test",
      phone: "+54 261 555 0101",
      province: "Mendoza", city: "Godoy Cruz",
      product: "auto",
      details: { make: "QA", model: "Test", year: "2024" }
    })
  });

  const response = await POST(request);
  assert.equal(response.status, 400);
  assert.equal(fetchMock.mock.callCount(), 0);
});


test("enforces the shared per-IP limit under concurrent submissions and blocks excess requests before HubSpot", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });

  let accepted = 0;
  __setRateLimitForTests(async () => {
    accepted += 1;
    return { success: accepted <= 8, reset: Date.now() + 30_000 };
  });
  const fetchMock = mock.method(globalThis, "fetch", async (url) => {
    if (String(url).endsWith("/contacts/search")) return new Response(JSON.stringify({ results: [] }), { status: 200 });
    return new Response(JSON.stringify({ id: "test-contact-id" }), { status: 201, headers: { "Content-Type": "application/json" } });
  });
  t.after(() => fetchMock.mock.restore());

  const requests = Array.from({ length: 12 }, (_, index) => makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "192.0.2.200" },
    body: JSON.stringify({
      name: "QA Concurrent", email: `qa.concurrent.${index}@example.test`,
      phone: "+54 261 555 0101", province: "Mendoza", city: "Godoy Cruz", product: "auto",
      details: { make: "QA", model: "Concurrent", year: "2024" }
    })
  }));
  const responses = await Promise.all(requests.map((request) => POST(request)));
  assert.equal(responses.filter((response) => response.status === 201).length, 8);
  const blocked = responses.filter((response) => response.status === 429);
  assert.equal(blocked.length, 4);
  assert.ok(Number(blocked[0].headers.get("Retry-After")) >= 1);
  assert.equal(fetchMock.mock.callCount(), 16, "eight accepted leads each perform reconciliation and creation");
});

test("fails closed when Redis rate limiting fails and never contacts HubSpot", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });
  __setRateLimitForTests(async () => { throw new Error("simulated Redis outage"); });
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    throw new Error("HubSpot must not be called when Redis fails");
  });
  t.after(() => fetchMock.mock.restore());

  const request = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "192.0.2.201" },
    body: JSON.stringify({
      name: "QA Redis", email: "qa.redis@example.test", phone: "+54 261 555 0101",
      province: "Mendoza", city: "Godoy Cruz", product: "auto", details: { make: "QA", model: "Redis", year: "2024" }
    })
  });
  const response = await POST(request);
  assert.equal(response.status, 503);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("invalid and honeypot submissions are rejected before rate limiting and HubSpot", async (t) => {
  let rateLimitCalls = 0;
  __setRateLimitForTests(async () => {
    rateLimitCalls += 1;
    return { success: true, reset: Date.now() + 60_000 };
  });
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    throw new Error("HubSpot must not be called for blocked submissions");
  });
  t.after(() => fetchMock.mock.restore());

  const bodies = [
    { name: "x", email: "invalid", website: "" },
    {
      website: "bot-filled", name: "QA Bot", email: "qa.bot@example.test",
      phone: "+54 261 555 0101", province: "Mendoza", city: "Godoy Cruz", product: "auto",
      details: { make: "QA", model: "Bot", year: "2024" }
    }
  ];
  for (const body of bodies) {
    const request = makeRequest("https://preview.example.test/api/leads", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "192.0.2.202" },
      body: JSON.stringify(body)
    });
    assert.equal((await POST(request)).status, 400);
  }
  assert.equal(rateLimitCalls, 0);
  assert.equal(fetchMock.mock.callCount(), 0);
});


test("uses capped exponential backoff for retry scheduling", () => {
  assert.equal(retryDelayMs(1), 1_000);
  assert.equal(retryDelayMs(2), 2_000);
  assert.equal(retryDelayMs(3), 4_000);
  assert.equal(retryDelayMs(7), 60_000);
});

test("does not call HubSpot when durable lead persistence fails", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });
  __setLeadStoreForTests({ persistLead: async () => { throw new Error("Redis unavailable"); } });
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    throw new Error("HubSpot must not be called when persistence fails");
  });
  t.after(() => fetchMock.mock.restore());

  const request = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.240" },
    body: JSON.stringify({
      name: "QA Persistence",
      email: "qa.persistence@example.test",
      phone: "+54 261 555 0101",
      province: "Mendoza", city: "Godoy Cruz",
      product: "auto",
      details: { make: "QA", model: "Test", year: "2024" }
    })
  });

  const response = await POST(request);
  assert.equal(response.status, 503);
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.match((await response.json()).error, /guardar la solicitud/i);
});

test("fails closed when reconciliation finds multiple contacts for one request ID", async (t) => {
  const previousToken = process.env.HUBSPOT_ACCESS_TOKEN;
  process.env.HUBSPOT_ACCESS_TOKEN = "test-token-never-used";
  t.after(() => {
    if (previousToken === undefined) delete process.env.HUBSPOT_ACCESS_TOKEN;
    else process.env.HUBSPOT_ACCESS_TOKEN = previousToken;
  });

  const fetchMock = mock.method(globalThis, "fetch", async (url, init) => {
    assert.ok(String(url).endsWith("/contacts/search"));
    const search = JSON.parse(init.body);
    assert.equal(search.limit, 2, "reconciliation must detect duplicate matches");
    return new Response(JSON.stringify({ results: [{ id: "contact-1" }, { id: "contact-2" }] }), { status: 200 });
  });
  t.after(() => fetchMock.mock.restore());

  const request = makeRequest("https://preview.example.test/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.246" },
    body: JSON.stringify({
      name: "QA Duplicate",
      email: "qa.duplicate@example.test",
      phone: "+54 261 555 0101",
      province: "Mendoza",
      city: "Godoy Cruz",
      product: "auto",
      details: { make: "QA", model: "Duplicate", year: "2024" }
    })
  });

  const response = await POST(request);
  assert.equal(response.status, 202);
  assert.equal((await response.json()).status, "pending");
  assert.equal(storedLeads.size, 1);
  assert.equal([...storedLeads.values()][0].status, "pending");
  assert.equal([...storedLeads.values()][0].lastErrorCode, "hubspot_reconciliation_multiple_matches");
  assert.equal(fetchMock.mock.callCount(), 1, "ambiguous reconciliation must never create another contact");
});
