// What each card on /campaigns shows, built from the campaign summaries. Pure, so the
// numbers are unit-tested in tests/campaign-card-model.test.ts.
import type { CampaignSummary } from "@/lib/types/campaigns";
import { BLACK_FRIDAY_NAME, BLACK_FRIDAY_PATH, type BlackFridayCampaignSummary } from "@/lib/black-friday/campaign";
import { GIFT_CARDS_NAME, GIFT_CARDS_PATH, type GiftCardCampaignSummary } from "@/lib/gift-cards/campaign";
import { LYRA_NAME, LYRA_PATH, type LyraCampaignSummary } from "@/lib/lyra/campaign";
import { NMG_NAME, NMG_PATH, type NourishCampaignSummary } from "@/lib/nourish/campaign";
import { DEFAULT_CAMPAIGN_LABEL } from "@/lib/reactivation/model";
import { XMAS_BROAD_NAME, XMAS_BROAD_PATH, XMAS_LIST_NAME, XMAS_LIST_PATH, type XmasBroadSummary, type XmasListSummary } from "@/lib/xmas/campaign";
import { REACTIVATION_PATH, type ReactivationCampaignSummary } from "@/lib/reactivation/campaign";

export type CardIcon = "zap" | "branch" | "sparkles" | "gift" | "heart";
export type CampaignKind = "Automatic" | "Manual Enrollment";

export type CampaignCardModel = {
  key: string;
  name: string;
  description: string;
  href: string;
  status: string;
  type: CampaignKind;
  channels: string[];
  /** Extra chips after type + channels (e.g. "Bonus live"). */
  chips: string[];
  /** CSS colour for the accent strip, icon tile and ring. */
  accent: string;
  icon: CardIcon;
  headline: { value: number; label: string; format?: "usd" };
  ring: { percent: number; label: string };
  stats: [string, string][];
  lastActivity: string;
  /** Gently highlighted on /campaigns and listed first among its status (e.g. this week's event). */
  featured?: boolean;
};

/** Whole percent of part / total, 0 when there is nothing to measure. */
export function percent(part: number, total: number) {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

const n = (value: number) => value.toLocaleString("en-US");
export const usd = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value % 1 ? 2 : 0 });

export const ACCENTS = { blackFriday: "#B9786A", giftCards: "#C8A46A", lyra: "#A8545A", nourish: "#4F8A2B", reactivation: "#6F9A82", xmasBroad: "#8C2F39", xmasList: "#3F6B4F" } as const;

export function registryCard(c: CampaignSummary): CampaignCardModel {
  return {
    key: c.slug, name: c.name, description: c.description, href: `/campaigns/${c.slug}`, status: c.status, type: c.type,
    channels: c.channels, chips: [], accent: c.accent || "#C9A84C", icon: c.slug === "speed-to-lead" ? "zap" : "branch",
    headline: { value: c.totalLeads, label: c.totalLeads === 1 ? "lead" : "leads" },
    ring: { percent: percent(c.completedLeads, c.totalLeads), label: "completed" },
    stats: [["Active", n(c.activeLeads)], ["Completed", n(c.completedLeads)], ["Messages", n(c.messagesSent)]],
    lastActivity: c.lastActivity ?? "",
  };
}

export const BF_DESCRIPTION = "Hayden's members and patients by email and text, plus website Black Friday leads. Nov 23–30.";

export function blackFridayCard(bf: BlackFridayCampaignSummary): CampaignCardModel {
  const reachable = bf.steps[0]?.eligible ?? 0;
  return {
    key: "black-friday", name: BLACK_FRIDAY_NAME, description: BF_DESCRIPTION, href: BLACK_FRIDAY_PATH, status: bf.status, type: "Automatic",
    channels: ["Email", "SMS"], chips: ["Seasonal"], accent: ACCENTS.blackFriday, icon: "sparkles",
    headline: { value: bf.metrics.reached, label: "people reached" },
    ring: { percent: percent(bf.metrics.reached, reachable), label: "of the list" },
    stats: [["Contacts", n(bf.metrics.contacts)], ["Messages", n(bf.metrics.messagesSent)], ["Website leads", n(bf.metrics.websiteLeads)]],
    lastActivity: bf.lastActivity,
  };
}

export const GIFT_DESCRIPTION = "Gift card requests from the website. Buy $100+ Nov 27–30 and get 10% back.";

export function giftCardCard(g: GiftCardCampaignSummary): CampaignCardModel {
  const live = g.metrics.requests - g.metrics.cancelled;
  return {
    key: "gift-cards", name: GIFT_CARDS_NAME, description: GIFT_DESCRIPTION, href: GIFT_CARDS_PATH, status: g.status, type: "Automatic",
    channels: ["Email"], chips: [g.bonus === "Live" ? "Bonus live" : g.bonus === "Upcoming" ? "Bonus Nov 27–30" : "Bonus ended"],
    accent: ACCENTS.giftCards, icon: "gift",
    headline: { value: g.metrics.amountRequested, label: "requested", format: "usd" },
    ring: { percent: percent(g.metrics.paid + g.metrics.issued + g.metrics.completed, live), label: "fulfilled" },
    stats: [["Requests", n(g.metrics.requests)], ["Open", n(g.metrics.open)], ["Bonus promised", usd(g.metrics.bonusPromised)]],
    lastActivity: g.lastActivity,
  };
}

export const REACTIVATION_DESCRIPTION = "Three-step email follow-up that brings returning patients back.";

export function reactivationStatus(r: ReactivationCampaignSummary | null) {
  return r?.metrics.active ? "Active" : r?.paused ? "Paused" : "Idle";
}

export function reactivationCard(r: ReactivationCampaignSummary | null): CampaignCardModel {
  const m = r?.metrics;
  return {
    key: "reactivation", name: DEFAULT_CAMPAIGN_LABEL, description: REACTIVATION_DESCRIPTION, href: REACTIVATION_PATH, status: reactivationStatus(r), type: "Manual Enrollment",
    channels: ["Email"], chips: [], accent: ACCENTS.reactivation, icon: "heart",
    headline: { value: m?.total ?? 0, label: (m?.total ?? 0) === 1 ? "patient" : "patients" },
    ring: { percent: percent(m?.completed ?? 0, m?.total ?? 0), label: "completed" },
    stats: [["Active", n(m?.active ?? 0)], ["Emails sent", n(m?.email ?? 0)], ["Booked", n(m?.bookings ?? 0)]],
    lastActivity: r?.lastActivity ?? "",
  };
}

/** Black Friday gets the featured spotlight while it is running or about to run. */
export function showSpotlight(bf: BlackFridayCampaignSummary | null) {
  return !!bf && (bf.status === "Active" || bf.status === "Scheduled");
}

/** Count per status for the filter pills ("All" included). */
export function statusCounts(statuses: string[]) {
  const counts: Record<string, number> = { All: statuses.length };
  for (const s of statuses) counts[s] = (counts[s] ?? 0) + 1;
  return counts;
}

export const LYRA_DESCRIPTION = "Guests who joined the holiday list at Lyra Sarasota (Thu Dec 10), by QR code or the /lyra page. Dec 8–31.";

export function lyraCard(l: LyraCampaignSummary): CampaignCardModel {
  return {
    key: "lyra", name: LYRA_NAME, description: LYRA_DESCRIPTION, href: LYRA_PATH, status: l.status, type: "Automatic",
    channels: ["Email", "SMS"], chips: ["Event"], accent: ACCENTS.lyra, icon: "sparkles",
    headline: { value: l.metrics.leads, label: l.metrics.leads === 1 ? "lead" : "leads" },
    ring: { percent: percent(l.metrics.booked, l.metrics.leads), label: "booked" },
    stats: [["From QR", n(l.metrics.qr)], ["Email opt-ins", n(l.metrics.emailOptIns)], ["Text opt-ins", n(l.metrics.smsOptIns)]],
    lastActivity: l.lastActivity,
    featured: l.status === "Active",
  };
}

export const NMG_DESCRIPTION = "RSVPs for the free evening with The Elevated Plate (Fri Jan 15), from the website, the flyer QR code and Eventbrite.";

export function nourishCard(e: NourishCampaignSummary): CampaignCardModel {
  return {
    key: "nourish-move-glow", name: NMG_NAME, description: NMG_DESCRIPTION, href: NMG_PATH, status: e.status, type: "Automatic",
    channels: ["Email", "SMS"], chips: ["Event"], accent: ACCENTS.nourish, icon: "heart",
    headline: { value: e.metrics.registrations, label: e.metrics.registrations === 1 ? "registration" : "registrations" },
    ring: { percent: percent(e.metrics.booked, e.metrics.registrations), label: "booked" },
    stats: [["Seats", n(e.metrics.seats)], ["Qualified", n(e.metrics.qualified)], ["Eventbrite", n(e.metrics.eventbrite)]],
    lastActivity: e.lastActivity,
    featured: e.status === "Active",
  };
}

export const XMAS_BROAD_DESCRIPTION = "Texts and emails to the Black Friday audience pushing Christmas bookings. Dec 15, 18 and 23.";

export function xmasBroadCard(x: XmasBroadSummary): CampaignCardModel {
  return {
    key: "christmas-broad", name: XMAS_BROAD_NAME, description: XMAS_BROAD_DESCRIPTION, href: XMAS_BROAD_PATH, status: x.status, type: "Automatic",
    channels: ["Email", "SMS"], chips: ["Marketing", "Seasonal"], accent: ACCENTS.xmasBroad, icon: "sparkles",
    headline: { value: x.metrics.reached, label: "people reached" },
    ring: { percent: percent(x.metrics.reached, x.metrics.eligible), label: "of the list" },
    stats: [["Texts sent", n(x.metrics.textsSent)], ["Emails sent", n(x.metrics.emailsSent)], ["Unsubscribed", n(x.metrics.unsubscribed)]],
    lastActivity: x.lastActivity,
    featured: x.status === "Active",
  };
}

export const XMAS_LIST_DESCRIPTION = "Daily gift email and text to people who joined the Christmas list, plus request confirmations. Daily gifts Dec 14–25; all 12 open to request through Dec 31.";

export function xmasListCard(x: XmasListSummary): CampaignCardModel {
  return {
    key: "christmas-list", name: XMAS_LIST_NAME, description: XMAS_LIST_DESCRIPTION, href: XMAS_LIST_PATH, status: x.status, type: "Automatic",
    channels: ["Email", "SMS"], chips: ["Transactional"], accent: ACCENTS.xmasList, icon: "gift",
    headline: { value: x.metrics.members, label: x.metrics.members === 1 ? "subscriber" : "subscribers" },
    ring: x.today ? { percent: percent(x.metrics.todaySent, x.metrics.reachable), label: `day ${x.today} sent` } : { percent: percent(x.metrics.booked, x.metrics.requests), label: "booked" },
    stats: [["Days sent", `${x.metrics.daysSent} of 12`], ["Requests", n(x.metrics.requests)], ["Purchased", x.metrics.revenue ? usd(x.metrics.revenue) : n(x.metrics.purchased)]],
    lastActivity: x.lastActivity,
    featured: x.status === "Active",
  };
}
