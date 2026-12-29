// Nourish, Move & Glow (Fri Jan 15, 2027): website /nourish-move-glow → Make → Leads, plus Eventbrite CSV imports.
// A registration belongs to the campaign when Offer Code = "NMG_2027_01_15" or Source = "Nourish Move Glow RSVP Page".
// Pure functions only, so they are unit-tested in tests/nourish-campaign.test.ts.
import type { Lead } from "@/lib/leads/map-lead";
import { isContacted, isBooked, isQr } from "@/lib/lyra/campaign";
export { isContacted, isBooked, isQr };

export const NMG_PATH = "/campaigns/nourish-move-glow";
export const NMG_NAME = "Nourish, Move & Glow (Jan 15)";
export const NMG_SOURCE = "Nourish Move Glow RSVP Page";
export const NMG_EVENTBRITE_SOURCE = "Eventbrite";
export const NMG_OFFER_CODE = "NMG_2027_01_15";
export const NMG_SEQUENCE = "Nourish Move Glow 2027";
/** Quick-filter token for ?offerCode= on Leads. */
export const NMG_FILTER = "nourish";
export const NMG_STARTS_AT = "2027-01-04T00:00:00-05:00";
export const NMG_EVENT_AT = "2027-01-15T17:00:00-05:00";
/** Two weeks of follow-up after the event, then the card reads Ended. */
export const NMG_ENDS_AT = "2027-02-01T00:00:00-05:00";

export const NMG_FORMULA = `OR({Source}="${NMG_SOURCE}",{Offer Code}="${NMG_OFFER_CODE}")`;

export type NourishMessage = { leadId: string; status: string; sentAt: string };
export type NourishOrigin = "eventbrite" | "qr" | "website";
export type NourishCampaignData = {
  name: string;
  status: "Scheduled" | "Active" | "Ended";
  leads: Lead[];
  metrics: {
    registrations: number;
    seats: number;
    website: number;
    qr: number;
    eventbrite: number;
    emailOptIns: number;
    smsOptIns: number;
    qualified: number;
    contacted: number;
    booked: number;
    messages: number;
  };
  lastActivity: string;
  generatedAt: string;
};
export type NourishCampaignSummary = Omit<NourishCampaignData, "leads">;

const lower = (value: string) => value.trim().toLowerCase();

export const isNourishLead = (lead: Pick<Lead, "source" | "offerCode">) =>
  lead.source.trim() === NMG_SOURCE || lead.offerCode.trim().toUpperCase() === NMG_OFFER_CODE;

export const originOf = (lead: Pick<Lead, "source" | "utmMedium">): NourishOrigin =>
  lead.source.trim() === NMG_EVENTBRITE_SOURCE ? "eventbrite" : isQr(lead) ? "qr" : "website";

export const ORIGIN_LABEL: Record<NourishOrigin, string> = { eventbrite: "Eventbrite", qr: "Flyer QR", website: "Website" };

/** Seats asked for, read from "… · attending: N". One when the message was edited or is missing. */
export function partySize(lead: Pick<Lead, "message">) {
  const seats = Number(/attending:\s*(\d{1,2})/i.exec(lead.message)?.[1] ?? 1);
  return seats > 0 ? seats : 1;
}

/** Spam, duplicates and people marked Not a Lead stay in the list but out of every count. */
export const isCounted = (lead: Pick<Lead, "status" | "duplicate" | "leadType">) =>
  !lead.duplicate && !["duplicate", "not a lead"].includes(lower(lead.status)) && !["spam", "solicitor", "job seeker"].includes(lower(lead.leadType));

/** Qualified: asked about a Harmony service on the form (or staff filled it in), or already booked. */
export const isQualified = (lead: Pick<Lead, "treatment" | "status">) =>
  isBooked(lead) || (Boolean(lead.treatment.trim()) && lower(lead.status) !== "not interested");

export function campaignStatus(now: Date): NourishCampaignData["status"] {
  const t = now.getTime();
  if (t < Date.parse(NMG_STARTS_AT)) return "Scheduled";
  return t < Date.parse(NMG_ENDS_AT) ? "Active" : "Ended";
}

export function buildNourishCampaign(allLeads: Lead[], messages: NourishMessage[], now = new Date()): NourishCampaignData {
  const leads = allLeads.filter(isNourishLead).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const counted = leads.filter(isCounted);
  const ids = new Set(leads.map((lead) => lead.id));
  const sent = messages.filter((m) => ids.has(m.leadId) && !/fail|reject|bounce|invalid|error/i.test(m.status));
  const from = (origin: NourishOrigin) => counted.filter((l) => originOf(l) === origin).length;
  return {
    name: NMG_NAME,
    status: campaignStatus(now),
    leads,
    metrics: {
      registrations: counted.length,
      // "Not Interested" is how staff record a cancellation, so the seat is released.
      seats: counted.filter((l) => lower(l.status) !== "not interested").reduce((total, l) => total + partySize(l), 0),
      website: from("website"),
      qr: from("qr"),
      eventbrite: from("eventbrite"),
      emailOptIns: counted.filter((l) => l.emailConsent).length,
      smsOptIns: counted.filter((l) => l.smsConsent).length,
      qualified: counted.filter(isQualified).length,
      contacted: counted.filter(isContacted).length,
      booked: counted.filter(isBooked).length,
      messages: sent.length,
    },
    lastActivity: [...leads.map((l) => l.createdAt), ...sent.map((m) => m.sentAt)].filter(Boolean).sort().at(-1) ?? "",
    generatedAt: now.toISOString(),
  };
}

export function summarizeNourish({ name, status, metrics, lastActivity, generatedAt }: NourishCampaignData): NourishCampaignSummary {
  return { name, status, metrics, lastActivity, generatedAt };
}
