import assert from "node:assert/strict";
import test from "node:test";
import {
  campaignMessagesFormula,
  isInstantReplyStep,
  messageInCampaign,
  SPEED_TO_LEAD_SEQUENCE,
} from "../src/lib/campaigns/message-log";
import { defaultNurtureStart, enrollmentBlockers } from "../src/lib/campaigns/nurture-schedule";

test("promo instant replies count as Speed-to-Lead", () => {
  const bfInstant = { sequence: "Black Friday 2026", sequenceStep: "BF-Instant" };
  assert.equal(messageInCampaign(bfInstant, SPEED_TO_LEAD_SEQUENCE), true);
  assert.equal(messageInCampaign({ sequence: "Holiday 2026", sequenceStep: "XMAS-Instant" }, SPEED_TO_LEAD_SEQUENCE), true);
  assert.equal(messageInCampaign({ sequence: "Speed-to-Lead", sequenceStep: null }, SPEED_TO_LEAD_SEQUENCE), true);
});

test("promo follow-ups and other campaigns are not Speed-to-Lead", () => {
  assert.equal(messageInCampaign({ sequence: "Black Friday 2026", sequenceStep: "BF-4 Last Day" }, SPEED_TO_LEAD_SEQUENCE), false);
  assert.equal(messageInCampaign({ sequence: "Black Friday 2026", sequenceStep: "BF-Instant" }, "14-Day Nurture"), false);
  assert.equal(isInstantReplyStep("Instantly booked"), false);
  assert.equal(isInstantReplyStep(null), false);
});

test("Speed-to-Lead query also fetches instant-reply steps; other campaigns do not", () => {
  assert.match(campaignMessagesFormula([SPEED_TO_LEAD_SEQUENCE]), /REGEX_MATCH\(\{Sequence Step\}/);
  assert.equal(campaignMessagesFormula(["14-Day Nurture"]), "{Sequence}='14-Day Nurture'");
});

test("nurture dialog opens with today 4 PM ET, or tomorrow once that is under 30 minutes away", () => {
  // 10:00 AM ET on Dec 1 2026 (EST, UTC-5)
  assert.deepEqual(defaultNurtureStart(new Date("2026-12-01T15:00:00Z")), { date: "2026-12-01", time: "16:00" });
  // 3:45 PM ET → tomorrow
  assert.deepEqual(defaultNurtureStart(new Date("2026-12-01T20:45:00Z")), { date: "2026-12-02", time: "16:00" });
  // 11 PM ET on Dec 1 is already Dec 2 in UTC; still tomorrow in New York
  assert.deepEqual(defaultNurtureStart(new Date("2026-12-02T04:00:00Z")), { date: "2026-12-02", time: "16:00" });
});

test("enrollment blockers explain the grey button", () => {
  assert.deepEqual(enrollmentBlockers({ count: 1, hasSchedule: true, permission: true }), []);
  const blockers = enrollmentBlockers({ count: 1, hasSchedule: true, permission: false });
  assert.equal(blockers.length, 1);
  assert.match(blockers[0], /SMS permission/);
  assert.equal(enrollmentBlockers({ count: 0, hasSchedule: false, permission: false }).length, 3);
});
