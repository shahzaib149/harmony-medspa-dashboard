// 12 Days of Christmas 2026 (Dec 14–25): two campaigns on /campaigns.
//
// 1. Christmas Broad Send (marketing): Black Friday audience, texts (Make 7386278) and emails
//    (Make 7452697) on Dec 15, 18 and 23. Progress lives on BF Audience: Sent Steps holds
//    XMAS-Broad-n (texts) and Xmas Email Steps holds XMAS-BroadEmail-n (emails). A mark means the
//    send reached or attempted that person (a failed send is marked too, so re-runs never retry it).
// 2. 12 Days Christmas List (transactional): the daily gift email/text to list members
//    (Make 7386273; Christmas List 2026 Sent Steps XMAS-D01…D12) plus the confirmations sent to
//    leads who request a day's gift (Leads Offer Code XMAS26-Dnn).
//
// Pure functions only, unit-tested in tests/xmas-campaign.test.ts. Times are America/New_York.
import type { Lead } from "@/lib/leads/map-lead";
import { XMAS_DAYS, XMAS_DAY_TITLES, xmasDayFromCode } from "@/lib/campaigns/december";
import { etDay } from "@/lib/campaigns/december-summary";

export type XmasStatus = "Scheduled" | "Active" | "Ended";

const inRange = (now: Date, startsAt: string, endsAt: string): XmasStatus => {
  const t = now.getTime();
  if (t < Date.parse(startsAt)) return "Scheduled";
  return t < Date.parse(endsAt) ? "Active" : "Ended";
};
const lower = (value: string) => value.trim().toLowerCase();

/* ------------------------------------------------------------------ Broad send */

export const XMAS_BROAD_NAME = "Christmas Broad Send";
export const XMAS_BROAD_PATH = "/campaigns/christmas-broad";
export const XMAS_BROAD_STARTS_AT = "2026-12-15T00:00:00-05:00";
export const XMAS_BROAD_ENDS_AT = "2026-12-24T00:00:00-05:00";

export type BroadSend = {
  n: 1 | 2 | 3;
  date: string;
  label: string;
  smsStep: string;
  emailStep: string;
  /** Texts start at 10:00 AM ET, emails at 11:30 AM ET; catch-up runs stop at 4 PM / 5 PM ET. */
  textAt: string;
  emailAt: string;
  endsAt: string;
};

export const BROAD_SENDS: BroadSend[] = [
  { n: 1, date: "2026-12-15", label: "Tue Dec 15", smsStep: "XMAS-Broad-1", emailStep: "XMAS-BroadEmail-1", textAt: "2026-12-15T10:00:00-05:00", emailAt: "2026-12-15T11:30:00-05:00", endsAt: "2026-12-15T17:00:00-05:00" },
  { n: 2, date: "2026-12-18", label: "Fri Dec 18", smsStep: "XMAS-Broad-2", emailStep: "XMAS-BroadEmail-2", textAt: "2026-12-18T10:00:00-05:00", emailAt: "2026-12-18T11:30:00-05:00", endsAt: "2026-12-18T17:00:00-05:00" },
  { n: 3, date: "2026-12-23", label: "Wed Dec 23", smsStep: "XMAS-Broad-3", emailStep: "XMAS-BroadEmail-3", textAt: "2026-12-23T10:00:00-05:00", emailAt: "2026-12-23T11:30:00-05:00", endsAt: "2026-12-23T17:00:00-05:00" },
];

export type BroadContact = {
  id: string;
  name: string;
  segment: string;
  email: string;
  phone: string;
  emailOk: boolean;
  smsOk: boolean;
  unsubscribed: boolean;
  /** BF Audience Sent Steps (Black Friday steps and XMAS-Broad-n). */
  sentSteps: string[];
  /** BF Audience Xmas Email Steps (XMAS-BroadEmail-n). */
  emailSteps: string[];
};

/** Same rules as the Make filters: opted in, not unsubscribed, has the address. */
export const textEligible = (c: BroadContact) => c.smsOk && !c.unsubscribed && c.phone.trim() !== "";
export const emailEligible = (c: BroadContact) => c.emailOk && !c.unsubscribed && c.email.trim() !== "";
export const broadTexts = (c: BroadContact) => BROAD_SENDS.filter((s) => c.sentSteps.includes(s.smsStep)).map((s) => s.n);
export const broadEmails = (c: BroadContact) => BROAD_SENDS.filter((s) => c.emailSteps.includes(s.emailStep)).map((s) => s.n);
export const isReached = (c: BroadContact) => broadTexts(c).length > 0 || broadEmails(c).length > 0;

export type BroadSendState = "done" | "sending" | "next" | "upcoming";

export type XmasBroadData = {
  name: string;
  status: XmasStatus;
  contacts: BroadContact[];
  metrics: {
    contacts: number;
    eligible: number;
    textEligible: number;
    emailEligible: number;
    unsubscribed: number;
    textOff: number;
    emailOff: number;
    reached: number;
    textsSent: number;
    emailsSent: number;
  };
  sends: (BroadSend & { state: BroadSendState; texts: number; emails: number })[];
  next: { n: number; label: string; at: string } | null;
  lastActivity: string;
  generatedAt: string;
};

export type XmasBroadSummary = Omit<XmasBroadData, "contacts">;

export function buildXmasBroad(contacts: BroadContact[], now = new Date()): XmasBroadData {
  const t = now.getTime();
  const firstUpcoming = BROAD_SENDS.find((s) => t < Date.parse(s.textAt));
  const sends = BROAD_SENDS.map((s) => {
    const state: BroadSendState = t >= Date.parse(s.endsAt) ? "done" : t >= Date.parse(s.textAt) ? "sending" : s === firstUpcoming ? "next" : "upcoming";
    return {
      ...s,
      state,
      texts: contacts.filter((c) => c.sentSteps.includes(s.smsStep)).length,
      emails: contacts.filter((c) => c.emailSteps.includes(s.emailStep)).length,
    };
  });
  const started = sends.filter((s) => s.state === "done" || s.state === "sending");
  return {
    name: XMAS_BROAD_NAME,
    status: inRange(now, XMAS_BROAD_STARTS_AT, XMAS_BROAD_ENDS_AT),
    contacts: [...contacts].sort((a, b) => a.name.localeCompare(b.name)),
    metrics: {
      contacts: contacts.length,
      eligible: contacts.filter((c) => textEligible(c) || emailEligible(c)).length,
      textEligible: contacts.filter(textEligible).length,
      emailEligible: contacts.filter(emailEligible).length,
      unsubscribed: contacts.filter((c) => c.unsubscribed).length,
      textOff: contacts.filter((c) => !c.unsubscribed && !c.smsOk).length,
      emailOff: contacts.filter((c) => !c.unsubscribed && !c.emailOk).length,
      reached: contacts.filter(isReached).length,
      textsSent: sends.reduce((total, s) => total + s.texts, 0),
      emailsSent: sends.reduce((total, s) => total + s.emails, 0),
    },
    sends,
    next: firstUpcoming ? { n: firstUpcoming.n, label: firstUpcoming.label, at: firstUpcoming.textAt } : null,
    // The latest send that has started; Airtable keeps no per-mark timestamp.
    lastActivity: started.at(-1)?.textAt ?? "",
    generatedAt: now.toISOString(),
  };
}

export function summarizeXmasBroad(data: XmasBroadData): XmasBroadSummary {
  const { contacts: _contacts, ...summary } = data;
  void _contacts;
  return summary;
}

/* ------------------------------------------------------------------ Christmas list */

export const XMAS_LIST_NAME = "12 Days Christmas List";
export const XMAS_LIST_PATH = "/campaigns/christmas-list";
export const XMAS_LIST_STARTS_AT = "2026-12-14T00:00:00-05:00";
/** Extension: all 12 days can be requested on /christmas from Dec 26 through Dec 31. Daily sends still end Dec 25. */
export const XMAS_LIST_ENDS_AT = "2027-01-01T00:00:00-05:00";
/** Requests count from Dec 1 (the teaser), matching the Overview's December card. */
const REQUESTS_FROM = "2026-12-01T00:00:00-05:00";

export const xmasDayStep = (day: number) => `XMAS-D${String(day).padStart(2, "0")}`;
/** "YYYY-MM-DD" of day n: Day 1 is Mon Dec 14, Day 12 is Fri Dec 25. */
export const xmasDayDate = (day: number) => `2026-12-${String(13 + day).padStart(2, "0")}`;

/** The 12 Days day number open today (ET), or null outside Dec 14–25. */
export function xmasDayToday(now: Date) {
  const today = etDay(now);
  return XMAS_DAYS.find((day) => xmasDayDate(day) === today) ?? null;
}

export type ListMember = {
  id: string;
  name: string;
  email: string;
  phone: string;
  source: string;
  emailOptIn: boolean;
  smsOptIn: boolean;
  unsubscribedEmail: boolean;
  unsubscribedSms: boolean;
  sentSteps: string[];
  joinedAt: string;
  /** Christmas List "Linked Lead" record ids. */
  linkedLeads: string[];
};

/** Staff-entered purchase on a 12 Days request (Leads: Xmas Purchased / Amount / Purchased At). */
export type XmasPurchase = { purchased: boolean; amount: number | null; purchasedAt: string };
export type RequestState = XmasPurchase & { onList: boolean; canSubscribe: boolean };

const emailKey = (value: string) => value.trim().toLowerCase();
const phoneKey = (value: string) => value.replace(/\D/g, "").slice(-10);

/** A request lead is on the list when a row links to it, or shares its email or phone. */
export function isOnList(lead: Pick<Lead, "id" | "email" | "phone">, members: ListMember[]) {
  const email = emailKey(lead.email ?? "");
  const phone = phoneKey(lead.phone ?? "");
  return members.some((m) => m.linkedLeads.includes(lead.id)
    || (email !== "" && emailKey(m.email) === email)
    || (phone.length === 10 && phoneKey(m.phone) === phone));
}

export const canEmail = (m: ListMember) => m.emailOptIn && !m.unsubscribedEmail;
export const canText = (m: ListMember) => m.smsOptIn && !m.unsubscribedSms;
export const daysReceived = (m: ListMember) => XMAS_DAYS.filter((day) => m.sentSteps.includes(xmasDayStep(day)));
const isContacted = (l: Pick<Lead, "status" | "lastContactedAt">) => Boolean(l.lastContactedAt) || !["", "new"].includes(lower(l.status));
const isBooked = (l: Pick<Lead, "status">) => lower(l.status) === "booked";

export type XmasDayState = "done" | "today" | "upcoming";

/** One day's approved message copy (Airtable "12 Days Offers 2026"). */
export type XmasDayCopy = {
  day: number;
  title: string;
  emailSubject: string;
  emailPreheader: string;
  smsText: string;
  approved: boolean;
};

const SOURCE_LABELS: Record<string, string> = {
  "Website Calendar": "Website calendar",
  "Website Popup": "Website popup",
  "12 Days Request": "Gift request",
  "Lyra Event": "Lyra event",
};
/** Plain label for a Christmas List Source. */
export const sourceLabel = (source: string) => SOURCE_LABELS[source] ?? (source || "Unknown");
export const isLyra = (m: Pick<ListMember, "source">) => m.source === "Lyra Event";

/** Channels a member's messages went to: opted in and has the address. */
const emailChannel = (m: ListMember) => m.emailOptIn && m.email.trim() !== "";
const textChannel = (m: ListMember) => m.smsOptIn && m.phone.trim() !== "";

export type TimelineEntry = {
  key: string;
  kind: "joined" | "teaser" | "sent" | "upcoming";
  /** "YYYY-MM-DD" (ET) for days, an ISO time for "joined", "" for the teaser. */
  date: string;
  day: number | null;
  title: string;
  email: boolean;
  text: boolean;
  emailSubject: string;
  emailPreheader: string;
  smsText: string;
};

/** Messages received = the teaser plus each day marked in Sent Steps. */
export const messagesReceived = (m: ListMember) => daysReceived(m).length + (m.sentSteps.includes("XMAS-Teaser") ? 1 : 0);

/**
 * What one person got, oldest first: when they joined, the teaser, each day sent (with that
 * day's subject and text), then the days still to come if they can still be reached.
 * Sent Steps marks a day once for both channels, so channels follow the person's opt-ins.
 */
export function memberTimeline(m: ListMember, copy: XmasDayCopy[], now = new Date()): TimelineEntry[] {
  const byDay = new Map(copy.map((c) => [c.day, c]));
  const todayKey = etDay(now);
  const email = emailChannel(m);
  const text = textChannel(m);
  const entries: TimelineEntry[] = [{
    key: "joined", kind: "joined", date: m.joinedAt, day: null,
    title: `Joined from ${sourceLabel(m.source).toLowerCase()}`,
    email: false, text: false, emailSubject: "", emailPreheader: "", smsText: "",
  }];
  if (m.sentSteps.includes("XMAS-Teaser")) {
    entries.push({ key: "teaser", kind: "teaser", date: "", day: null, title: "Christmas teaser: the first gift opens Dec 14", email, text, emailSubject: "", emailPreheader: "", smsText: "" });
  }
  const reachable = canEmail(m) || canText(m);
  for (const day of XMAS_DAYS) {
    const c = byDay.get(day);
    const date = xmasDayDate(day);
    const sent = m.sentSteps.includes(xmasDayStep(day));
    if (!sent && (!reachable || date < todayKey)) continue;
    entries.push({
      key: `day-${day}`, kind: sent ? "sent" : "upcoming", date, day,
      title: `Day ${day}: ${c?.title || XMAS_DAY_TITLES[day]}`,
      email: sent ? email : canEmail(m) && email, text: sent ? text : canText(m) && text,
      emailSubject: c?.emailSubject ?? "", emailPreheader: c?.emailPreheader ?? "", smsText: c?.smsText ?? "",
    });
  }
  return entries;
}

export type XmasListData = {
  name: string;
  status: XmasStatus;
  members: ListMember[];
  requests: Lead[];
  /** Per request lead id: purchase and list membership. */
  requestState: Record<string, RequestState>;
  metrics: {
    members: number;
    reachable: number;
    emailOptIns: number;
    smsOptIns: number;
    unsubscribed: number;
    daysSent: number;
    messages: number;
    requests: number;
    contacted: number;
    booked: number;
    todaySent: number;
    purchased: number;
    revenue: number;
    requestersOnList: number;
  };
  sources: { source: string; count: number }[];
  days: { day: number; date: string; title: string; state: XmasDayState; sent: number; requests: number; booked: number; emailSubject: string; smsText: string; approved: boolean | null }[];
  /** Each day's message copy, for the messages drawer. */
  copy: XmasDayCopy[];
  today: number | null;
  lastActivity: string;
  generatedAt: string;
};

export type XmasListSummary = Omit<XmasListData, "members" | "requests" | "requestState" | "copy">;

export function buildXmasList(members: ListMember[], leads: Lead[], now = new Date(), purchases: Record<string, XmasPurchase> = {}, copy: XmasDayCopy[] = []): XmasListData {
  const copyByDay = new Map(copy.map((c) => [c.day, c]));
  const today = xmasDayToday(now);
  const todayKey = etDay(now);
  const requests = leads
    .filter((l) => xmasDayFromCode(l.offerCode) !== null && Date.parse(l.createdAt) >= Date.parse(REQUESTS_FROM))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const days = XMAS_DAYS.map((day) => {
    const date = xmasDayDate(day);
    const forDay = requests.filter((l) => xmasDayFromCode(l.offerCode) === day);
    return {
      day,
      date,
      title: copyByDay.get(day)?.title || XMAS_DAY_TITLES[day],
      emailSubject: copyByDay.get(day)?.emailSubject ?? "",
      smsText: copyByDay.get(day)?.smsText ?? "",
      approved: copyByDay.has(day) ? copyByDay.get(day)!.approved : null,
      state: (date < todayKey ? "done" : date === todayKey ? "today" : "upcoming") as XmasDayState,
      sent: members.filter((m) => m.sentSteps.includes(xmasDayStep(day))).length,
      requests: forDay.length,
      booked: forDay.filter(isBooked).length,
    };
  });
  const requestState: Record<string, RequestState> = {};
  for (const l of requests) {
    const p = purchases[l.id] ?? { purchased: false, amount: null, purchasedAt: "" };
    requestState[l.id] = { ...p, onList: isOnList(l, members), canSubscribe: Boolean((l.emailConsent && l.email) || (l.smsConsent && l.phone)) };
  }
  const states = Object.values(requestState);
  const sources = new Map<string, number>();
  for (const m of members) sources.set(m.source || "Unknown", (sources.get(m.source || "Unknown") ?? 0) + 1);
  const lastActivity = [...members.map((m) => m.joinedAt), ...requests.map((l) => l.createdAt)].filter(Boolean).sort().at(-1) ?? "";
  return {
    name: XMAS_LIST_NAME,
    status: inRange(now, XMAS_LIST_STARTS_AT, XMAS_LIST_ENDS_AT),
    members: [...members].sort((a, b) => b.joinedAt.localeCompare(a.joinedAt)),
    requests,
    requestState,
    metrics: {
      members: members.length,
      reachable: members.filter((m) => canEmail(m) || canText(m)).length,
      emailOptIns: members.filter(canEmail).length,
      smsOptIns: members.filter(canText).length,
      unsubscribed: members.filter((m) => m.unsubscribedEmail || m.unsubscribedSms).length,
      daysSent: days.filter((d) => d.sent > 0).length,
      messages: days.reduce((total, d) => total + d.sent, 0),
      requests: requests.length,
      contacted: requests.filter(isContacted).length,
      booked: requests.filter(isBooked).length,
      todaySent: today ? days[today - 1].sent : 0,
      purchased: states.filter((x) => x.purchased).length,
      revenue: Math.round(states.reduce((total, x) => total + (x.purchased ? x.amount ?? 0 : 0), 0) * 100) / 100,
      requestersOnList: states.filter((x) => x.onList).length,
    },
    sources: [...sources].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
    days,
    copy,
    today,
    lastActivity,
    generatedAt: now.toISOString(),
  };
}

export function summarizeXmasList(data: XmasListData): XmasListSummary {
  const { members: _members, requests: _requests, requestState: _state, copy: _copy, ...summary } = data;
  void _members; void _requests; void _state; void _copy;
  return summary;
}

export type PurchaseInput = { purchased: true; amount: number } | { purchased: false };

/** Parses the request body; amounts are dollars, 0–100,000, two decimals. */
export function parsePurchase(body: unknown): PurchaseInput | null {
  const input = body as { purchased?: unknown; amount?: unknown } | null;
  if (input?.purchased === false) return { purchased: false };
  if (input?.purchased !== true) return null;
  const amount = typeof input.amount === "number" ? input.amount : Number(String(input.amount ?? "").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(amount) || amount < 0 || amount > 100_000) return null;
  return { purchased: true, amount: Math.round(amount * 100) / 100 };
}
