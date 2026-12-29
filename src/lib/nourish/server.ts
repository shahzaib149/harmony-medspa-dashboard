import "server-only";
import { revalidateTag, unstable_cache } from "next/cache";
import { AirtableRequestError, parseAirtableErrorResponse } from "@/lib/airtable/nurture-enrollment";
import { chunkAirtableRecords } from "@/lib/airtable/batch";
import { airtableFetch, invalidateLeadsBaseCache, listRecords, textField } from "@/lib/airtable/leads-base";
import { mapLead } from "@/lib/leads/map-lead";
import { MESSAGE_LOG_FIELDS, MESSAGE_LOG_FIELDS_WITH_BODY, dateValue, mapMessageLog, messageLogQuery, sequenceFormula } from "@/lib/campaigns/message-log";
import type { MessageLog } from "@/types/message-log";
import { NMG_EVENTBRITE_SOURCE, NMG_FORMULA, NMG_OFFER_CODE, NMG_SEQUENCE, buildNourishCampaign, summarizeNourish, type NourishCampaignData } from "./campaign";
import { splitNewGuests, type EventbriteGuest } from "./eventbrite";

/** Same tags as the campaigns overview: lead writes and the Refresh button expire them. */
const TAGS = ["airtable-leads", "campaigns"];
export type NourishWorkspace = NourishCampaignData & { conversations: MessageLog[] };

async function loadNourish(withBody: boolean): Promise<NourishWorkspace> {
  const [records, messages] = await Promise.all([
    listRecords("Leads", new URLSearchParams({ filterByFormula: NMG_FORMULA })),
    listRecords("Message Log", messageLogQuery(sequenceFormula([NMG_SEQUENCE]), withBody ? MESSAGE_LOG_FIELDS_WITH_BODY : MESSAGE_LOG_FIELDS)),
  ]);
  const leads = records.map(mapLead);
  const leadMap = new Map(leads.map((lead) => [lead.id, lead]));
  const all = messages.map((record) => mapMessageLog(record, leadMap)).sort((a, b) => dateValue(b.sentAt) - dateValue(a.sentAt));
  const data = buildNourishCampaign(leads, all.map((m) => ({ leadId: m.recipientLeadId ?? "", status: m.rawDeliveryStatus ?? "", sentAt: m.sentAt ?? m.createdTime })));
  return { ...data, conversations: all.filter((m) => m.recipientLeadId && leadMap.has(m.recipientLeadId)) };
}

export const nourishSummary = async () => summarizeNourish(await loadNourish(false));
export const cachedNourishWorkspace = unstable_cache(() => loadNourish(true), ["nourish-workspace-v1"], { tags: TAGS, revalidate: 120 });

export type EventbriteImportResult = { created: number; alreadyRegistered: number; notSaved: number };

/**
 * Adds Eventbrite guests as registrations for this event. Sends nothing: no webhook, no email, no text.
 * Consent stays off because an Eventbrite ticket is not consent to Harmony marketing.
 * People already registered for this event (same email or phone) are skipped, so a newer export can be re-uploaded.
 */
export async function importEventbriteGuests(guests: EventbriteGuest[]): Promise<EventbriteImportResult> {
  const records = await listRecords("Leads", new URLSearchParams({ filterByFormula: NMG_FORMULA }), { forceRefresh: true });
  const { fresh, existing } = splitNewGuests(guests, records.map((r) => ({ email: textField(r.fields, "Email"), phone: textField(r.fields, "Phone") })));
  const now = new Date().toISOString();
  let created = 0;
  try {
    for (const batch of chunkAirtableRecords(fresh)) {
      const response = await airtableFetch("Leads", {
        method: "POST",
        body: JSON.stringify({ records: batch.map((g) => ({ fields: {
          Name: g.name,
          ...(g.email ? { Email: g.email } : {}),
          ...(g.phone ? { Phone: g.phone } : {}),
          Message: `Nourish, Move & Glow RSVP (Jan 15) · attending: ${g.seats}`,
          Source: NMG_EVENTBRITE_SOURCE,
          "Offer Code": NMG_OFFER_CODE,
          Status: "New",
          "Lead Type": "Real Lead",
          "Is Real Lead": true,
          "Classification Method": "Rule",
          "Lead Created At": g.orderedAt || now,
          Notes: "Imported from Eventbrite. No marketing consent on file.",
        } })) }),
      });
      if (!response.ok) throw new AirtableRequestError(await parseAirtableErrorResponse(response));
      created += batch.length;
    }
  } catch (error) {
    // Earlier batches are saved; re-uploading the same file adds only the rest.
    if (!created) throw error;
    console.error("[campaigns] eventbrite import stopped early", error);
  } finally {
    if (created) {
      invalidateLeadsBaseCache();
      revalidateTag("campaigns", { expire: 0 });
    }
  }
  return { created, alreadyRegistered: existing.length, notSaved: fresh.length - created };
}
