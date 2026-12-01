import assert from "node:assert/strict";
import test from "node:test";
import { countsAsRealLead, leadKind } from "../src/lib/leads/classification";

test("lead list tag says in words whether a submission is a prospect or a marketer", () => {
  assert.deepEqual(leadKind({ leadType: "Real Lead", aiTags: [] }), { kind: "real", label: "Real lead" });
  assert.deepEqual(leadKind({ leadType: "", aiTags: [] }), { kind: "real", label: "Real lead" });
  assert.deepEqual(leadKind({ leadType: "Solicitor", aiTags: [] }), { kind: "marketer", label: "Marketer" });
  assert.equal(leadKind({ leadType: "", aiTags: ["SEO/Marketing Pitch"] }).kind, "marketer");
  assert.equal(leadKind({ leadType: "", aiTags: ["Vendor"] }).kind, "marketer");
  // Staff (or AI) explicitly said Real Lead: a stray vendor tag does not override it.
  assert.equal(leadKind({ leadType: "Real Lead", aiTags: ["Vendor"] }).kind, "real");
  assert.equal(leadKind({ leadType: "Unclear", aiTags: [] }).label, "Needs review");
  assert.equal(leadKind({ leadType: "Existing Patient", aiTags: [] }).kind, "patient");
  assert.equal(leadKind({ leadType: "Gift Card Lead", aiTags: [] }).kind, "gift");
  assert.equal(leadKind({ leadType: "Spam", aiTags: [] }).kind, "spam");
});

test("every 'real' or 'review' tag matches the KPI rule", () => {
  for (const leadType of ["Real Lead", "Unclear", "Solicitor", "Existing Patient", "Spam", "Job Seeker", "Gift Card Lead", "Appointment Change"]) {
    const { kind } = leadKind({ leadType, aiTags: [] });
    assert.equal(kind === "real" || kind === "review", countsAsRealLead({ leadType }), leadType);
  }
});
