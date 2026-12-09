// Lyra Holiday Glow & Shop (Thu Dec 10, 2026): website /lyra → Make 7355260 → Leads.
// A lead belongs to the campaign when Source = "Lyra Event Landing Page" OR Offer Code = "LYRA_2026_12_10",
// created Dec 8–31 (America/New_York). QR visits are tagged utm_medium=qr by the flyer link (/lyra?qr=1).
// Pure functions only, so they are unit-tested in tests/lyra-campaign.test.ts.
import type { Lead } from "@/lib/leads/map-lead";

export const LYRA_PATH = "/campaigns/lyra";
export const LYRA_NAME = "Lyra Holiday Glow & Shop (Dec 10)";
export const LYRA_SOURCE = "Lyra Event Landing Page";
export const LYRA_OFFER_CODE = "LYRA_2026_12_10";
export const LYRA_SEQUENCE = "Lyra Event 2026";
export const LYRA_STARTS_AT = "2026-12-08T00:00:00-05:00";
export const LYRA_ENDS_AT = "2027-01-01T00:00:00-05:00";
export const LYRA_EVENT_AT = "2026-12-10T17:00:00-05:00";

/** Airtable filter for the Leads table; the date window is applied in code (see inWindow). */
export const LYRA_FORMULA = `OR({Source}="${LYRA_SOURCE}",{Offer Code}="${LYRA_OFFER_CODE}")`;

export type LyraMessage = { id: string; leadIds: string[]; channel: string; status: string; sentAt: string };

export type LyraCampaignData = {
  name: string;
  status: "Scheduled" | "Active" | "Ended";
  leads: Lead[];
  metrics: {
    leads: number;
    emailOptIns: number;
    smsOptIns: number;
    bothOptIns: number;
    qr: number;
    direct: number;
    contacted: number;
    booked: number;
    messages: number;
  };
  lastActivity: string;
  generatedAt: string;
};

export type LyraCampaignSummary = Omit<LyraCampaignData, "leads">;

export const isLyraLead = (lead: Pick<Lead, "source" | "offerCode">) =>
  lead.source.trim() === LYRA_SOURCE || lead.offerCode.trim().toUpperCase() === LYRA_OFFER_CODE;

export function inWindow(iso: string) {
  const t = Date.parse(iso);
  return Number.isFinite(t) && t >= Date.parse(LYRA_STARTS_AT) && t < Date.parse(LYRA_ENDS_AT);
}

export const isQr = (lead: Pick<Lead, "utmMedium">) => lead.utmMedium.trim().toLowerCase() === "qr";
/** Staff have reached out: any status past "New" (Booked counts as contacted too). */
export const isContacted = (lead: Pick<Lead, "status" | "lastContactedAt">) =>
  Boolean(lead.lastContactedAt) || !["", "new"].includes(lead.status.trim().toLowerCase());
export const isBooked = (lead: Pick<Lead, "status">) => lead.status.trim().toLowerCase() === "booked";

export function campaignStatus(now: Date): LyraCampaignData["status"] {
  const t = now.getTime();
  if (t < Date.parse(LYRA_STARTS_AT)) return "Scheduled";
  return t < Date.parse(LYRA_ENDS_AT) ? "Active" : "Ended";
}

export function buildLyraCampaign(allLeads: Lead[], messages: LyraMessage[], now = new Date()): LyraCampaignData {
  const leads = allLeads.filter((lead) => isLyraLead(lead) && inWindow(lead.createdAt));
  const ids = new Set(leads.map((lead) => lead.id));
  const sent = messages.filter((m) => m.leadIds.some((id) => ids.has(id)) && !/fail|reject|bounce|invalid|error/i.test(m.status));
  const qr = leads.filter(isQr).length;
  const lastActivity = [...leads.map((l) => l.createdAt), ...sent.map((m) => m.sentAt)].filter(Boolean).sort().at(-1) ?? "";
  return {
    name: LYRA_NAME,
    status: campaignStatus(now),
    leads: [...leads].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    metrics: {
      leads: leads.length,
      emailOptIns: leads.filter((l) => l.emailConsent).length,
      smsOptIns: leads.filter((l) => l.smsConsent).length,
      bothOptIns: leads.filter((l) => l.emailConsent && l.smsConsent).length,
      qr,
      direct: leads.length - qr,
      contacted: leads.filter(isContacted).length,
      booked: leads.filter(isBooked).length,
      messages: sent.length,
    },
    lastActivity,
    generatedAt: now.toISOString(),
  };
}

export function summarizeLyra(data: LyraCampaignData): LyraCampaignSummary {
  const { name, status, metrics, lastActivity, generatedAt } = data;
  return { name, status, metrics, lastActivity, generatedAt };
}
