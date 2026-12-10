import test from "node:test";
import assert from "node:assert/strict";
import { buildLeadFormula } from "../src/lib/leads/query";
import { decemberFilterLabel, parseXmasRequest, xmasDayCode, xmasDayFromCode } from "../src/lib/campaigns/december";
import { buildDecemberSummary, etDay, type DecemberLeadRow } from "../src/lib/campaigns/december-summary";

const row = (over: Partial<DecemberLeadRow>): DecemberLeadRow => ({
  createdAt: "2026-12-14T15:00:00Z", status: "New", source: "Website", offerCode: "", leadType: "Lead",
  lastContactedAt: "", giftCardBonus: null, giftCardStatus: "", ...over,
});

test("12 Days offer codes map to days 1-12 only", () => {
  assert.equal(xmasDayFromCode("XMAS26-D01"), 1);
  assert.equal(xmasDayFromCode(" xmas26-d12 "), 12);
  assert.equal(xmasDayFromCode("XMAS26-D13"), null);
  assert.equal(xmasDayFromCode("XMAS26-SIGNUP"), null);
  assert.equal(xmasDayCode(7), "XMAS26-D07");
});

test("Lyra and 12 Days quick filters build OR / prefix formulas; other codes stay exact", () => {
  const lyra = buildLeadFormula(new URLSearchParams("view=all&offerCode=lyra"));
  assert.equal(lyra, 'OR({Source}="Lyra Event Landing Page",{Offer Code}="LYRA_2026_12_10")');
  const xmas = buildLeadFormula(new URLSearchParams("view=all&offerCode=xmas"));
  assert.equal(xmas, 'LEFT(UPPER({Offer Code}&""),8)="XMAS26-D"');
  assert.equal(buildLeadFormula(new URLSearchParams("view=all&offerCode=XMAS26-D06")), '{Offer Code}="XMAS26-D06"');
  assert.equal(buildLeadFormula(new URLSearchParams("view=all&offerCode=BF2026")), '{Offer Code}="BF2026"');
  assert.equal(decemberFilterLabel("XMAS26-D06"), "12 Days · Day 6: Laser Hair Removal ×6");
  assert.equal(decemberFilterLabel("BF2026"), null);
});

test("request message is parsed; missing parts stay empty", () => {
  const parsed = parseXmasRequest("XMAS26-D06", "Day 6 Laser Hair Removal ×6 · option: Bikini · member: Y · price shown: $714.00");
  assert.deepEqual(parsed, { day: 6, title: "Laser Hair Removal ×6", option: "Bikini", member: "Yes", priceShown: "$714.00" });
  const bare = parseXmasRequest("XMAS26-D01", "");
  assert.deepEqual(bare, { day: 1, title: "RHA® Filler", option: "", member: "", priceShown: "" });
  assert.equal(parseXmasRequest("BF2026", "anything"), null);
});

test("December summary counts by day, today (ET), Lyra and gift cards", () => {
  const now = new Date("2026-12-19T20:00:00Z"); // Dec 19, 3 PM ET
  const leads = [
    row({ offerCode: "XMAS26-D06", createdAt: "2026-12-19T14:00:00Z" }),
    row({ offerCode: "XMAS26-D06", createdAt: "2026-12-19T15:00:00Z", status: "Booked" }),
    row({ offerCode: "XMAS26-D01", createdAt: "2026-12-14T14:00:00Z", lastContactedAt: "2026-12-14T16:00:00Z" }),
    row({ offerCode: "XMAS26-D05", createdAt: "2026-12-19T04:30:00Z" }), // Dec 18, 11:30 PM ET: not today
    row({ source: "Lyra Event Landing Page", offerCode: "LYRA_2026_12_10", createdAt: "2026-12-10T23:00:00Z" }),
    row({ leadType: "Gift Card Lead", giftCardBonus: 15, giftCardStatus: "Requested", createdAt: "2026-12-03T15:00:00Z" }),
    row({ leadType: "Gift Card Lead", giftCardBonus: 20, giftCardStatus: "Issued", createdAt: "2026-12-05T15:00:00Z" }),
    row({ leadType: "Gift Card Lead", giftCardBonus: 30, giftCardStatus: "Issued", createdAt: "2026-11-29T15:00:00Z" }), // November
  ];
  const list = [
    { emailOptIn: true, smsOptIn: true, unsubscribedEmail: false, unsubscribedSms: false },
    { emailOptIn: true, smsOptIn: false, unsubscribedEmail: true, unsubscribedSms: false },
  ];
  const summary = buildDecemberSummary(leads, list, now);
  assert.equal(summary.xmas.total, 4);
  assert.equal(summary.xmas.today, 2);
  assert.deepEqual(summary.xmas.days[5], { day: 6, title: "Laser Hair Removal ×6", requests: 2, contacted: 1, booked: 1 });
  assert.deepEqual(summary.xmas.days[0], { day: 1, title: "RHA® Filler", requests: 1, contacted: 1, booked: 0 });
  assert.equal(summary.lyraSignups, 1);
  assert.deepEqual(summary.giftCards, { requests: 2, bonusRequested: 35, bonusIssued: 20 });
  assert.deepEqual(summary.christmasList, { total: 2, emailOptIns: 1, smsOptIns: 1, unsubscribed: 1 });
  assert.equal(etDay("2026-12-19T04:30:00Z"), "2026-12-18");
  assert.equal(buildDecemberSummary([], null, now).christmasList, null);
});
