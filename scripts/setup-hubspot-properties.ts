import { pathToFileURL } from "node:url";
import { HUBSPOT_CONTACT_PROPERTIES_ENDPOINT } from "../lib/hubspot-api.ts";

const API_BASE = HUBSPOT_CONTACT_PROPERTIES_ENDPOINT;
const GROUP_NAME = "cotizatuseguro_leads";
const PRODUCT_OPTIONS = ["auto", "moto", "hogar", "consorcio", "bicicleta", "caucion"] as const;

type PropertyDefinition = {
  name: string;
  label: string;
  type: "string" | "enumeration";
  fieldType: "text" | "textarea" | "select";
  description: string;
  options?: Array<{ label: string; value: string; displayOrder: number; hidden: false }>;
};

const properties: PropertyDefinition[] = [
  {
    name: "insurance_product",
    label: "Producto asegurado",
    type: "enumeration",
    fieldType: "select",
    description: "Producto de seguro solicitado.",
    options: PRODUCT_OPTIONS.map((value, displayOrder) => ({
      label: value.charAt(0).toUpperCase() + value.slice(1),
      value,
      displayOrder,
      hidden: false
    }))
  },
  { name: "insurance_request_id", label: "ID de solicitud", type: "string", fieldType: "text", description: "Identificador único de la solicitud de cotización." },
  { name: "insurance_request_details", label: "Detalles de solicitud", type: "string", fieldType: "textarea", description: "Detalle de los datos enviados en la solicitud de cotización." },
  { name: "lead_source", label: "Origen del lead", type: "string", fieldType: "text", description: "Fuente de adquisición del lead." },
  ...(["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"] as const).map((name) => ({
    name, label: name, type: "string" as const, fieldType: "text" as const,
    description: `Atribución de campaña: ${name}.`
  }))
];

type RunOptions = {
  check?: boolean;
  migrateProductEnum?: boolean;
  token?: string;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
};

type HubSpotProperty = {
  type?: string;
  fieldType?: string;
  groupName?: string;
  archived?: boolean;
  options?: Array<Record<string, unknown> & { value?: string }>;
};

async function request(url: string, init: RequestInit, fetchImpl: typeof fetch): Promise<Response> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(10_000) });
    if ((response.status === 429 || response.status >= 500) && attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      continue;
    }
    return response;
  }
  throw new Error("No se pudo completar la solicitud a HubSpot.");
}

async function hubspotRequest(
  path: string,
  method: "GET" | "POST" | "PATCH",
  token: string,
  fetchImpl: typeof fetch,
  body?: unknown
): Promise<Response> {
  const response = await request(`${API_BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }, fetchImpl);

  if (response.status === 401 || response.status === 403) {
    const scope = method === "GET" ? "crm.schemas.contacts.read" : "crm.schemas.contacts.write";
    throw new Error(`HubSpot rechazó ${method} (HTTP ${response.status}). Verificá el scope ${scope} de la credencial configurada.`);
  }
  return response;
}

function validateProperty(existing: HubSpotProperty, definition: PropertyDefinition): string[] {
  const issues: string[] = [];
  if (existing.type !== definition.type) issues.push(`tipo esperado ${definition.type}, recibido ${existing.type ?? "desconocido"}`);
  if (existing.fieldType !== definition.fieldType) issues.push(`fieldType esperado ${definition.fieldType}, recibido ${existing.fieldType ?? "desconocido"}`);
  if (existing.groupName !== GROUP_NAME) issues.push(`grupo esperado ${GROUP_NAME}, recibido ${existing.groupName ?? "desconocido"}`);
  if (existing.archived === true) issues.push("la propiedad está archivada");
  if (definition.options) {
    const actual = new Set((existing.options ?? []).map((option) => option.value));
    const missing = definition.options.map((option) => option.value).filter((value) => !actual.has(value));
    if (missing.length) issues.push(`opciones faltantes: ${missing.join(", ")}`);
  }
  return issues;
}

async function runProductEnumMigration(token: string, fetchImpl: typeof fetch, log: (message: string) => void): Promise<number> {
  const definition = properties.find((property) => property.name === "insurance_product");
  if (!definition?.options) throw new Error("No se encontró la definición canónica de insurance_product.");

  const read = async () => {
    const response = await hubspotRequest("/insurance_product", "GET", token, fetchImpl);
    if (response.status === 404) throw new Error("No existe insurance_product en el portal HubSpot; no se creó ni modificó ninguna propiedad.");
    if (!response.ok) throw new Error(`No se pudo consultar insurance_product (HTTP ${response.status}).`);
    return await response.json() as HubSpotProperty;
  };

  const existing = await read();
  const structuralIssues: string[] = [];
  if (existing.type !== definition.type) structuralIssues.push(`tipo esperado ${definition.type}, recibido ${existing.type ?? "desconocido"}`);
  if (existing.fieldType !== definition.fieldType) structuralIssues.push(`fieldType esperado ${definition.fieldType}, recibido ${existing.fieldType ?? "desconocido"}`);
  if (existing.archived === true) structuralIssues.push("la propiedad está archivada");
  if (structuralIssues.length) {
    log(`INCOMPATIBLE: insurance_product: ${structuralIssues.join("; ")}. No se realizó ningún cambio.`);
    return 1;
  }
  if (!Array.isArray(existing.options)) throw new Error("HubSpot no devolvió las opciones actuales; se cancela la migración sin cambios.");

  const currentOptions = existing.options;
  const existingValues = new Set(currentOptions.map((option) => option.value));
  const missingOptions = definition.options.filter((option) => !existingValues.has(option.value));
  if (!missingOptions.length) {
    log("insurance_product: las opciones canónicas ya existen; no se realizó PATCH.");
    return 0;
  }

  const mergedOptions = [
    ...currentOptions,
    ...missingOptions.map((option, index) => ({
      label: option.value === "bicicleta" ? "Bicicleta" : option.value === "caucion" ? "Caución" : option.label,
      value: option.value,
      displayOrder: currentOptions.length + index,
      hidden: false
    }))
  ];

  const updateResponse = await hubspotRequest("/insurance_product", "PATCH", token, fetchImpl, { options: mergedOptions });
  if (!updateResponse.ok) {
    throw new Error(`No se pudo ampliar insurance_product (HTTP ${updateResponse.status}). No se reintentó con un esquema distinto.`);
  }
  log(`insurance_product: agregadas ${missingOptions.map((option) => option.value).join(", ")}; las ${currentOptions.length} opciones existentes se conservaron.`);

  const verified = await read();
  const verifiedValues = new Set((verified.options ?? []).map((option) => option.value));
  const missingAfterUpdate = definition.options
    .map((option) => option.value)
    .filter((value) => !verifiedValues.has(value));
  const verificationIssues: string[] = [];
  if (verified.type !== definition.type) verificationIssues.push("tipo de propiedad inesperado");
  if (verified.fieldType !== definition.fieldType) verificationIssues.push("tipo de campo inesperado");
  if (verified.archived === true) verificationIssues.push("la propiedad quedó archivada");
  if (missingAfterUpdate.length) verificationIssues.push(`opciones no verificadas: ${missingAfterUpdate.join(", ")}`);
  if (verificationIssues.length) {
    log(`VERIFICACIÓN FALLIDA: insurance_product: ${verificationIssues.join("; ")}.`);
    return 1;
  }
  log("insurance_product: migración aditiva verificada correctamente.");
  return 0;
}

export async function runProvisioning(options: RunOptions = {}): Promise<number> {
  const token = options.token ?? process.env.HUBSPOT_ACCESS_TOKEN;
  const fetchImpl = options.fetchImpl ?? fetch;
  const log = options.log ?? console.log;
  const check = options.check ?? false;
  const migrateProductEnum = options.migrateProductEnum ?? false;
  if (check && migrateProductEnum) throw new Error("No se pueden combinar --check y --migrate-product-enum.");

  if (!token) {
    log("Falta HUBSPOT_ACCESS_TOKEN. No se realizó ninguna llamada a HubSpot.");
    return 1;
  }

  if (migrateProductEnum) return runProductEnumMigration(token, fetchImpl, log);

  let failures = 0;
  let verified = 0;
  const groupResponse = await hubspotRequest(`/groups/${GROUP_NAME}`, "GET", token, fetchImpl);

  if (groupResponse.status === 404) {
    if (check) {
      log(`Falta el grupo ${GROUP_NAME}.`);
      failures += 1;
    } else {
      const createGroup = await hubspotRequest("/groups", "POST", token, fetchImpl, {
        name: GROUP_NAME,
        label: "CotizaTuSeguro Leads",
        displayOrder: 1
      });
      if (!createGroup.ok && createGroup.status !== 409) {
        throw new Error(`No se pudo crear el grupo HubSpot (HTTP ${createGroup.status}).`);
      }
      log(`Grupo ${GROUP_NAME}: ${createGroup.status === 409 ? "ya existe (creación concurrente)" : "creado"}.`);
    }
  } else if (!groupResponse.ok) {
    throw new Error(`No se pudo consultar el grupo HubSpot (HTTP ${groupResponse.status}).`);
  }

  for (const definition of properties) {
    const response = await hubspotRequest(`/${encodeURIComponent(definition.name)}`, "GET", token, fetchImpl);
    if (response.status === 404) {
      if (check) {
        log(`FALTA: ${definition.name}`);
        failures += 1;
        continue;
      }
      const createResponse = await hubspotRequest("", "POST", token, fetchImpl, {
        name: definition.name,
        label: definition.label,
        description: definition.description,
        groupName: GROUP_NAME,
        type: definition.type,
        fieldType: definition.fieldType,
        ...(definition.options ? { options: definition.options } : {})
      });
      if (!createResponse.ok && createResponse.status !== 409) {
        throw new Error(`No se pudo crear ${definition.name} (HTTP ${createResponse.status}).`);
      }
      log(`${definition.name}: ${createResponse.status === 409 ? "ya existe (creación concurrente)" : "creada"}.`);
      verified += 1;
      continue;
    }
    if (!response.ok) throw new Error(`No se pudo consultar ${definition.name} (HTTP ${response.status}).`);

    const existing = await response.json() as HubSpotProperty;
    const issues = validateProperty(existing, definition);

    if (issues.length) {
      log(`INCOMPATIBLE: ${definition.name}: ${issues.join("; ")}. No se modificó la propiedad existente.`);
      failures += 1;
    } else {
      log(`${definition.name}: ya existe y es compatible.`);
      verified += 1;
    }
  }

  log(`Verificación: ${verified}/${properties.length} propiedades compatibles.`);
  if (failures) log(`Resultado: ${failures} elemento(s) faltante(s) o incompatible(s).`);
  return failures ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runProvisioning({ check: process.argv.includes("--check"), migrateProductEnum: process.argv.includes("--migrate-product-enum") })
    .then((exitCode) => { process.exitCode = exitCode; })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Error desconocido de HubSpot.";
      console.error(message);
      process.exitCode = 1;
    });
}
