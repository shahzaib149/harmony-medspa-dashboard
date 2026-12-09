import test from "node:test";
import assert from "node:assert/strict";
import { buildLyraCampaign, campaignStatus, isContacted } from "../src/lib/lyra/campaign";
import type { Lead } from "../src/lib/leads/map-lead";

// Only the fields the builder reads; the rest of Lead is irrelevant here.
const lead = (over: Partial<Lead>): Lead =>
  ({
    id: "rec00000000000001", name: "Fictional Guest", createdAt: "2026-12-10T23:00:00Z", source: "Lyra Event Landing Page",
    offerCode: "LYRA_2026_12_10", status: "New", lastContactedAt: "", utmMedium: "qr", emailConsent: false, smsConsent: false, ...over,
  }) as Lead;

test("campaign runs Dec 8–31 Eastern", () => {
  assert.equal(campaignStatus(new Date("2026-12-08T04:59:00Z")), "Scheduled");
  assert.equal(campaignStatus(new Date("2026-12-08T05:00:00Z")), "Active");
  assert.equal(campaignStatus(new Date("2027-01-01T05:00:00Z")), "Ended");
});

test("matches by Source OR Offer Code, inside the date window only", () => {
  const data = buildLyraCampaign([
    lead({ id: "a", emailConsent: true }),
    lead({ id: "b", source: "Website Contact Form", smsConsent: true, utmMedium: "event_page", status: "Contacted", createdAt: "2026-12-10T23:30:00Z" }),
    lead({ id: "c", offerCode: "", emailConsent: true, smsConsent: true, status: "Booked", createdAt: "2026-12-11T15:00:00Z" }),
    lead({ id: "d", source: "Website Contact Form", offerCode: "BF2026" }),
    lead({ id: "e", createdAt: "2026-12-07T15:00:00Z" }),
    lead({ id: "f", createdAt: "2027-01-01T06:00:00Z" }),
  ], [
    { id: "m1", leadIds: ["a"], channel: "Email", status: "sent", sentAt: "2026-12-10T23:01:00Z" },
    { id: "m2", leadIds: ["b"], channel: "SMS", status: "rejected", sentAt: "2026-12-10T23:02:00Z" },
    { id: "m3", leadIds: ["e"], channel: "Email", status: "sent", sentAt: "2026-12-07T15:01:00Z" },
  ], new Date("2026-12-12T12:00:00Z"));
  assert.deepEqual(data.leads.map((l) => l.id), ["c", "b", "a"]);
  assert.equal(data.metrics.leads, 3);
  assert.equal(data.metrics.emailOptIns, 2);
  assert.equal(data.metrics.smsOptIns, 2);
  assert.equal(data.metrics.bothOptIns, 1);
  assert.equal(data.metrics.qr, 2);
  assert.equal(data.metrics.direct, 1);
  assert.equal(data.metrics.contacted, 2);
  assert.equal(data.metrics.booked, 1);
  assert.equal(data.metrics.messages, 1);
  assert.equal(data.status, "Active");
  assert.equal(data.lastActivity, "2026-12-11T15:00:00Z");
});

test("a logged contact counts as contacted even while Status is still New", () => {
  assert.equal(isContacted({ status: "New", lastContactedAt: "2026-12-11T15:00:00Z" }), true);
  assert.equal(isContacted({ status: "", lastContactedAt: "" }), false);
});

test("empty campaign has truthful zero states", () => {
  const data = buildLyraCampaign([], [], new Date("2026-12-09T12:00:00Z"));
  assert.equal(data.metrics.leads, 0);
  assert.equal(data.metrics.direct, 0);
  assert.equal(data.lastActivity, "");
});
