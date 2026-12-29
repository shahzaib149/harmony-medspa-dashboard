import test from "node:test";
import assert from "node:assert/strict";
import { NMG_FORMULA, buildNourishCampaign, campaignStatus, partySize } from "../src/lib/nourish/campaign";
import { parseEventbriteRows, splitNewGuests } from "../src/lib/nourish/eventbrite";
import { nourishCard } from "../src/lib/campaigns/card-model";
import { buildLeadFormula } from "../src/lib/leads/query";
import type { Lead } from "../src/lib/leads/map-lead";

const lead = (over: Partial<Lead>): Lead =>
  ({
    id: "a", name: "Fictional Guest", createdAt: "2027-01-05T15:00:00Z", source: "Nourish Move Glow RSVP Page", offerCode: "NMG_2027_01_15",
    status: "New", lastContactedAt: "", utmMedium: "", emailConsent: false, smsConsent: false, duplicate: false, leadType: "Real Lead",
    treatment: "", message: "Nourish, Move & Glow RSVP (Jan 15) · attending: 2", ...over,
  }) as Lead;

test("runs Jan 4 to Jan 31 Eastern", () => {
  assert.equal(campaignStatus(new Date("2027-01-04T04:59:00Z")), "Scheduled");
  assert.equal(campaignStatus(new Date("2027-01-04T05:00:00Z")), "Active");
  assert.equal(campaignStatus(new Date("2027-02-01T05:00:00Z")), "Ended");
});

test("seats come from the RSVP message, one when it is missing", () => {
  assert.equal(partySize({ message: "x · attending: 4" }), 4);
  assert.equal(partySize({ message: "attending: 0" }), 1);
  assert.equal(partySize({ message: "" }), 1);
});

test("counts registrations, seats, origins and follow-up; spam and duplicates stay out", () => {
  const data = buildNourishCampaign([
    lead({ id: "a", treatment: "Nutrition", emailConsent: true }),
    lead({ id: "b", utmMedium: "qr", status: "Booked" }),
    lead({ id: "c", source: "Eventbrite", message: "attending: 3", status: "Contacted" }),
    lead({ id: "d", status: "Not Interested", treatment: "Nutrition" }),
    lead({ id: "e", leadType: "Spam" }),
    lead({ id: "f", duplicate: true }),
    lead({ id: "g", source: "Eventbrite", offerCode: "" }),
  ], [
    { leadId: "a", status: "sent", sentAt: "2027-01-05T15:01:00Z" },
    { leadId: "b", status: "rejected", sentAt: "2027-01-05T15:02:00Z" },
    { leadId: "zz", status: "sent", sentAt: "2027-01-09T15:02:00Z" },
  ], new Date("2027-01-06T12:00:00Z"));
  assert.equal(data.leads.length, 6);
  assert.deepEqual(data.metrics, { registrations: 4, seats: 7, website: 2, qr: 1, eventbrite: 1, emailOptIns: 1, smsOptIns: 0, qualified: 2, contacted: 3, booked: 1, messages: 1 });
  assert.equal(data.lastActivity, "2027-01-05T15:01:00Z");
  const card = nourishCard(data);
  assert.equal(card.headline.value, 4);
  assert.equal(card.ring.percent, 25);
});

test("Leads quick filter finds website and Eventbrite registrations", () => {
  assert.equal(buildLeadFormula(new URLSearchParams("view=all&offerCode=nourish")), NMG_FORMULA);
});

test("Eventbrite attendee export: tickets on one email become one registration", () => {
  const parsed = parseEventbriteRows([
    { "Order #": "1", "Order Date": "2026-12-28 10:22:13", "First Name": "Fictional", "Last Name": "One", Email: "One@Example.test", Quantity: "1", "Attendee Status": "Attending" },
    { "Order #": "1", "Order Date": "2026-12-28 10:22:13", "First Name": "Plus", "Last Name": "One", Email: "one@example.test", Quantity: "1", "Attendee Status": "Attending" },
    { "First Name": "Gone", Email: "gone@example.test", "Attendee Status": "Not Attending" },
    { "First Name": "No", "Last Name": "Contact" },
    { "First Name": "Bad", Email: "bad" },
    { "Buyer First Name": "Order", "Buyer Last Name": "Report", "Buyer Email": "two@example.test", "Ticket Quantity": "2", "Cell Phone": "941-555-0123", "Order Date": "1/3/27" },
  ]);
  assert.deepEqual(parsed.guests, [
    { name: "Fictional One", email: "one@example.test", phone: "", seats: 2, orderedAt: "2026-12-28T17:00:00.000Z" },
    { name: "Order Report", email: "two@example.test", phone: "+19415550123", seats: 2, orderedAt: "2027-01-03T17:00:00.000Z" },
  ]);
  assert.equal(parsed.cancelled, 1);
  assert.deepEqual(parsed.problems.map((p) => p.row), [5, 6]);
});

test("guests already registered by email or phone are skipped, never matched by name", () => {
  const guest = (email: string, phone = "") => ({ name: "Same Name", email, phone, seats: 1, orderedAt: "" });
  const { fresh, existing } = splitNewGuests([guest("a@example.test"), guest("b@example.test", "+19415550123"), guest("c@example.test")], [{ email: "A@example.test", phone: "" }, { email: "", phone: "(941) 555-0123" }]);
  assert.deepEqual(fresh.map((g) => g.email), ["c@example.test"]);
  assert.equal(existing.length, 2);
});
