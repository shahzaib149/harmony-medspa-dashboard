import "server-only";
import { unstable_cache } from "next/cache";
import { listRecords } from "@/lib/airtable/leads-base";
import { mapLead } from "@/lib/leads/map-lead";
import { MESSAGE_LOG_FIELDS, MESSAGE_LOG_FIELDS_WITH_BODY, dateValue, mapMessageLog, messageLogQuery, sequenceFormula } from "@/lib/campaigns/message-log";
import type { MessageLog } from "@/types/message-log";
import { LYRA_FORMULA, LYRA_SEQUENCE, buildLyraCampaign, summarizeLyra, type LyraCampaignData, type LyraMessage } from "./campaign";

/** Same tags as the campaigns overview: lead writes and the Refresh button expire them. */
const TAGS = ["airtable-leads", "campaigns"];
const byNewest = (a: MessageLog, b: MessageLog) => dateValue(b.sentAt) - dateValue(a.sentAt);

export type LyraWorkspace = LyraCampaignData & { conversations: MessageLog[] };

async function loadLyra(withBody: boolean): Promise<LyraWorkspace> {
  const [records, messages] = await Promise.all([
    listRecords("Leads", new URLSearchParams({ filterByFormula: LYRA_FORMULA })),
    listRecords("Message Log", messageLogQuery(sequenceFormula([LYRA_SEQUENCE]), withBody ? MESSAGE_LOG_FIELDS_WITH_BODY : MESSAGE_LOG_FIELDS)),
  ]);
  const leads = records.map(mapLead);
  const leadMap = new Map(leads.map((lead) => [lead.id, lead]));
  const all = messages.map((record) => mapMessageLog(record, leadMap)).sort(byNewest);
  const lyraMessages: LyraMessage[] = all.map((m) => ({ id: m.id, leadIds: m.recipientLeadId ? [m.recipientLeadId] : [], channel: m.channel, status: m.rawDeliveryStatus ?? "", sentAt: m.sentAt ?? m.createdTime }));
  const data = buildLyraCampaign(leads, lyraMessages);
  const ids = new Set(data.leads.map((lead) => lead.id));
  return { ...data, conversations: all.filter((m) => m.recipientLeadId && ids.has(m.recipientLeadId)) };
}

export async function lyraSummary() {
  return summarizeLyra(await loadLyra(false));
}

export const cachedLyraWorkspace = unstable_cache(() => loadLyra(true), ["lyra-workspace-v1"], { tags: TAGS, revalidate: 120 });
