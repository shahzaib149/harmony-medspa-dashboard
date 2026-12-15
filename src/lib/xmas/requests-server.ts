import "server-only";
import { revalidateTag } from "next/cache";
import { airtableFetch, invalidateLeadsBaseCache, safeAirtableError, textField, type AirtableRecord } from "@/lib/airtable/leads-base";
import { CHRISTMAS_LIST_TABLE } from "@/lib/campaigns/december-server";
import { xmasDayFromCode } from "@/lib/campaigns/december";
import type { PurchaseInput } from "./campaign";
export { parsePurchase } from "./campaign";

/**
 * Staff actions on a 12 Days gift request (a Leads row with Offer Code XMAS26-Dnn):
 * - mark it purchased (with the amount paid) or undo that;
 * - add the requester to the Christmas List, only when they gave email or text consent on the
 *   request form. Nobody joins the list until staff confirm it here.
 */
export class XmasRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const RECORD_ID = /^rec[a-zA-Z0-9]{14}$/;
const LEADS = encodeURIComponent("Leads");
export const REQUEST_LIST_SOURCE = "12 Days Request";

function refreshCaches() {
  invalidateLeadsBaseCache();
  try { revalidateTag("campaigns", { expire: 0 }); } catch { /* outside a request */ }
}

async function loadRequest(id: string): Promise<AirtableRecord> {
  if (!RECORD_ID.test(id)) throw new XmasRequestError("Invalid lead ID.", 400);
  const response = await airtableFetch(`${LEADS}/${id}`, { cache: "no-store" });
  if (response.status === 404) throw new XmasRequestError("This lead no longer exists.", 404);
  if (!response.ok) throw new XmasRequestError(safeAirtableError(response.status), 503);
  const record = (await response.json()) as AirtableRecord;
  if (!xmasDayFromCode(textField(record.fields, "Offer Code"))) throw new XmasRequestError("This lead is not a 12 Days request.", 400);
  return record;
}

export async function setPurchase(id: string, input: PurchaseInput) {
  const record = await loadRequest(id);
  const fields = input.purchased
    ? { "Xmas Purchased": true, "Xmas Purchase Amount": input.amount, "Xmas Purchased At": new Date().toISOString() }
    : { "Xmas Purchased": false, "Xmas Purchase Amount": null, "Xmas Purchased At": null };
  const response = await airtableFetch(`${LEADS}/${id}`, { method: "PATCH", body: JSON.stringify({ fields }) });
  if (!response.ok) throw new XmasRequestError(safeAirtableError(response.status), 503);
  refreshCaches();
  return { id, name: textField(record.fields, "Name") || "Unnamed lead", offerCode: textField(record.fields, "Offer Code") };
}

/** Every Christmas List row, read uncached so a second click can't create a duplicate. */
async function freshListRows() {
  const rows: AirtableRecord[] = [];
  let offset = "";
  do {
    const params = new URLSearchParams({ pageSize: "100" });
    ["Email", "Phone", "Linked Lead", "Notes"].forEach((field) => params.append("fields[]", field));
    if (offset) params.set("offset", offset);
    const response = await airtableFetch(`${CHRISTMAS_LIST_TABLE}?${params}`, { cache: "no-store" });
    if (!response.ok) throw new XmasRequestError(safeAirtableError(response.status), 503);
    const page = (await response.json()) as { records: AirtableRecord[]; offset?: string };
    rows.push(...page.records);
    offset = page.offset ?? "";
  } while (offset);
  return rows;
}

const emailKey = (value: string) => value.trim().toLowerCase();
const phoneKey = (value: string) => value.replace(/\D/g, "").slice(-10);

/** Adds the requester to the Christmas List (or links and re-opts an existing row). */
export async function subscribeRequester(id: string, by: string) {
  const record = await loadRequest(id);
  const f = record.fields;
  const name = textField(f, "Name") || "Unnamed lead";
  const email = textField(f, "Email");
  const phone = textField(f, "Phone");
  const emailOk = f["Email Consent"] === true && email !== "";
  const smsOk = f["SMS Consent"] === true && phone !== "";
  if (!emailOk && !smsOk) throw new XmasRequestError("This person did not agree to emails or texts on the request form, so they can't be added to the list.", 409);

  const rows = await freshListRows();
  const existing = rows.find((row) => {
    const linked = Array.isArray(row.fields["Linked Lead"]) ? (row.fields["Linked Lead"] as string[]) : [];
    return linked.includes(id)
      || (email && emailKey(textField(row.fields, "Email")) === emailKey(email))
      || (phone && phoneKey(phone).length === 10 && phoneKey(textField(row.fields, "Phone")) === phoneKey(phone));
  });
  const stamp = new Date().toISOString();
  const note = `${stamp} Added from 12 Days request ${textField(f, "Offer Code")} (${by})`;

  if (existing) {
    const linked = Array.isArray(existing.fields["Linked Lead"]) ? (existing.fields["Linked Lead"] as string[]) : [];
    // Never turns a channel off and never clears an unsubscribe: it only adds consent the person gave.
    const fields: Record<string, unknown> = {
      "Linked Lead": [...new Set([...linked, id])],
      Notes: [textField(existing.fields, "Notes"), note].filter(Boolean).join("\n"),
      ...(emailOk ? { "Email Opt-in": true } : {}),
      ...(smsOk ? { "SMS Opt-in": true } : {}),
    };
    const response = await airtableFetch(`${CHRISTMAS_LIST_TABLE}/${existing.id}`, { method: "PATCH", body: JSON.stringify({ fields }) });
    if (!response.ok) throw new XmasRequestError(safeAirtableError(response.status), 503);
    refreshCaches();
    return { id, name, listId: existing.id, created: false };
  }

  const response = await airtableFetch(CHRISTMAS_LIST_TABLE, {
    method: "POST",
    // typecast creates the "12 Days Request" Source option the first time.
    body: JSON.stringify({
      typecast: true,
      records: [{ fields: {
        Name: name,
        ...(email ? { Email: email } : {}),
        ...(phone ? { Phone: phone } : {}),
        "Email Opt-in": emailOk,
        "SMS Opt-in": smsOk,
        "Consent Text Version": "12 Days request form",
        "Consent At": textField(f, "Lead Created At") || record.createdTime,
        Source: REQUEST_LIST_SOURCE,
        "First Touch": textField(f, "Offer Code"),
        "Linked Lead": [id],
        Notes: note,
      } }],
    }),
  });
  if (!response.ok) throw new XmasRequestError(safeAirtableError(response.status), 503);
  const created = (await response.json()) as { records?: { id: string }[] };
  refreshCaches();
  return { id, name, listId: created.records?.[0]?.id ?? "", created: true };
}
