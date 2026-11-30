import assert from "node:assert/strict";
import test from "node:test";
import { runProvisioning } from "../scripts/setup-hubspot-properties.ts";
import { HUBSPOT_API_VERSION, HUBSPOT_CONTACT_PROPERTIES_ENDPOINT } from "../lib/hubspot-api.ts";

const names = [
  "insurance_product", "insurance_request_id", "insurance_request_details", "lead_source",
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"
];
const options = ["auto", "moto", "hogar", "consorcio", "bicicleta", "caucion"];

function response(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function existingProperty(name: string) {
  const enumeration = name === "insurance_product";
  return {
    name,
    type: enumeration ? "enumeration" : "string",
    fieldType: enumeration ? "select" : name === "insurance_request_details" ? "textarea" : "text",
    groupName: "cotizatuseguro_leads",
    ...(enumeration ? { options: options.map((value) => ({ value })) } : {})
  };
}

test("uses the pinned date-based CRM properties endpoint", () => {
  assert.equal(HUBSPOT_API_VERSION, "2026-09");
  assert.equal(HUBSPOT_CONTACT_PROPERTIES_ENDPOINT, "https://api.hubapi.com/crm/properties/2026-09/contacts");
});

test("A: portal vacío crea el grupo y las 11 propiedades using only 2026-09 paths", async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });
    if (method === "GET") return response(404);
    return response(201);
  };
  const output: string[] = [];
  const exitCode = await runProvisioning({ token: "test-token", fetchImpl: fetchMock, log: (line) => output.push(line) });
  assert.equal(exitCode, 0);
  assert.equal(calls.every((call) => call.url.startsWith(HUBSPOT_CONTACT_PROPERTIES_ENDPOINT)), true);
  assert.equal(calls.some((call) => call.url.endsWith("/groups/cotizatuseguro_leads")), true);
  assert.equal(calls.filter((call) => call.method === "POST" && call.url.endsWith("/groups")).length, 1);
  assert.equal(calls.filter((call) => call.method === "POST" && !call.url.endsWith("/groups")).length, 11);
  assert.equal(output.some((line) => line.includes("11/11")), true);
  const product = JSON.parse(calls.find((call) => call.method === "POST" && call.body?.includes("insurance_product"))!.body!);
  assert.deepEqual(product.options.map((option: { value: string }) => option.value), options);
});

test("B: propiedades existentes no disparan POST (idempotencia)", async () => {
  const calls: string[] = [];
  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push(method);
    if (url.endsWith("/groups/cotizatuseguro_leads")) return response(200, { name: "cotizatuseguro_leads" });
    const name = decodeURIComponent(url.split("/").pop() ?? "");
    return response(200, existingProperty(name));
  };
  const exitCode = await runProvisioning({ token: "test-token", fetchImpl: fetchMock, log: () => undefined });
  assert.equal(exitCode, 0);
  assert.equal(calls.includes("POST"), false);
});

test("C: --check detecta una propiedad faltante sin POST", async () => {
  const calls: string[] = [];
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/groups/cotizatuseguro_leads")) return response(200, { name: "cotizatuseguro_leads" });
    if (url.endsWith("/fbclid")) return response(404);
    const name = decodeURIComponent(url.split("/").pop() ?? "");
    return response(200, existingProperty(name));
  };
  const exitCode = await runProvisioning({ check: true, token: "test-token", fetchImpl: fetchMock, log: () => undefined });
  assert.equal(exitCode, 1);
  assert.equal(calls.some((url) => url.includes("/groups") && !url.endsWith("/cotizatuseguro_leads")), false);
});

test("D: 403 informa el scope y nunca expone el token", async () => {
  const secret = "do-not-leak-this-token";
  const output: string[] = [];
  const fetchMock: typeof fetch = async () => response(403, { message: secret });
  await assert.rejects(
    runProvisioning({ token: secret, fetchImpl: fetchMock, log: (line) => output.push(line) }),
    /crm\.schemas\.contacts\.read/
  );
  assert.equal(output.join("\n").includes(secret), false);
});

test("los nombres y las opciones canónicas se mantienen exactos", () => {
  assert.deepEqual(names, [
    "insurance_product", "insurance_request_id", "insurance_request_details", "lead_source",
    "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"
  ]);
  assert.deepEqual(options, ["auto", "moto", "hogar", "consorcio", "bicicleta", "caucion"]);
});

test("--check detecta opciones canónicas faltantes sin modificar la propiedad", async () => {
  const calls: string[] = [];
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/groups/cotizatuseguro_leads")) return response(200, { name: "cotizatuseguro_leads" });
    const name = decodeURIComponent(url.split("/").pop() ?? "");
    const property = existingProperty(name);
    if (name === "insurance_product") property.options = options.slice(0, -1).map((value) => ({ value }));
    return response(200, property);
  };
  const exitCode = await runProvisioning({ check: true, token: "test-token", fetchImpl: fetchMock, log: () => undefined });
  assert.equal(exitCode, 1);
  assert.equal(calls.length, 12);
});

test("preserves the connected portal's legacy insurance_product options without writing", async () => {
  const calls: Array<{ method: string; url: string }> = [];
  const legacyOptions = [
    "auto", "moto", "hogar", "comercio", "bicicletas", "vida",
    "accidentes_personales", "art", "consorcio", "viajes", "caucion_alquiler"
  ];
  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url });
    if (url.endsWith("/groups/cotizatuseguro_leads")) {
      return response(200, { name: "cotizatuseguro_leads" });
    }
    const name = decodeURIComponent(url.split("/").pop() ?? "");
    const property = existingProperty(name);
    if (name === "insurance_product") {
      property.options = legacyOptions.map((value) => ({ value }));
    }
    return response(200, property);
  };

  const exitCode = await runProvisioning({
    token: "test-token",
    fetchImpl: fetchMock,
    log: () => undefined
  });

  assert.equal(exitCode, 1, "legacy options must be reported as incompatible with the canonical target schema");
  assert.equal(calls.every((call) => call.method === "GET"), true, "existing properties must never be mutated");
});
