import { claimLead, getLead, releaseLeadClaim, retryDelayMs, updateLead, type StoredLead } from "./lead-store.ts";
import { sendMetaLeadEventSafe } from "./meta-capi.ts";
import { HUBSPOT_CONTACTS_ENDPOINT, HUBSPOT_CONTACTS_SEARCH_ENDPOINT } from "../../../lib/hubspot-api.ts";

export type DeliveryResult =
  | { status: "sent"; contactId?: string }
  | { status: "pending"; errorCode: string; retryable: true }
  | { status: "failed"; errorCode: string };

async function findExistingContact(lead: StoredLead, token: string): Promise<
  | { status: "found"; contactId?: string }
  | { status: "not_found" }
  | { status: "unavailable"; errorCode: string }
> {
  const requestId = lead.properties.insurance_request_id;
  if (!requestId) return { status: "unavailable", errorCode: "hubspot_reconciliation_missing_request_id" };

  try {
    const response = await fetch(HUBSPOT_CONTACTS_SEARCH_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        filterGroups: [{
          filters: [{
            propertyName: "insurance_request_id",
            operator: "EQ",
            value: requestId
          }]
        }],
        properties: ["insurance_request_id"],
        // Fetch two matches so duplicate request IDs fail closed instead of
        // silently selecting the first contact.
        limit: 2
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000)
    });

    if (!response.ok) {
      return { status: "unavailable", errorCode: `hubspot_reconciliation_http_${response.status}` };
    }

    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || !Array.isArray((payload as { results?: unknown }).results)) {
      return { status: "unavailable", errorCode: "hubspot_reconciliation_invalid_response" };
    }
    const matches = (payload as { results: unknown[] }).results;
    if (matches.length > 1) {
      return { status: "unavailable", errorCode: "hubspot_reconciliation_multiple_matches" };
    }
    const existing = matches[0];
    if (existing === undefined) return { status: "not_found" };
    if (!existing || typeof existing !== "object" || typeof (existing as { id?: unknown }).id !== "string" || !(existing as { id: string }).id.trim()) {
      return { status: "unavailable", errorCode: "hubspot_reconciliation_invalid_contact" };
    }
    return { status: "found", contactId: (existing as { id: string }).id };
  } catch (error) {
    return {
      status: "unavailable",
      errorCode: error instanceof Error && error.name === "TimeoutError"
        ? "hubspot_reconciliation_timeout"
        : "hubspot_reconciliation_network_error"
    };
  }
}

export async function deliverLead(lead: StoredLead): Promise<DeliveryResult> {
  const token = process.env.HUBSPOT_ACCESS_TOKEN;
  if (!token) return { status: "failed", errorCode: "hubspot_not_configured" };

  // A prior attempt may have created the contact even if its response was lost.
  // Reconcile by the stable request ID before issuing another non-idempotent POST.
  if (lead.attempts > 0) {
    const existing = await findExistingContact(lead, token);
    if (existing.status === "found") return { status: "sent", contactId: existing.contactId };
    if (existing.status === "unavailable") {
      // Fail closed: never create a possible duplicate when reconciliation is unavailable.
      return { status: "pending", errorCode: existing.errorCode, retryable: true };
    }
  }

  try {
    const response = await fetch(HUBSPOT_CONTACTS_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ properties: lead.properties }),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000)
    });

    if (response.ok) {
      const result = await response.json() as { id?: string };
      if (typeof result.id !== "string" || !result.id.trim()) {
        // The contact may already exist. Keep the delivery pending so the next
        // attempt reconciles by insurance_request_id before trying another create.
        return { status: "pending", errorCode: "hubspot_create_response_missing_id", retryable: true };
      }
      return { status: "sent", contactId: result.id };
    }

    const errorCode = `hubspot_http_${response.status}`;
    if (response.status === 429 || response.status >= 500) {
      return { status: "pending", errorCode, retryable: true };
    }
    return { status: "failed", errorCode };
  } catch (error) {
    return {
      status: "pending",
      errorCode: error instanceof Error && error.name === "TimeoutError" ? "hubspot_timeout" : "hubspot_network_error",
      retryable: true
    };
  }
}

export async function deliverStoredLead(requestId: string): Promise<StoredLead | null> {
  const claimToken = await claimLead(requestId);
  // The initial request and scheduled worker can race after persistence. Only the
  // worker holding the short Redis lease may contact HubSpot for this lead.
  if (!claimToken) return getLead(requestId);

  try {
    const lead = await getLead(requestId);
    if (!lead || lead.status !== "pending" || lead.nextAttemptAt > Date.now()) return lead;

    // Persist the attempt BEFORE any outbound CRM request. If the process crashes
    // after HubSpot creates the contact but before Redis records success, the next
    // worker sees attempts > 0 and reconciles insurance_request_id before another POST.
    const deliveryAttempt: StoredLead = {
      ...lead,
      attempts: lead.attempts + 1,
      updatedAt: Date.now()
    };
    await updateLead(deliveryAttempt);

    const result = await deliverLead(deliveryAttempt);
    const now = Date.now();
    if (result.status === "sent") {
      const updated: StoredLead = {
        ...deliveryAttempt,
        status: "sent",
        nextAttemptAt: 0,
        updatedAt: now,
        contactId: result.contactId
      };
      delete updated.lastErrorCode;
      await updateLead(updated);
      // Meta CAPI is best-effort: never fail or delay the lead path if Meta is down.
      try {
        const meta = await sendMetaLeadEventSafe(updated);
        if (meta.status === "failed") {
          console.error("Meta CAPI lead event failed", {
            requestId: updated.requestId,
            reason: meta.reason
          });
        }
      } catch (error) {
        console.error("Meta CAPI lead event threw", {
          requestId: updated.requestId,
          reason: error instanceof Error ? error.name : "unknown"
        });
      }
      return updated;
    }

    const updated: StoredLead = {
      ...deliveryAttempt,
      status: result.status === "failed" ? "failed" : "pending",
      nextAttemptAt: result.status === "failed" ? 0 : now + retryDelayMs(deliveryAttempt.attempts),
      updatedAt: now,
      lastErrorCode: result.errorCode
    };
    await updateLead(updated);
    return updated;
  } finally {
    await releaseLeadClaim(requestId, claimToken);
  }
}
