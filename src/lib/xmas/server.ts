import "server-only";
import { unstable_cache } from "next/cache";
import { listRecords, textField, type AirtableRecord } from "@/lib/airtable/leads-base";
import { mapLead } from "@/lib/leads/map-lead";
import { BF_AUDIENCE_TABLE } from "@/lib/black-friday/campaign";
import { CHRISTMAS_LIST_TABLE } from "@/lib/campaigns/december-server";
import { XMAS_FILTER, decemberOfferFormula } from "@/lib/campaigns/december";
import {
  buildXmasBroad, buildXmasList, summarizeXmasBroad, summarizeXmasList,
  type BroadContact, type ListMember, type XmasBroadData, type XmasListData, type XmasPurchase,
} from "./campaign";

/** Same tags as the campaigns overview: lead writes and the Refresh button expire them. */
const TAGS = ["airtable-leads", "campaigns"];

function query(fields: string[], formula?: string) {
  const params = new URLSearchParams();
  fields.forEach((field) => params.append("fields[]", field));
  if (formula) params.set("filterByFormula", formula);
  return params;
}
const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

/* Card summaries read only the columns they count (no names). Email and Phone are read only to
   test that an address exists, the same rule the Make filters use. */
const AUDIENCE_COUNT_FIELDS = ["Email", "Phone", "Email OK", "SMS OK", "Unsubscribed", "Sent Steps", "Xmas Email Steps"];
const AUDIENCE_FIELDS = ["Name", "Segment", ...AUDIENCE_COUNT_FIELDS];
/* Email and Phone are read on the list and requests only to match a requester to the list. */
const LIST_COUNT_FIELDS = ["Email", "Phone", "Linked Lead", "Source", "Email Opt-in", "SMS Opt-in", "Unsubscribed Email", "Unsubscribed SMS", "Sent Steps", "Consent At"];
const LIST_FIELDS = ["Name", ...LIST_COUNT_FIELDS];
export const PURCHASE_FIELDS = ["Xmas Purchased", "Xmas Purchase Amount", "Xmas Purchased At"];
const REQUEST_COUNT_FIELDS = ["Offer Code", "Status", "Lead Created At", "Last Contacted At", "Email", "Phone", "Email Consent", "SMS Consent", ...PURCHASE_FIELDS];

export function purchaseOf(record: AirtableRecord): XmasPurchase {
  const amount = record.fields["Xmas Purchase Amount"];
  return {
    purchased: record.fields["Xmas Purchased"] === true,
    amount: typeof amount === "number" && Number.isFinite(amount) ? amount : null,
    purchasedAt: textField(record.fields, "Xmas Purchased At"),
  };
}

function mapContact(record: AirtableRecord): BroadContact {
  const f = record.fields;
  return {
    id: record.id,
    name: textField(f, "Name") || "Unnamed contact",
    segment: textField(f, "Segment"),
    email: textField(f, "Email"),
    phone: textField(f, "Phone"),
    emailOk: f["Email OK"] === true,
    smsOk: f["SMS OK"] === true,
    unsubscribed: f.Unsubscribed === true,
    sentSteps: list(f["Sent Steps"]),
    emailSteps: list(f["Xmas Email Steps"]),
  };
}

function mapMember(record: AirtableRecord): ListMember {
  const f = record.fields;
  return {
    id: record.id,
    name: textField(f, "Name") || "Unnamed subscriber",
    email: textField(f, "Email"),
    phone: textField(f, "Phone"),
    source: textField(f, "Source"),
    emailOptIn: f["Email Opt-in"] === true,
    smsOptIn: f["SMS Opt-in"] === true,
    unsubscribedEmail: f["Unsubscribed Email"] === true,
    unsubscribedSms: f["Unsubscribed SMS"] === true,
    sentSteps: list(f["Sent Steps"]),
    joinedAt: textField(f, "Consent At") || record.createdTime,
    linkedLeads: list(f["Linked Lead"]),
  };
}

async function loadBroad(full: boolean): Promise<XmasBroadData> {
  const records = await listRecords(BF_AUDIENCE_TABLE, query(full ? AUDIENCE_FIELDS : AUDIENCE_COUNT_FIELDS));
  return buildXmasBroad(records.map(mapContact));
}

async function loadList(full: boolean): Promise<XmasListData> {
  const formula = decemberOfferFormula(XMAS_FILTER) ?? undefined;
  const [members, leads] = await Promise.all([
    listRecords(CHRISTMAS_LIST_TABLE, query(full ? LIST_FIELDS : LIST_COUNT_FIELDS)),
    listRecords("Leads", full ? new URLSearchParams(formula ? { filterByFormula: formula } : {}) : query(REQUEST_COUNT_FIELDS, formula)),
  ]);
  return buildXmasList(members.map(mapMember), leads.map(mapLead), new Date(), Object.fromEntries(leads.map((record) => [record.id, purchaseOf(record)])));
}

export async function xmasBroadSummary() {
  return summarizeXmasBroad(await loadBroad(false));
}

export async function xmasListSummary() {
  return summarizeXmasList(await loadList(false));
}

export type XmasBroadWorkspace = XmasBroadData;
export type XmasListWorkspace = XmasListData;

export const cachedXmasBroadWorkspace = unstable_cache(() => loadBroad(true), ["xmas-broad-workspace-v1"], { tags: TAGS, revalidate: 120 });
export const cachedXmasListWorkspace = unstable_cache(() => loadList(true), ["xmas-list-workspace-v1"], { tags: TAGS, revalidate: 120 });
