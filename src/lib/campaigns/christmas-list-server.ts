import "server-only";
import { revalidateTag } from "next/cache";
import { airtableFetch, invalidateLeadsBaseCache, safeAirtableError, textField } from "@/lib/airtable/leads-base";
import { CHRISTMAS_LIST_TABLE } from "./december-server";

const RECORD_ID = /^rec[a-zA-Z0-9]{14}$/;
const TABLE_PATH = CHRISTMAS_LIST_TABLE;

export class ChristmasListError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/**
 * Email unsubscribe for a 12 Days Christmas List row (the link in the daily emails).
 * Returns null when the id is not on the list, so the caller can try the other tables.
 * Texts are untouched: SMS opt-out stays with STOP replies.
 */
export async function optOutChristmasListEmail(id: string, by: string) {
  if (!RECORD_ID.test(id)) return null;
  const found = await airtableFetch(`${TABLE_PATH}/${id}`, { cache: "no-store" });
  if (found.status === 404) return null;
  if (!found.ok) throw new ChristmasListError(safeAirtableError(found.status), 503);
  const record = (await found.json()) as { id: string; fields: Record<string, unknown> };
  const stamp = new Date().toISOString();
  const notes = [textField(record.fields, "Notes"), `${stamp} Email unsubscribed (${by})`].filter(Boolean).join("\n");
  const response = await airtableFetch(`${TABLE_PATH}/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ fields: { "Unsubscribed Email": true, Notes: notes } }),
  });
  if (!response.ok) throw new ChristmasListError(safeAirtableError(response.status), 503);
  invalidateLeadsBaseCache();
  try { revalidateTag("campaigns", { expire: 0 }); } catch { /* outside a request */ }
  return { id };
}
