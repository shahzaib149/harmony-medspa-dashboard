import { isAiTag, NOT_A_LEAD_FILTER, NOT_A_LEAD_FORMULA } from "@/lib/leads/classification";
import { leadViewFormula, normalizeLeadView } from "@/lib/leads/view";
import { decemberOfferFormula } from "@/lib/campaigns/december";
import { NMG_FILTER, NMG_FORMULA } from "@/lib/nourish/campaign";
import { ALL_UTM_CAMPAIGNS, utmCampaignsFor } from "@/lib/google/campaign-registry";

import type { DateTime } from "luxon";
import { clinicRangeToUtc } from "@/lib/date-range";

function utcStamp(value: DateTime) {
  return value.toFormat("yyyy-MM-dd HH:mm:ss");
}

function formulaString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').slice(0, 150);
}

export function buildLeadFormula(
  searchParams: URLSearchParams,
  options: { includeView?: boolean } = {},
) {
  const filters: string[] = [];
  if (options.includeView !== false) {
    const viewFormula = leadViewFormula(normalizeLeadView(searchParams.get("view")));
    if (viewFormula) filters.push(viewFormula);
  }

  const search = searchParams.get("search")?.trim();
  if (search) {
    const term = formulaString(search.toLowerCase());
    filters.push(
      `OR(FIND("${term}",LOWER({Name}&""))>0,FIND("${term}",LOWER({Email}&""))>0,FIND("${term}",LOWER({Phone}&""))>0)`,
    );
  }

  const recordId = searchParams.get("recordId")?.trim();
  if (recordId && /^rec[a-zA-Z0-9]+$/.test(recordId)) {
    filters.push(`RECORD_ID()="${recordId}"`);
  }

  const exact = (params: string[], field: string) => {
    const value = params
      .map((param) => searchParams.get(param)?.trim())
      .find((candidate) => candidate && candidate.toLowerCase() !== "all");
    if (value) filters.push(`{${field}}="${formulaString(value)}"`);
  };

  const status =
    searchParams.get("leadStatus")?.trim() || searchParams.get("status")?.trim();
  if (status && status.toLowerCase() !== "all") {
    // "Replied" is the Replied checkbox, not a Status value: a replied lead keeps its status.
    filters.push(
      status === "Duplicate"
        ? 'OR({Status}="Duplicate",{Duplicate Flag}=TRUE())'
        : status === "Replied"
          ? "{Replied}=TRUE()"
          : `{Status}="${formulaString(status)}"`,
    );
  }

  exact(["source"], "Source");
  // Lyra, 12 Days and Nourish event quick filters match several codes/sources; any other value is exact.
  const offerFilter = searchParams.get("offerCode")?.trim() ?? "";
  const campaignFormula = offerFilter === NMG_FILTER ? NMG_FORMULA : decemberOfferFormula(offerFilter);
  if (campaignFormula) filters.push(campaignFormula);
  else exact(["offerCode"], "Offer Code");
  const leadType = searchParams.get("leadType")?.trim();
  if (leadType === NOT_A_LEAD_FILTER) filters.push(NOT_A_LEAD_FORMULA);
  else exact(["leadType"], "Lead Type");

  // Multi-select tag filter: ?tags=Solicitor,Spam matches records carrying any of them.
  const tags = (searchParams.get("tags") ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(isAiTag);
  if (tags.length) {
    const clauses = tags.map((tag) => `FIND("${formulaString(tag)}",{AI Tags}&"")>0`);
    filters.push(clauses.length > 1 ? `OR(${clauses.join(",")})` : clauses[0]);
  }

  const delivery = (param: string, field: string) => {
    const value = searchParams.get(param);
    if (value === "sent") {
      filters.push(
        `OR(LOWER({${field}}&"")="sent",LOWER({${field}}&"")="delivered")`,
      );
    }
    if (value === "not_sent") {
      filters.push(
        `AND(LOWER({${field}}&"")!="sent",LOWER({${field}}&"")!="delivered")`,
      );
    }
  };

  delivery("emailStatus", "Email Sent Status");
  delivery("smsStatus", "SMS Sent Status");

  const replied = searchParams.get("replied");
  if (replied === "true" || replied === "false") {
    filters.push(`{Replied}=${replied === "true" ? "TRUE()" : "FALSE()"}`);
  }

  const campaign = searchParams.get("campaign")?.trim();
  if (campaign === "speed-to-lead") {
    filters.push(
      'OR(LOWER({Email Sent Status}&"")="sent",LOWER({Email Sent Status}&"")="delivered",LOWER({SMS Sent Status}&"")="sent",LOWER({SMS Sent Status}&"")="delivered")',
    );
  }
  if (campaign === "14-day-nurture") {
    filters.push("COUNTA({Nurture Enrollments})>0");
  }
  if (campaign === "none") {
    filters.push(
      'AND(COUNTA({Nurture Enrollments})=0,LOWER({Email Sent Status}&"")!="sent",LOWER({Email Sent Status}&"")!="delivered",LOWER({SMS Sent Status}&"")!="sent",LOWER({SMS Sent Status}&"")!="delivered")',
    );
  }

  // Google Ads campaign and ad group (utm_adgroup ID). adCampaign is a registry code
  // ("CS2" covers cs2_main and cs2_weight_loss) or a raw utm_campaign value;
  // "google-ads" = any lead carrying a utm code the registry knows (current or legacy).
  const adCampaign = searchParams.get("adCampaign")?.trim();
  const anyOf = (codes: string[]) => {
    const clauses = codes.map((code) => `LOWER({UTM Campaign}&"")="${formulaString(code.toLowerCase())}"`);
    filters.push(clauses.length > 1 ? `OR(${clauses.join(",")})` : clauses[0]);
  };
  if (adCampaign === "google-ads") anyOf(ALL_UTM_CAMPAIGNS);
  else if (adCampaign && adCampaign.toLowerCase() !== "all") anyOf(utmCampaignsFor(adCampaign));
  const adGroup = searchParams.get("adGroup")?.trim();
  if (adGroup && /^\d+$/.test(adGroup)) filters.push(`TRIM({UTM Ad Group}&"")="${adGroup}"`);

  exact(["campaignStatus"], "Nurture Status");
  exact(["currentStep", "campaignStep"], "Nurture Current Step");

  const dateFrom = searchParams.get("dateFrom");
  const dateTo = searchParams.get("dateTo");
  // dateFrom/dateTo are inclusive clinic-local days. Lead Created At is an
  // instant, so compare against the clinic-day boundaries expressed in UTC
  // (Airtable evaluates DATETIME_PARSE as UTC for API requests).
  const fromBounds = dateFrom ? clinicRangeToUtc(dateFrom, dateFrom) : null;
  const toBounds = dateTo ? clinicRangeToUtc(dateTo, dateTo) : null;
  if (fromBounds) {
    filters.push(
      `NOT(IS_BEFORE({Lead Created At},DATETIME_PARSE("${utcStamp(fromBounds.start)}")))`,
    );
  }
  if (toBounds) {
    filters.push(
      `IS_BEFORE({Lead Created At},DATETIME_PARSE("${utcStamp(toBounds.endExclusive)}"))`,
    );
  }

  if (!filters.length) return "";
  return filters.length > 1 ? `AND(${filters.join(",")})` : filters[0];
}
