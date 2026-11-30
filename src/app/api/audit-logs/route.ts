import { logAuditEvent } from "@/lib/audit/log-audit-event";
import { sanitizeAuditData } from "@/lib/audit/sanitize";
import { AUDIT_CATEGORIES, AUDIT_RESULTS, type AuditCategory, type AuditLogRecord } from "@/lib/audit/types";
import { authErrorResponse, requireRole } from "@/lib/auth/requireRole";
import { withCache, bustCache } from "@/lib/server-cache";
import {
  clinicDateToUtcRange,
  clinicDateValue,
  formatClinicDateTime,
  isClinicDateValue,
} from "@/lib/date-time";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const AUDIT_LOGS_TTL = 20;

const PAGE_SIZES = new Set([25, 50, 100]);

function clean(value: string | null, max = 100) {
  return value?.trim().slice(0, max) || null;
}

function safeSearch(value: string) {
  return value.replace(/[,%()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

type QueryOptions = {
  search: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  user: string | null;
  role: string | null;
  category: string | null;
  action: string | null;
  result: string | null;
  resourceType: string | null;
};

function applyFilters<T extends { eq: (column: string, value: string) => T; in: (column: string, values: string[]) => T; gte: (column: string, value: string) => T; lt: (column: string, value: string) => T; or: (filters: string) => T }>(query: T, options: QueryOptions) {
  let next = query;
  if (options.search) {
    const term = safeSearch(options.search);
    if (term) next = next.or(`actor_name.ilike.%${term}%,action.ilike.%${term}%,resource_label.ilike.%${term}%,summary.ilike.%${term}%`);
  }
  const fromRange = options.dateFrom ? clinicDateToUtcRange(options.dateFrom) : null;
  const toRange = options.dateTo ? clinicDateToUtcRange(options.dateTo) : null;
  if (fromRange) next = next.gte("created_at", fromRange.start.toISOString());
  if (toRange) next = next.lt("created_at", toRange.endExclusive.toISOString());
  if (options.user) next = next.eq("actor_user_id", options.user);
  if (options.role) next = next.eq("actor_role", options.role);
  if (options.category) {
    const categories = options.category.split(",").filter(Boolean);
    next = categories.length > 1 ? next.in("category", categories) : next.eq("category", categories[0]);
  }
  if (options.action) next = next.eq("action", options.action);
  if (options.result) next = next.eq("result", options.result);
  if (options.resourceType) next = next.eq("resource_type", options.resourceType);
  return next;
}

export type AuditChange = { field: string; from: string | null; to: string | null };

// Fields that read well in one line ("moved X from Contacted to Booked"). Values come from
// sanitizeAuditData, so redacted fields never appear.
const SENTENCE_FIELDS = ["status", "lead_type", "attention_status", "role", "is_active", "replied", "gift_card_status", "step", "campaign_step", "delivery_status"];

function shortValue(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value).slice(0, 60);
  return null;
}

function summarizeChange(before: unknown, after: unknown): AuditChange | null {
  const b = (sanitizeAuditData(before) ?? {}) as Record<string, unknown>;
  const a = (sanitizeAuditData(after) ?? {}) as Record<string, unknown>;
  for (const field of SENTENCE_FIELDS) {
    if (!(field in a) && !(field in b)) continue;
    const from = shortValue(b[field]);
    const to = shortValue(a[field]);
    if (from !== to) return { field, from, to };
  }
  return null;
}

async function exactCount(column?: string, value?: string, since?: string) {
  const service = createServiceClient();
  let query = service.from("audit_logs").select("id", { count: "exact", head: true });
  if (column && value) query = query.eq(column, value);
  if (since) query = query.gte("created_at", since);
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

async function safeExactCount(column?: string, value?: string, since?: string) {
  try {
    return await exactCount(column, value, since);
  } catch {
    return 0;
  }
}

export async function GET(request: Request) {
  let auth: Awaited<ReturnType<typeof requireRole>>;
  try {
    auth = await requireRole(request, "admin");
  } catch (error) {
    return authErrorResponse(error);
  }

  const url = new URL(request.url);
  const requestedSize = Number(url.searchParams.get("pageSize") || 25);
  const pageSize = PAGE_SIZES.has(requestedSize) ? requestedSize : 25;
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
  const format = url.searchParams.get("format");
  const options: QueryOptions = {
    search: clean(url.searchParams.get("search")),
    dateFrom: clean(url.searchParams.get("dateFrom"), 10),
    dateTo: clean(url.searchParams.get("dateTo"), 10),
    user: clean(url.searchParams.get("user"), 64),
    role: clean(url.searchParams.get("role"), 20),
    category: clean(url.searchParams.get("category"), 40),
    action: clean(url.searchParams.get("action"), 80),
    result: clean(url.searchParams.get("result"), 20),
    resourceType: clean(url.searchParams.get("resourceType"), 80),
  };

  if (options.category && !options.category.split(",").every((item) => AUDIT_CATEGORIES.includes(item as AuditCategory))) return Response.json({ error: "Invalid category" }, { status: 400 });
  if (options.result && !AUDIT_RESULTS.includes(options.result as "success" | "failed")) return Response.json({ error: "Invalid result" }, { status: 400 });
  if (options.role && !["admin", "editor", "viewer"].includes(options.role)) return Response.json({ error: "Invalid role" }, { status: 400 });
  if (options.dateFrom && !isClinicDateValue(options.dateFrom)) return Response.json({ error: "Invalid From date" }, { status: 400 });
  if (options.dateTo && !isClinicDateValue(options.dateTo)) return Response.json({ error: "Invalid To date" }, { status: 400 });

  const service = createServiceClient();
  const limit = format === "csv" ? 5000 : pageSize;
  const from = format === "csv" ? 0 : (page - 1) * pageSize;
  const to = from + limit - 1;
  const listColumns = format === "csv"
    ? "id,created_at,actor_user_id,actor_name,actor_email_masked,actor_role,action,category,resource_type,resource_id,resource_label,summary,before_data,after_data,metadata,result,request_id,source,user_agent,ip_hash"
    : "id,created_at,actor_user_id,actor_name,actor_email_masked,actor_role,action,category,resource_type,resource_id,resource_label,summary,result,request_id,source,before_data,after_data";
  let query = service
    .from("audit_logs")
    .select(listColumns, { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, to);
  query = applyFilters(query, options);
  if (format === "csv") {
    const { data, error } = await query;
    if (error) return Response.json({ error: "Audit activity could not be loaded" }, { status: 500 });
    const rows = (data ?? []) as unknown as AuditLogRecord[];
    const items = rows.map((item) => ({
      ...item,
      before_data: sanitizeAuditData(item.before_data),
      after_data: sanitizeAuditData(item.after_data),
      metadata: sanitizeAuditData(item.metadata),
    })) as AuditLogRecord[];
    const header = ["Time (America/New_York)", "Actor", "Role", "Action", "Category", "Resource", "Result", "Summary", "Request ID"];
    const csvRows = items.map((item) => [formatClinicDateTime(item.created_at), item.actor_name || item.actor_email_masked || "System", item.actor_role, item.action, item.category, item.resource_label || item.resource_id, item.result, item.summary, item.request_id]);
    const csv = [header, ...csvRows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    await logAuditEvent({ actor: auth.profile, action: "audit_logs_exported", category: "exports", summary: `Exported ${items.length} audit activities`, metadata: { exported_rows: items.length, filters: options }, request });
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="harmony-audit-log-${clinicDateValue()}.csv"`, "Cache-Control": "no-store" } });
  }

  const cacheKey = `audit_logs:${url.searchParams.toString()}`;
  try {
    const payload = await withCache(cacheKey, AUDIT_LOGS_TTL, async () => {
      const startOfToday = clinicDateToUtcRange(clinicDateValue())!.start;
      const weekAgo = new Date(startOfToday.getTime() - 6 * 86_400_000);
      const [listResult, today, week, access, leadChanges, failed, profilesResult] = await Promise.all([
        query,
        safeExactCount(undefined, undefined, startOfToday.toISOString()),
        safeExactCount(undefined, undefined, weekAgo.toISOString()),
        safeExactCount("category", "authentication"),
        safeExactCount("category", "leads"),
        safeExactCount("result", "failed"),
        service.from("profiles").select("id,full_name,email,role").eq("is_active", true).order("full_name"),
      ]);
      const { data, count, error } = listResult;
      if (error) throw new Error("Audit activity could not be loaded");
      const rows = (data ?? []) as unknown as AuditLogRecord[];
      const items = rows.map((item) => ({
        ...item,
        change: summarizeChange(item.before_data, item.after_data),
        before_data: null,
        after_data: null,
        metadata: null,
        user_agent: null,
        ip_hash: null,
      })) as Array<AuditLogRecord & { change: AuditChange | null }>;
      const profiles = profilesResult.data;

      return {
        items,
        page,
        pageSize,
        total: count ?? 0,
        visibleFrom: items.length ? from + 1 : 0,
        visibleTo: from + items.length,
        hasPreviousPage: page > 1,
        hasNextPage: from + items.length < (count ?? 0),
        summary: { today, week, access, leadChanges, failed },
        users: (profiles ?? []).map((profile) => ({ id: profile.id, name: profile.full_name || profile.email || "Staff member", role: profile.role })),
      };
    });

    return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Audit activity could not be loaded" }, { status: 500 });
  }
}
