// December 2026 Overview card: Lyra signups, 12 Days requests by day, gift-card requests and
// Christmas List counts. Pure so it is unit-tested; the server loader passes rows without PII.
import { XMAS_DAYS, XMAS_DAY_TITLES, xmasDayFromCode } from "./december";
import { LYRA_OFFER_CODE, LYRA_SOURCE } from "@/lib/lyra/campaign";

export const DECEMBER_STARTS_AT = "2026-12-01T00:00:00-05:00";
export const DECEMBER_ENDS_AT = "2027-01-01T00:00:00-05:00";

export type DecemberLeadRow = {
  createdAt: string;
  status: string;
  source: string;
  offerCode: string;
  leadType: string;
  lastContactedAt: string;
  giftCardBonus: number | null;
  giftCardStatus: string;
};

export type ChristmasListRow = { emailOptIn: boolean; smsOptIn: boolean; unsubscribedEmail: boolean; unsubscribedSms: boolean };

export type DecemberSummary = {
  lyraSignups: number;
  xmas: {
    today: number;
    total: number;
    days: { day: number; title: string; requests: number; contacted: number; booked: number }[];
  };
  giftCards: { requests: number; bonusRequested: number; bonusIssued: number };
  christmasList: { total: number; emailOptIns: number; smsOptIns: number; unsubscribed: number } | null;
  generatedAt: string;
};

const inDecember = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) && t >= Date.parse(DECEMBER_STARTS_AT) && t < Date.parse(DECEMBER_ENDS_AT);
};

/** "YYYY-MM-DD" of an instant in America/New_York. */
export const etDay = (value: Date | string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));

const lower = (value: string) => value.trim().toLowerCase();
const isBooked = (row: DecemberLeadRow) => lower(row.status) === "booked";
/** Staff have reached out: a contact date, or any status past "New" (Booked counts too). */
const isContacted = (row: DecemberLeadRow) => Boolean(row.lastContactedAt) || !["", "new"].includes(lower(row.status));
const GIFT_CARD_ISSUED = new Set(["issued", "completed"]);

export function buildDecemberSummary(
  leads: DecemberLeadRow[],
  christmasList: ChristmasListRow[] | null,
  now: Date,
): DecemberSummary {
  const today = etDay(now);
  const december = leads.filter((row) => inDecember(row.createdAt));

  const days = XMAS_DAYS.map((day) => ({ day, title: XMAS_DAY_TITLES[day], requests: 0, contacted: 0, booked: 0 }));
  let xmasToday = 0;
  for (const row of december) {
    const day = xmasDayFromCode(row.offerCode);
    if (!day) continue;
    const slot = days[day - 1];
    slot.requests += 1;
    if (isContacted(row)) slot.contacted += 1;
    if (isBooked(row)) slot.booked += 1;
    if (etDay(row.createdAt) === today) xmasToday += 1;
  }

  const giftCards = december.filter((row) => row.leadType === "Gift Card Lead");
  const sum = (rows: DecemberLeadRow[]) => Math.round(rows.reduce((total, row) => total + (row.giftCardBonus ?? 0), 0) * 100) / 100;

  return {
    lyraSignups: december.filter((row) => row.source.trim() === LYRA_SOURCE || row.offerCode.trim().toUpperCase() === LYRA_OFFER_CODE).length,
    xmas: { today: xmasToday, total: days.reduce((total, slot) => total + slot.requests, 0), days },
    giftCards: {
      requests: giftCards.length,
      bonusRequested: sum(giftCards),
      bonusIssued: sum(giftCards.filter((row) => GIFT_CARD_ISSUED.has(lower(row.giftCardStatus)))),
    },
    christmasList: christmasList
      ? {
          total: christmasList.length,
          emailOptIns: christmasList.filter((row) => row.emailOptIn && !row.unsubscribedEmail).length,
          smsOptIns: christmasList.filter((row) => row.smsOptIn && !row.unsubscribedSms).length,
          unsubscribed: christmasList.filter((row) => row.unsubscribedEmail || row.unsubscribedSms).length,
        }
      : null,
    generatedAt: now.toISOString(),
  };
}
