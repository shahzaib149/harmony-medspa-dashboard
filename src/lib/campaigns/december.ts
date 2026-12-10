// December 2026 campaigns: Lyra event (Dec 10) and the 12 Days of Christmas (Dec 14–25).
// Pure helpers only, shared by the Leads filters, the lead detail panel and the Overview card.

import { LYRA_FORMULA } from "@/lib/lyra/campaign";

export const XMAS_SOURCE = "12 Days of Christmas";
export const XMAS_DAY_PREFIX = "XMAS26-D";

/** Quick-filter tokens for ?offerCode=. Real codes never look like these. */
export const LYRA_FILTER = "lyra";
export const XMAS_FILTER = "xmas";

/** Day titles, copied from the website's 12 Days offers (lib/xmas/offers.server.ts). */
export const XMAS_DAY_TITLES: Record<number, string> = {
  1: "RHA® Filler",
  2: "Holiday Skincare Bundles",
  3: "RF Microneedling, Face ×3",
  4: "Glo2Facial™ Duo",
  5: "Daxxify®, 50 units",
  6: "Laser Hair Removal ×6",
  7: "Hormone Optimization Exam",
  8: "IPL Photofacial ×3",
  9: "Sculptra®, two vials",
  10: "VIP Beauty Bank + Travel Skincare Gift",
  11: "Signature Facial Trio",
  12: "Fractional CO2, Face ×3",
};

export const XMAS_DAYS = Array.from({ length: 12 }, (_, i) => i + 1);

export const xmasDayCode = (day: number) => `${XMAS_DAY_PREFIX}${String(day).padStart(2, "0")}`;

/** Day number for an XMAS26-Dnn offer code, or null. */
export function xmasDayFromCode(code: string | null | undefined): number | null {
  const match = /^XMAS26-D(\d{2})$/.exec((code ?? "").trim().toUpperCase());
  if (!match) return null;
  const day = Number(match[1]);
  return day >= 1 && day <= 12 ? day : null;
}

/** Airtable formula for the Lyra and 12 Days quick filters; null for any other value. */
export function decemberOfferFormula(value: string): string | null {
  if (value === LYRA_FILTER) return LYRA_FORMULA;
  if (value === XMAS_FILTER) return `LEFT(UPPER({Offer Code}&""),${XMAS_DAY_PREFIX.length})="${XMAS_DAY_PREFIX}"`;
  return null;
}

export function decemberFilterLabel(value: string): string | null {
  if (value === LYRA_FILTER) return "Lyra Dec 10";
  if (value === XMAS_FILTER) return "12 Days (all days)";
  const day = xmasDayFromCode(value);
  return day ? `12 Days · Day ${day}: ${XMAS_DAY_TITLES[day]}` : null;
}

export type XmasRequest = { day: number; title: string; option: string; member: string; priceShown: string };

/**
 * Reads the website's request Message: "Day n {title} · option: … · member: Y/N · price shown: $x".
 * Missing parts come back empty rather than guessed.
 */
export function parseXmasRequest(offerCode: string | null | undefined, message: string | null | undefined): XmasRequest | null {
  const day = xmasDayFromCode(offerCode);
  if (!day) return null;
  const parts = (message ?? "").split("·").map((part) => part.trim());
  const pick = (label: string) => {
    const hit = parts.find((part) => part.toLowerCase().startsWith(`${label}:`));
    return hit ? hit.slice(label.length + 1).trim() : "";
  };
  const member = pick("member").toUpperCase();
  return {
    day,
    title: XMAS_DAY_TITLES[day],
    option: pick("option"),
    member: member === "Y" ? "Yes" : member === "N" ? "No" : member,
    priceShown: pick("price shown"),
  };
}
