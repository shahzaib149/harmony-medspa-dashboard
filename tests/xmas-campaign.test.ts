import test from "node:test";
import assert from "node:assert/strict";
import { buildXmasBroad, buildXmasList, xmasDayToday, type BroadContact, type ListMember } from "../src/lib/xmas/campaign";
import { xmasBroadCard, xmasListCard } from "../src/lib/campaigns/card-model";
import { isLyra, memberTimeline, messagesReceived, sourceLabel, summarizeXmasBroad, summarizeXmasList } from "../src/lib/xmas/campaign";
import type { Lead } from "../src/lib/leads/map-lead";

const contact = (over: Partial<BroadContact>): BroadContact => ({
  id: "rec00000000000001", name: "Fictional Patient", segment: "Member", email: "a@example.test", phone: "+15555550100",
  emailOk: true, smsOk: true, unsubscribed: false, sentSteps: [], emailSteps: [], ...over,
});

const member = (over: Partial<ListMember>): ListMember => ({
  id: "rec00000000000002", name: "Fictional Subscriber", email: "b@example.test", phone: "", source: "Website Calendar",
  emailOptIn: true, smsOptIn: false, unsubscribedEmail: false, unsubscribedSms: false, sentSteps: [], joinedAt: "2026-12-12T15:00:00Z", linkedLeads: [], ...over,
});

const lead = (over: Partial<Lead>): Lead =>
  ({ id: "rec00000000000003", name: "Fictional Lead", createdAt: "2026-12-14T16:00:00Z", offerCode: "XMAS26-D01", status: "New", lastContactedAt: "", ...over }) as Lead;

test("broad send status runs Dec 15–23 Eastern", () => {
  assert.equal(buildXmasBroad([], new Date("2026-12-15T04:59:00Z")).status, "Scheduled");
  assert.equal(buildXmasBroad([], new Date("2026-12-15T05:00:00Z")).status, "Active");
  assert.equal(buildXmasBroad([], new Date("2026-12-24T04:59:00Z")).status, "Active");
  assert.equal(buildXmasBroad([], new Date("2026-12-24T05:00:00Z")).status, "Ended");
});

test("broad eligibility follows the Make filters", () => {
  const data = buildXmasBroad([
    contact({ id: "a" }),
    contact({ id: "b", unsubscribed: true }),
    contact({ id: "c", smsOk: false }),
    contact({ id: "d", emailOk: false, phone: "" }),
  ], new Date("2026-12-15T12:00:00Z"));
  assert.equal(data.metrics.textEligible, 1); // a (c has texts off, d has no phone)
  assert.equal(data.metrics.emailEligible, 2); // a and c
  assert.equal(data.metrics.eligible, 2);
  assert.equal(data.metrics.unsubscribed, 1);
  assert.equal(data.metrics.textOff, 1);
  assert.equal(data.metrics.emailOff, 1);
});

test("broad sends count texts and emails per step and pick the next send", () => {
  const contacts = [
    contact({ id: "a", sentSteps: ["Last Chance", "XMAS-Broad-1"], emailSteps: ["XMAS-BroadEmail-1"] }),
    contact({ id: "b", sentSteps: ["XMAS-Broad-1"] }),
    contact({ id: "c" }),
  ];
  const data = buildXmasBroad(contacts, new Date("2026-12-15T18:00:00Z")); // 1 PM ET on Dec 15
  assert.deepEqual(data.sends.map((s) => [s.state, s.texts, s.emails]), [["sending", 2, 1], ["next", 0, 0], ["upcoming", 0, 0]]);
  assert.equal(data.metrics.reached, 2);
  assert.equal(data.metrics.textsSent, 2);
  assert.equal(data.metrics.emailsSent, 1);
  assert.equal(data.next?.n, 2);
  const after = buildXmasBroad(contacts, new Date("2026-12-15T22:30:00Z")); // 5:30 PM ET
  assert.equal(after.sends[0].state, "done");
  assert.equal(buildXmasBroad(contacts, new Date("2026-12-24T12:00:00Z")).next, null);
});

test("list days follow Dec 14–25 and count sends and requests", () => {
  assert.equal(xmasDayToday(new Date("2026-12-14T05:00:00Z")), 1);
  assert.equal(xmasDayToday(new Date("2026-12-25T23:00:00Z")), 12);
  assert.equal(xmasDayToday(new Date("2026-12-26T06:00:00Z")), null);

  const members = [
    member({ id: "a", sentSteps: ["XMAS-Teaser", "XMAS-D01", "XMAS-D02"], source: "Lyra Event" }),
    member({ id: "b", sentSteps: ["XMAS-D01"], smsOptIn: true, unsubscribedEmail: true }),
    member({ id: "c", emailOptIn: false }),
  ];
  const leads = [
    lead({ id: "l1", offerCode: "XMAS26-D01", status: "Booked" }),
    lead({ id: "l2", offerCode: "XMAS26-D02", createdAt: "2026-12-15T16:00:00Z" }),
    lead({ id: "l3", offerCode: "BF2026" }),
    lead({ id: "l4", offerCode: "XMAS26-D02", createdAt: "2026-11-20T16:00:00Z" }),
  ];
  const data = buildXmasList(members, leads, new Date("2026-12-15T15:00:00Z"));
  assert.equal(data.status, "Active");
  assert.equal(data.today, 2);
  assert.deepEqual(data.days.slice(0, 3).map((d) => [d.state, d.sent, d.requests, d.booked]), [["done", 2, 1, 1], ["today", 1, 1, 0], ["upcoming", 0, 0, 0]]);
  assert.equal(data.metrics.members, 3);
  assert.equal(data.metrics.reachable, 2);
  assert.equal(data.metrics.emailOptIns, 1);
  assert.equal(data.metrics.smsOptIns, 1);
  assert.equal(data.metrics.unsubscribed, 1);
  assert.equal(data.metrics.requests, 2);
  assert.equal(data.metrics.booked, 1);
  assert.equal(data.metrics.daysSent, 2);
  assert.equal(data.metrics.todaySent, 1);
  assert.deepEqual(data.sources, [{ source: "Website Calendar", count: 2 }, { source: "Lyra Event", count: 1 }]);
});

test("cards and summaries carry no rows", () => {
  const broad = summarizeXmasBroad(buildXmasBroad([contact({ sentSteps: ["XMAS-Broad-1"] })], new Date("2026-12-15T18:00:00Z")));
  const list = summarizeXmasList(buildXmasList([member({ sentSteps: ["XMAS-D02"] })], [], new Date("2026-12-15T15:00:00Z")));
  assert.equal("contacts" in broad, false);
  assert.equal("members" in list || "requests" in list, false);
  const b = xmasBroadCard(broad);
  assert.equal(b.headline.value, 1);
  assert.equal(b.ring.percent, 100);
  assert.equal(b.featured, true);
  const l = xmasListCard(list);
  assert.equal(l.ring.label, "day 2 sent");
  assert.equal(l.ring.percent, 100);
});

test("requests carry purchases and list membership; only consenting requesters can be added", () => {
  const members = [member({ id: "m1", email: "Listed@Example.test", linkedLeads: [] }), member({ id: "m2", email: "", phone: "(555) 555-0199", linkedLeads: ["l3"] })];
  const leads = [
    lead({ id: "l1", email: "listed@example.test", emailConsent: true }),
    lead({ id: "l2", email: "new@example.test", phone: "", emailConsent: false, smsConsent: false }),
    lead({ id: "l3", email: "", phone: "", smsConsent: true }),
    lead({ id: "l4", email: "", phone: "+1 555 555 0199", smsConsent: true }),
  ];
  const data = buildXmasList(members, leads, new Date("2026-12-15T15:00:00Z"), {
    l1: { purchased: true, amount: 199, purchasedAt: "2026-12-15T15:00:00Z" },
    l2: { purchased: true, amount: 175.5, purchasedAt: "2026-12-15T15:00:00Z" },
    l3: { purchased: false, amount: null, purchasedAt: "" },
  });
  assert.deepEqual(["l1", "l2", "l3", "l4"].map((id) => data.requestState[id].onList), [true, false, true, true]);
  assert.equal(data.requestState.l2.canSubscribe, false);
  assert.equal(data.requestState.l3.canSubscribe, false); // texts allowed but no phone
  assert.equal(data.requestState.l1.canSubscribe, true);
  assert.equal(data.metrics.purchased, 2);
  assert.equal(data.metrics.revenue, 374.5);
  assert.equal(data.metrics.requestersOnList, 3);
  assert.equal("requestState" in summarizeXmasList(data), false);
});

test("a member's timeline lists the teaser, each day sent with its copy, then what is still to come", () => {
  const copy = [1, 2, 3, 4, 5].map((day) => ({ day, title: `Gift ${day}`, emailSubject: `Day ${day} is open`, emailPreheader: "Today only", smsText: `Text ${day}`, approved: true }));
  const lyra = member({ id: "k", source: "Lyra Event", email: "k@example.test", phone: "", emailOptIn: true, smsOptIn: false, sentSteps: ["XMAS-Teaser", "XMAS-D01", "XMAS-D02", "XMAS-D03"] });
  const entries = memberTimeline(lyra, copy, new Date("2026-12-17T12:00:00Z")); // Day 4 morning, before the send
  assert.deepEqual(entries.map((e) => e.kind).slice(0, 5), ["joined", "teaser", "sent", "sent", "sent"]);
  assert.equal(entries[2].title, "Day 1: Gift 1");
  assert.equal(entries[2].emailSubject, "Day 1 is open");
  assert.equal(entries[2].email, true);
  assert.equal(entries[2].text, false); // never agreed to texts
  assert.equal(entries[5].kind, "upcoming");
  assert.equal(entries[5].day, 4);
  assert.equal(entries.at(-1)?.day, 12);
  assert.equal(messagesReceived(lyra), 4);
  assert.equal(sourceLabel("Lyra Event"), "Lyra event");
  assert.equal(isLyra(lyra), true);
  // Fully unsubscribed: past days stay in the history, nothing upcoming.
  const gone = member({ id: "g", email: "g@example.test", emailOptIn: true, unsubscribedEmail: true, sentSteps: ["XMAS-D01"] });
  assert.deepEqual(memberTimeline(gone, copy, new Date("2026-12-17T12:00:00Z")).map((e) => e.kind), ["joined", "sent"]);
});

test("the Dec 26–31 extension stays Active and one person's specials count separately", () => {
  assert.equal(buildXmasList([], [], new Date("2026-12-26T05:00:00Z")).status, "Active");
  assert.equal(buildXmasList([], [], new Date("2027-01-01T04:59:00Z")).status, "Active");
  assert.equal(buildXmasList([], [], new Date("2027-01-01T05:00:00Z")).status, "Ended");

  const same = { email: "c@example.test", createdAt: "2026-12-28T18:00:00Z" };
  const data = buildXmasList([], [lead({ id: "x1", offerCode: "XMAS26-D02", ...same }), lead({ id: "x2", offerCode: "XMAS26-D10", ...same })],
    new Date("2026-12-28T19:00:00Z"), { x1: { purchased: true, amount: 199, purchasedAt: "2026-12-28T18:30:00Z" } });
  assert.equal(data.metrics.requests, 2);
  assert.equal(data.today, null);
  assert.deepEqual([data.requestState.x1.purchased, data.requestState.x2.purchased], [true, false]);
});
