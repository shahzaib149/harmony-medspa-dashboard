import "server-only";
import { unstable_cache } from "next/cache";
import { listRecords } from "@/lib/airtable/leads-base";
import { mapLead } from "@/lib/leads/map-lead";
import { GIFT_CARD_FORMULA } from "@/lib/leads/classification";
import { LYRA_FORMULA } from "@/lib/lyra/campaign";
import { decemberOfferFormula, XMAS_FILTER } from "./december";
import { DECEMBER_STARTS_AT, buildDecemberSummary, type ChristmasListRow, type DecemberSummary } from "./december-summary";

/** Christmas List 2026 (Leads base). */
export const CHRISTMAS_LIST_TABLE = "tbltHQLVV2jICNyC1";

/** Only the columns the card counts: no names, emails or phones leave Airtable. */
const LEAD_FIELDS = ["Status", "Source", "Offer Code", "Lead Type", "Lead Created At", "Last Contacted At", "Gift Card Bonus", "Gift Card Status"];
const LIST_FIELDS = ["Email Opt-in", "SMS Opt-in", "Unsubscribed Email", "Unsubscribed SMS"];

function query(fields: string[], formula?: string) {
  const params = new URLSearchParams();
  fields.forEach((field) => params.append("fields[]", field));
  if (formula) params.set("filterByFormula", formula);
  return params;
}

async function loadDecember(): Promise<DecemberSummary> {
  const since = `NOT(IS_BEFORE({Lead Created At},DATETIME_PARSE("${new Date(DECEMBER_STARTS_AT).toISOString().slice(0, 19).replace("T", " ")}")))`;
  const campaigns = `OR(${LYRA_FORMULA},${decemberOfferFormula(XMAS_FILTER)},${GIFT_CARD_FORMULA})`;
  const [leadRecords, listRecordsResult] = await Promise.all([
    listRecords("Leads", query(LEAD_FIELDS, `AND(${since},${campaigns})`)),
    // A missing Christmas List table should not hide the lead counts.
    listRecords(CHRISTMAS_LIST_TABLE, query(LIST_FIELDS)).catch(() => null),
  ]);
  const leads = leadRecords.map(mapLead).map((lead) => ({
    createdAt: lead.createdAt,
    status: lead.status,
    source: lead.source,
    offerCode: lead.offerCode,
    leadType: lead.leadType,
    lastContactedAt: lead.lastContactedAt,
    giftCardBonus: lead.giftCardBonus,
    giftCardStatus: lead.giftCardStatus,
  }));
  const list: ChristmasListRow[] | null = listRecordsResult
    ? listRecordsResult.map((record) => ({
        emailOptIn: record.fields["Email Opt-in"] === true,
        smsOptIn: record.fields["SMS Opt-in"] === true,
        unsubscribedEmail: record.fields["Unsubscribed Email"] === true,
        unsubscribedSms: record.fields["Unsubscribed SMS"] === true,
      }))
    : null;
  return buildDecemberSummary(leads, list, new Date());
}

/** About 60 s server-side, like the rest of the Overview; lead writes expire it via the same tags. */
export const cachedDecemberSummary = unstable_cache(loadDecember, ["december-summary-v1"], {
  tags: ["airtable-leads", "campaigns"],
  revalidate: 60,
});
