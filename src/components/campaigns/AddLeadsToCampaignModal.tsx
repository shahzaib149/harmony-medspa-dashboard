"use client";

import { Skeleton } from "@/components/ui/Skeleton";
import { AlertCircle, CheckCircle2, FileUp, Loader2, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BulkActionConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  createNurtureSchedule,
  defaultNurtureStart,
  enrollmentBlockers,
  NURTURE_TIMEZONE,
  NurtureScheduleError,
  toNurtureSchedulePayload,
} from "@/lib/campaigns/nurture-schedule";
import {
  enrollmentDisplayCounts,
  retryableEnrollmentFailures,
} from "@/lib/campaigns/enrollment-results";
import type { BulkEnrollmentResult } from "@/lib/types/campaigns";
import { countsAsRealLead, isGiftCardLead } from "@/lib/leads/classification";
import StackedTable from "@/components/ui/StackedTable";
type Lead = {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: string;
  replied: boolean;
  campaigns?: Array<{ campaign: string; status: string }>;
  leadType?: string;
  isRealLead?: boolean;
};
type NewLead = {
  name: string;
  email: string;
  phone: string;
  message: string;
  source: string;
  notes: string;
};
type CsvRow = NewLead & {
  rowId: string;
  rowNumber: number;
  existing?: Lead;
  reason?: string;
};
const blank: NewLead = {
  name: "",
  email: "",
  phone: "",
  message: "",
  source: "Manual Campaign Entry",
  notes: "",
};
const blocked: Record<string, string> = {
  Booked: "Booked",
  Duplicate: "Duplicate",
  Failed: "Failed Lead",
  "Not Interested": "Not interested",
};
const digits = (value: string) =>
  value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
function eligibility(lead: Lead) {
  if (isGiftCardLead({ leadType: lead.leadType ?? "" })) return "Gift card request";
  if (blocked[lead.status]) return blocked[lead.status];
  if (lead.replied) return "Replied";
  if (
    lead.campaigns?.some(
      (item) => item.campaign === "14-Day Nurture" && item.status === "Active",
    )
  )
    return "Already active";
  if (!lead.email || digits(lead.phone).length !== 10)
    return "Valid email and US phone required";
  return "";
}
/**
 * AI-classified non-leads (solicitors, spam, appointment changes…) are left out
 * of "Select all eligible" but can still be ticked individually.
 */
function notALeadWarning(lead: Lead) {
  if (!lead.leadType || countsAsRealLead({ leadType: lead.leadType })) return "";
  return `Not a lead (${lead.leadType}) · include only if they are a prospective patient`;
}
function autoSelectable(lead: Lead) {
  return !eligibility(lead) && !notALeadWarning(lead);
}
function rowError(row: NewLead) {
  if (!row.name.trim()) return "Name is required";
  if (!row.email.trim() || !row.phone.trim())
    return "Email and phone are required for nurture";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return "Invalid email";
  if (digits(row.phone).length !== 10) return "Invalid US phone";
  return "";
}

export default function AddLeadsToCampaignModal({
  open,
  onClose,
  onComplete,
  initialLeadId,
}: {
  open: boolean;
  onClose: () => void;
  onComplete: () => void;
  initialLeadId?: string;
}) {
  const [tab, setTab] = useState<"existing" | "new" | "csv">("existing"),
    [leads, setLeads] = useState<Lead[]>([]),
    [leadsLoading, setLeadsLoading] = useState(false),
    [leadPage, setLeadPage] = useState(0),
    [leadCursors, setLeadCursors] = useState<Array<string | null>>([null]),
    [leadNextCursor, setLeadNextCursor] = useState<string | null>(null),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("All"),
    [newLead, setNewLead] = useState<NewLead>(blank),
    [csvRows, setCsvRows] = useState<CsvRow[]>([]),
    [csvSelected, setCsvSelected] = useState<Set<string>>(new Set()),
    [fileName, setFileName] = useState(""),
    [date, setDate] = useState(() => defaultNurtureStart().date),
    [time, setTime] = useState(() => defaultNurtureStart().time),
    [permission, setPermission] = useState(false),
    [saving, setSaving] = useState(false),
    [confirming, setConfirming] = useState(false),
    [error, setError] = useState(""),
    [retryable, setRetryable] = useState(false),
    [lastRequestId, setLastRequestId] = useState(""),
    [result, setResult] = useState<BulkEnrollmentResult | null>(null);
  const master = useRef<HTMLInputElement>(null),
    fileRef = useRef<HTMLInputElement>(null),
    inFlight = useRef(false);
  useEffect(() => {
    if (!open) return;
    setTab("existing");
    setQuery("");
    setStatus("All");
    setSelected(initialLeadId ? new Set([initialLeadId]) : new Set());
    setCsvSelected(new Set());
    setPermission(false);
    setResult(null);
    setError("");
    setRetryable(false);
    setLastRequestId("");
  }, [initialLeadId, open]);
  useEffect(() => {
    setLeadPage(0);
    setLeadCursors([null]);
  }, [query, status]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        setLeadsLoading(true);
        try {
          // view=all so staff can still reach leads the AI marked as not a lead.
          const params = new URLSearchParams({ view: "all", page: String(leadPage + 1), pageSize: "50" });
          const cursor = leadCursors[leadPage];
          if (cursor) params.set("cursor", cursor);
          if (query.trim()) params.set("search", query.trim());
          if (status !== "All") params.set("status", status);
          const response = await fetch(`/api/airtable/leads?${params}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
          const body = (await response.json()) as { error?: string; leads?: Lead[]; nextCursor?: string | null };
          if (!response.ok || body.error) throw new Error(body.error || "Leads could not be loaded");
          if (!controller.signal.aborted) {
            setLeads(body.leads ?? []);
            setLeadNextCursor(body.nextCursor ?? null);
            setError("");
          }
        } catch (caught) {
          if (!(caught instanceof DOMException && ["AbortError", "TimeoutError"].includes(caught.name))) {
            setError("Leads could not be loaded");
          }
        } finally {
          setLeadsLoading(false);
        }
      })();
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [leadCursors, leadPage, open, query, status]);
  const visible = useMemo(
    () =>
      leads,
    [leads],
  );
  const eligibleVisible = useMemo(() => visible.filter(autoSelectable), [visible]);
  const scheduleState = useMemo(() => {
    if (!date || !time) return { schedule: null, error: "" };
    try {
      return {
        schedule: createNurtureSchedule(
          {
            scheduledLocalDate: date,
            scheduledLocalTime: time,
            scheduledTimezone: NURTURE_TIMEZONE,
          },
          { requireFuture: true },
        ),
        error: "",
      };
    } catch (caught) {
      return {
        schedule: null,
        error:
          caught instanceof NurtureScheduleError
            ? caught.message
            : "The selected campaign time is invalid.",
      };
    }
  }, [date, time]);
  useEffect(() => {
    if (master.current)
      master.current.indeterminate =
        eligibleVisible.some((lead) => selected.has(lead.id)) &&
        !eligibleVisible.every((lead) => selected.has(lead.id));
  }, [eligibleVisible, selected]);
  // Each time the dialog opens, start from a valid future send time instead of a blank date.
  useEffect(() => {
    if (!open) return;
    const start = defaultNurtureStart();
    setDate(start.date);
    setTime(start.time);
  }, [open]);
  const count =
      tab === "existing" ? selected.size : tab === "new" ? 1 : csvSelected.size,
    blockers = enrollmentBlockers({
      count,
      hasSchedule: Boolean(scheduleState.schedule),
      scheduleError: scheduleState.error,
      permission,
      newLeadError: tab === "new" ? rowError(newLead) || null : null,
    }),
    ready = blockers.length === 0;
  const update = (key: keyof NewLead, value: string) =>
    setNewLead((current) => ({ ...current, [key]: value }));
  async function parseCsv(file: File) {
    setFileName(file.name);
    setError("");
    const Papa = (await import("papaparse")).default;
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      complete: ({ data, meta }) => {
        const header = (wanted: string[]) =>
          meta.fields?.find((field) =>
            wanted.includes(field.toLowerCase().replace(/[^a-z]/g, "")),
          ) ?? "";
        const keys = {
          name: header(["name", "fullname", "leadname"]),
          email: header(["email", "emailaddress"]),
          phone: header(["phone", "phonenumber", "mobile"]),
          message: header(["message", "inquiry"]),
          source: header(["source", "leadsource"]),
          notes: header(["notes", "note"]),
        };
        const seen = new Set<string>();
        const rows = data.map((raw, index) => {
          const row: CsvRow = {
            rowId: `row-${index + 2}`,
            rowNumber: index + 2,
            name: raw[keys.name] ?? "",
            email: raw[keys.email] ?? "",
            phone: raw[keys.phone] ?? "",
            message: raw[keys.message] ?? "",
            source: raw[keys.source] || "Manual Campaign Entry",
            notes: raw[keys.notes] ?? "",
          };
          const existing = leads.find(
            (lead) =>
              (row.email &&
                lead.email.toLowerCase() === row.email.toLowerCase()) ||
              (row.phone && digits(lead.phone) === digits(row.phone)),
          );
          const key = row.email.toLowerCase() || digits(row.phone);
          row.existing = existing;
          row.reason =
            rowError(row) ||
            (seen.has(key) && "Duplicate row in file") ||
            (existing && eligibility(existing)) ||
            "";
          if (key) seen.add(key);
          return row;
        });
        setCsvRows(rows);
        setCsvSelected(
          new Set(rows.filter((row) => !row.reason).map((row) => row.rowId)),
        );
      },
      error: () =>
        setError("The CSV could not be read. Check the file and try again."),
    });
  }
  async function enroll() {
    if (inFlight.current) return;
    if (!scheduleState.schedule) {
      setError(scheduleState.error || "Select a valid First Send At time.");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError("");
    setRetryable(false);
    const requestId = crypto.randomUUID();
    setLastRequestId(requestId);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), 60_000);
    try {
      const url =
        tab === "csv"
          ? "/api/airtable/nurture-enrollments/import"
          : "/api/airtable/nurture-enrollments/bulk-enroll";
      const payload =
        tab === "csv"
          ? {
              rows: csvRows,
              selectedRowIds: [...csvSelected],
              smsPermissionVerified: permission,
              ...toNurtureSchedulePayload(scheduleState.schedule),
            }
          : {
              leadIds: tab === "existing" ? [...selected] : [],
              newLeads: tab === "new" ? [newLead] : [],
              smsPermissionVerified: permission,
              ...toNurtureSchedulePayload(scheduleState.schedule),
            };
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Request-Id": requestId },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const body = await response.json() as BulkEnrollmentResult & { error?: string };
      if (!Array.isArray(body.enrolled)) throw new Error(body.message || body.error || "Leads could not be enrolled");
      setResult(body);
      setConfirming(false);
      if (body.enrolled.length) onComplete();
    } catch (event) {
      const timedOut = controller.signal.aborted;
      setError(timedOut ? "Enrollment took too long to complete. Retry safely using the same selected Leads." : event instanceof Error ? event.message : "Leads could not be enrolled");
      setRetryable(true);
      setConfirming(false);
    } finally {
      window.clearTimeout(timeout);
      inFlight.current = false;
      setSaving(false);
    }
  }

  function retryFailed(failed: BulkEnrollmentResult["failed"]) {
    const retryable = retryableEnrollmentFailures(failed);
    if (!retryable.length) return;
    if (tab === "csv") setCsvSelected(new Set(retryable.flatMap((entry) => entry.rowId ? [entry.rowId] : [])));
    if (tab === "existing") setSelected(new Set(retryable.flatMap((entry) => entry.leadId ? [entry.leadId] : [])));
    setResult(null);
    setError("");
    setRetryable(false);
    setConfirming(true);
  }
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: "var(--overlay)" }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-leads-title"
    >
      <div
        className="relative flex h-dvh max-h-dvh w-full flex-col overflow-hidden sm:h-auto sm:max-h-[94dvh] sm:max-w-6xl sm:rounded-2xl sm:border"
        style={{
          backgroundColor: "var(--surface-1)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <header className="mobile-safe-top flex shrink-0 items-start justify-between gap-3 border-b border-(--border-subtle) p-4 sm:p-5">
          <div>
            <h2
              id="add-leads-title"
              className="font-serif text-2xl text-(--text-primary)"
            >
              Add Leads to 14-Day Nurture
            </h2>
            <p className="mt-1 text-sm text-(--text-muted)">
              Create enrollment records only. Make.com sends messages when they
              become due.
            </p>
          </div>
          <button
            aria-label="Close"
            disabled={saving}
            onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-xl disabled:opacity-40"
          >
            <X className="text-(--text-muted)" />
          </button>
        </header>
        {result ? (
          <Result result={result} onClose={onClose} onRetry={() => retryFailed(result.failed)} />
        ) : (
          <>
            <nav className="flex shrink-0 flex-wrap border-b border-(--border-subtle) px-4">
              {[
                ["existing", "Select Existing Leads"],
                ["new", "Add New Lead"],
                ["csv", "Import CSV"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setTab(key as typeof tab)}
                  className="whitespace-nowrap border-b-2 px-4 py-3 text-sm font-bold transition-colors"
                  style={{
                    color:
                      tab === key
                        ? "var(--brand-primary)"
                        : "var(--text-muted)",
                    borderColor:
                      tab === key
                        ? "var(--brand-primary)"
                        : "transparent",
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {tab === "existing" && (
                <Existing
                  leads={visible}
                  selected={selected}
                  query={query}
                  status={status}
                  loading={leadsLoading}
                  page={leadPage}
                  hasNext={Boolean(leadNextCursor)}
                  master={master}
                  onQuery={setQuery}
                  onStatus={setStatus}
                  onSelected={setSelected}
                  onPrevious={() => setLeadPage((current) => Math.max(0, current - 1))}
                  onNext={() => {
                    if (!leadNextCursor) return;
                    setLeadCursors((current) => [...current.slice(0, leadPage + 1), leadNextCursor]);
                    setLeadPage((current) => current + 1);
                  }}
                />
              )}{" "}
              {tab === "new" && (
                <NewLeadForm
                  value={newLead}
                  update={update}
                  match={leads.find(
                    (lead) =>
                      (newLead.email &&
                        lead.email.toLowerCase() ===
                          newLead.email.toLowerCase()) ||
                      (newLead.phone &&
                        digits(lead.phone) === digits(newLead.phone)),
                  )}
                />
              )}{" "}
              {tab === "csv" && (
                <CsvPanel
                  rows={csvRows}
                  selected={csvSelected}
                  fileName={fileName}
                  inputRef={fileRef}
                  onFile={parseCsv}
                  onClear={() => {
                    setCsvRows([]);
                    setCsvSelected(new Set());
                    setFileName("");
                  }}
                  onSelected={setCsvSelected}
                />
              )}
              <Schedule
                date={date}
                time={time}
                permission={permission}
                onDate={setDate}
                onTime={setTime}
                onPermission={setPermission}
              />
              {(error || scheduleState.error) && (
                <div role="alert" className="mt-3 flex flex-col gap-3 rounded-xl border border-(--danger)/25 bg-(--danger-soft) p-3 text-sm text-(--danger) sm:flex-row sm:items-center sm:justify-between">
                  <span><AlertCircle className="mr-2 inline" size={16} />{scheduleState.error || error}{lastRequestId && <span className="mt-1 block text-xs text-(--text-muted)">Request ID: {lastRequestId}</span>}</span>
                  {retryable && <button type="button" onClick={() => setConfirming(true)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-current px-3 text-xs font-bold"><RefreshCw size={14} />Retry selected Leads</button>}
                </div>
              )}
            </div>
            <footer className="mobile-safe-bottom flex shrink-0 flex-col gap-2 border-t border-(--border-subtle) p-4 min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between sm:p-5">
              <div className="text-sm text-(--text-muted)">
                <p>{count} selected</p>
                {!ready && (
                  <p role="status" className="mt-0.5 text-xs text-(--warning-text)">
                    To continue: {blockers.join(" · ")}
                    {" "}
                    <button type="button" className="font-bold underline" onClick={() => document.getElementById("nurture-schedule")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
                      Show
                    </button>
                  </p>
                )}
              </div>
              <button
                disabled={!ready || saving}
                onClick={() => setConfirming(true)}
                className="min-h-11 w-full rounded-xl bg-(--brand-primary) px-5 py-2.5 text-sm font-bold text-(--primary-foreground) disabled:opacity-40 min-[380px]:w-auto"
              >
                {tab === "csv"
                  ? `Start nurture for ${count} Leads`
                  : `Add ${count} Lead${count === 1 ? "" : "s"} to Campaign`}
              </button>
            </footer>
          </>
        )}
        <BulkActionConfirmDialog
          open={confirming}
          title={`Start 14-Day Nurture for ${count} Leads?`}
          description="The selected Leads will be enrolled in the 14-Day Nurture campaign. Make.com will begin sending messages when the selected First Send At time becomes due."
          confirmLabel={`Enroll ${count} Leads`}
          loading={saving}
          loadingLabel={`Starting nurture for ${count} Leads…`}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void enroll()}
        >
          <p>
            First Send At:{" "}
            <b>{scheduleState.schedule?.confirmationText || "Not selected"}</b>
          </p>
          <p>Timezone: {NURTURE_TIMEZONE}</p>
          {saving && <p className="mt-3 flex items-center gap-2 font-semibold text-(--text-primary)"><Loader2 className="animate-spin text-(--brand-primary)" size={16} />Creating Lead and enrollment records. Please keep this window open.</p>}
        </BulkActionConfirmDialog>
      </div>
    </div>
  );
}
function Existing({
  leads,
  selected,
  query,
  status,
  loading,
  page,
  hasNext,
  master,
  onQuery,
  onStatus,
  onSelected,
  onPrevious,
  onNext,
}: {
  leads: Lead[];
  selected: Set<string>;
  query: string;
  status: string;
  loading: boolean;
  page: number;
  hasNext: boolean;
  master: React.RefObject<HTMLInputElement | null>;
  onQuery: (v: string) => void;
  onStatus: (v: string) => void;
  onSelected: (v: Set<string>) => void;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const eligible = leads.filter(autoSelectable);
  const all =
    eligible.length > 0 && eligible.every((lead) => selected.has(lead.id));
  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-3 text-(--text-muted)" size={15} />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search Leads"
            className="h-11 w-full rounded-xl border border-(--border-subtle) bg-(--surface-2) pl-9 pr-3 text-(--text-primary)"
          />
        </label>
        <select
          value={status}
          onChange={(event) => onStatus(event.target.value)}
          className="h-11 rounded-xl border border-(--border-subtle) bg-(--surface-2) px-3 text-(--text-primary)"
        >
          <option>All</option>
          {[
            "New",
            "Contacted",
            "Booked",
            "Duplicate",
            "Failed",
            "Not Interested",
            "Not a Lead",
          ].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <button
          onClick={() => onSelected(new Set(eligible.map((lead) => lead.id)))}
          className="min-h-11 rounded-xl border border-(--border-subtle) px-3 text-xs font-bold text-(--text-primary)"
        >
          Select all eligible
        </button>
        <button
          onClick={() => onSelected(new Set())}
          className="min-h-11 rounded-xl px-3 text-xs text-(--text-muted)"
        >
          Clear
        </button>
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-(--text-muted)">
        <span>{loading ? <Skeleton className="h-3 w-28 rounded-full" /> : `Page ${page + 1} · ${leads.length} Leads`}</span>
        <span className="flex gap-2">
          <button type="button" disabled={page === 0 || loading} onClick={onPrevious} className="min-h-9 rounded-lg border border-(--border-subtle) px-3 font-bold disabled:opacity-40">Previous</button>
          <button type="button" disabled={!hasNext || loading} onClick={onNext} className="min-h-9 rounded-lg border border-(--border-subtle) px-3 font-bold disabled:opacity-40">Next</button>
        </span>
      </div>
      <div className="mt-4 grid gap-3 sm:hidden">
        {leads.map((lead) => {
          const why = eligibility(lead);
          const checked = selected.has(lead.id);
          return (
            <label
              key={lead.id}
              className={`flex min-h-20 items-start gap-3 rounded-2xl border p-4 ${why ? "opacity-55" : ""}`}
              style={{
                borderColor: checked
                  ? "color-mix(in srgb, var(--brand-primary) 50%, transparent)"
                  : "var(--border-subtle)",
                backgroundColor: checked
                  ? "var(--brand-primary-soft)"
                  : "var(--surface-1)",
              }}
            >
              <input
                type="checkbox"
                disabled={Boolean(why)}
                checked={checked}
                onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(lead.id);
                  else next.delete(lead.id);
                  onSelected(next);
                }}
                className="mt-1 size-5 shrink-0"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-(--text-primary)">
                  {lead.name}
                </span>
                <span className="mt-1 block break-anywhere text-xs text-(--text-secondary)">
                  {lead.email || lead.phone}
                </span>
                <span className="mt-2 flex flex-wrap gap-2">
                  <span className="rounded-full bg-(--surface-2) px-2 py-1 text-[10px] text-(--text-secondary)">
                    {lead.status}
                  </span>
                  <span
                    className={
                      why || notALeadWarning(lead)
                        ? "text-[10px] text-(--warning)"
                        : "text-[10px] text-(--healthy)"
                    }
                  >
                    {why || notALeadWarning(lead) || "Eligible"}
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
      <StackedTable stackBelow={640} className="mt-4 hidden rounded-xl border border-(--border-subtle) bg-(--surface-1) sm:block">
        <table className="w-full text-left text-xs">
          <thead className="bg-(--surface-2) text-(--text-muted)">
            <tr>
              <th className="p-3">
                <input
                  ref={master}
                  type="checkbox"
                  checked={all}
                  aria-label="Select all visible eligible Leads"
                  onChange={(event) =>
                    onSelected(
                      event.target.checked
                        ? new Set(eligible.map((lead) => lead.id))
                        : new Set(),
                    )
                  }
                />
              </th>
              {["Lead", "Contact", "Status", "Eligibility"].map((value) => (
                <th key={value} className="p-3">
                  {value}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {leads.map((lead) => {
              const why = eligibility(lead);
              return (
                <tr key={lead.id} className="border-t border-(--border-subtle)">
                  <td className="p-3">
                    <input
                      type="checkbox"
                      disabled={Boolean(why)}
                      checked={selected.has(lead.id)}
                      aria-label={`Select ${lead.name}`}
                      onChange={(event) => {
                        const next = new Set(selected);
                        if (event.target.checked) next.add(lead.id);
                        else next.delete(lead.id);
                        onSelected(next);
                      }}
                    />
                  </td>
                  <td className="p-3 font-bold text-(--text-primary)">{lead.name}</td>
                  <td className="p-3 text-(--text-secondary)">
                    {lead.email || lead.phone}
                  </td>
                  <td className="p-3 text-(--text-secondary)">{lead.status}</td>
                  <td
                    className={
                      why || notALeadWarning(lead) ? "p-3 text-(--warning)" : "p-3 text-(--healthy)"
                    }
                  >
                    {why || notALeadWarning(lead) || "Eligible"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </StackedTable>
    </>
  );
}
function NewLeadForm({
  value,
  update,
  match,
}: {
  value: NewLead;
  update: (key: keyof NewLead, value: string) => void;
  match?: Lead;
}) {
  return (
    <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-2">
      {(["name", "email", "phone", "source", "message", "notes"] as const).map(
        (key) => (
          <label
            key={key}
            className={
              key === "message" || key === "notes" ? "sm:col-span-2" : ""
            }
          >
            <span className="mb-1 block text-xs font-bold capitalize text-(--text-muted)">
              {key}
              {key === "name" ? " *" : ""}
            </span>
            <input
              value={value[key]}
              onChange={(event) => update(key, event.target.value)}
              className="h-11 w-full rounded-xl border border-(--border-subtle) bg-(--surface-2) px-3 text-(--text-primary)"
            />
          </label>
        ),
      )}
      {match && (
        <p className="sm:col-span-2 rounded-xl border border-(--healthy)/20 bg-(--healthy-soft) p-3 text-sm text-(--healthy)">
          Existing Lead found: {match.name}. This record will be used if
          eligible.
        </p>
      )}
      {rowError(value) && (
        <p className="sm:col-span-2 text-sm text-(--warning)">
          {rowError(value)}
        </p>
      )}
    </div>
  );
}
function CsvPanel({
  rows,
  selected,
  fileName,
  inputRef,
  onFile,
  onClear,
  onSelected,
}: {
  rows: CsvRow[];
  selected: Set<string>;
  fileName: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onFile: (f: File) => void;
  onClear: () => void;
  onSelected: (v: Set<string>) => void;
}) {
  if (!rows.length)
    return (
      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files[0];
          if (file?.name.endsWith(".csv")) onFile(file);
        }}
        className="rounded-2xl border border-dashed border-(--brand-primary)/30 bg-(--brand-primary-soft) p-6 text-center sm:p-12"
      >
        <FileUp className="mx-auto text-(--brand-primary)" />
        <h3 className="mt-4 font-serif text-xl text-(--text-primary)">Upload Lead CSV</h3>
        <p className="mt-2 text-sm text-(--text-muted)">
          Headers can include Name, Email, Phone, Message, Source, and Notes.
          Quoted commas and line breaks are supported.
        </p>
        <input
          ref={inputRef}
          hidden
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onFile(file);
          }}
        />
        <button
          onClick={() => inputRef.current?.click()}
          className="mt-5 rounded-xl bg-(--brand-primary) px-4 py-2 text-sm font-bold text-(--primary-foreground)"
        >
          Browse file
        </button>
      </div>
    );
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-(--text-primary)">
          {fileName} · {rows.length} rows
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() =>
              onSelected(
                new Set(
                  rows.filter((row) => !row.reason).map((row) => row.rowId),
                ),
              )
            }
            className="text-xs font-bold text-(--brand-primary)"
          >
            Select all eligible
          </button>
          <button
            onClick={() => onSelected(new Set())}
            className="text-xs text-(--text-muted)"
          >
            Clear
          </button>
          <button onClick={onClear} className="text-xs text-(--danger)">
            Remove file
          </button>
        </div>
      </div>
      <div className="mt-4 grid max-h-80 gap-3 overflow-y-auto sm:hidden">
        {rows.map((row) => (
          <label
            key={row.rowId}
            className={`flex items-start gap-3 rounded-2xl border border-(--border-subtle) p-4 ${row.reason ? "opacity-55" : ""}`}
          >
            <input
              type="checkbox"
              disabled={Boolean(row.reason)}
              checked={selected.has(row.rowId)}
              onChange={(event) => {
                const next = new Set(selected);
                if (event.target.checked) next.add(row.rowId);
                else next.delete(row.rowId);
                onSelected(next);
              }}
              className="mt-1 size-5 shrink-0"
            />
            <span className="min-w-0 flex-1">
              <span className="text-[10px] text-(--text-muted)">
                Row {row.rowNumber} · {row.existing ? "Existing" : "New"}
              </span>
              <span className="mt-1 block font-bold text-(--text-primary)">
                {row.name || "Unnamed Lead"}
              </span>
              <span className="mt-1 block break-anywhere text-xs text-(--text-secondary)">
                {row.email || row.phone}
              </span>
              <span
                className={
                  row.reason
                    ? "mt-2 block text-xs text-(--warning)"
                    : "mt-2 block text-xs text-(--healthy)"
                }
              >
                {row.reason || "Eligible"}
              </span>
            </span>
          </label>
        ))}
      </div>
      <StackedTable stackBelow={640} className="mt-4 hidden max-h-80 overflow-y-auto rounded-xl border border-(--border-subtle) sm:block">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-(--surface-2) text-(--text-muted)">
            <tr>
              {[
                "",
                "Row",
                "Lead",
                "Email",
                "Phone",
                "Existing / New",
                "Validation",
              ].map((value) => (
                <th key={value} className="p-3">
                  {value}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.rowId} className="border-t border-(--border-subtle)">
                <td className="p-3">
                  <input
                    type="checkbox"
                    disabled={Boolean(row.reason)}
                    checked={selected.has(row.rowId)}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(row.rowId);
                      else next.delete(row.rowId);
                      onSelected(next);
                    }}
                  />
                </td>
                <td className="p-3 text-(--text-muted)">{row.rowNumber}</td>
                <td className="p-3 text-(--text-primary)">{row.name}</td>
                <td className="p-3 text-(--text-secondary)">{row.email}</td>
                <td className="p-3 text-(--text-secondary)">{row.phone}</td>
                <td className="p-3">
                  <span className="rounded-full bg-(--surface-2) px-2 py-1 text-(--healthy)">
                    {row.existing ? "Existing" : "New"}
                  </span>
                </td>
                <td
                  className={
                    row.reason ? "p-3 text-(--warning)" : "p-3 text-(--healthy)"
                  }
                >
                  {row.reason || "Eligible"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </StackedTable>
    </>
  );
}
function Schedule({
  date,
  time,
  permission,
  onDate,
  onTime,
  onPermission,
}: {
  date: string;
  time: string;
  permission: boolean;
  onDate: (v: string) => void;
  onTime: (v: string) => void;
  onPermission: (v: boolean) => void;
}) {
  return (
    <div id="nurture-schedule" className="mt-5 grid gap-4 rounded-2xl border border-(--border-subtle) p-4 sm:grid-cols-4">
      <div>
        <p className="text-[10px] uppercase text-(--text-muted)">Campaign</p>
        <p className="text-sm text-(--text-primary)">14-Day Nurture</p>
      </div>
      <label>
        <span className="text-[10px] uppercase text-(--text-muted)">
          First Send Date
        </span>
        <input
          type="date"
          required
          value={date}
          onChange={(event) => onDate(event.target.value)}
          className="mt-1 w-full rounded-lg bg-(--surface-2) p-2 text-(--text-primary)"
        />
      </label>
      <label>
        <span className="text-[10px] uppercase text-(--text-muted)">
          First Send Time
        </span>
        <input
          type="time"
          required
          value={time}
          onChange={(event) => onTime(event.target.value)}
          className="mt-1 w-full rounded-lg bg-(--surface-2) p-2 text-(--text-primary)"
        />
      </label>
      <div>
        <p className="text-[10px] uppercase text-(--text-muted)">Timezone</p>
        <p className="text-sm text-(--text-primary)">{NURTURE_TIMEZONE}</p>
      </div>
      <label className="flex items-center gap-3 sm:col-span-4 text-sm text-(--text-secondary)">
        <input
          type="checkbox"
          checked={permission}
          onChange={(event) => onPermission(event.target.checked)}
        />
        SMS permission has been verified for all selected Leads
      </label>
    </div>
  );
}
function Result({
  result,
  onClose,
  onRetry,
}: {
  result: BulkEnrollmentResult;
  onClose: () => void;
  onRetry: () => void;
}) {
  const partial = result.failed.length > 0 && result.enrolled.length > 0;
  const completeFailure = result.failed.length > 0 && result.enrolled.length === 0;
  const counts = enrollmentDisplayCounts(result);
  const retryableFailures = retryableEnrollmentFailures(result.failed);
  return (
    <div className="overflow-y-auto p-6">
      <div className="flex items-start gap-3">
        {completeFailure ? <AlertCircle className="mt-1 text-(--danger)" /> : <CheckCircle2 className="mt-1 text-(--healthy)" />}
        <div>
          <h3 className={`font-serif text-2xl ${completeFailure ? "text-(--danger)" : "text-(--healthy)"}`}>
            {partial ? "Enrollment partially completed" : completeFailure ? "Enrollment could not be completed" : "Nurture started"}
          </h3>
          <p className="mt-1 text-sm text-(--text-secondary)">
            {counts.enrolled} Lead{counts.enrolled === 1 ? " was" : "s were"} enrolled successfully.
          </p>
          <p className="mt-1 text-xs text-(--text-muted)">Request ID: {result.requestId}</p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <p className="rounded-xl bg-(--healthy-soft) p-4 text-(--healthy)">
          {counts.enrolled} enrolled
        </p>
        <p className="rounded-xl bg-(--warning-soft) p-4 text-(--warning)">
          {counts.skipped} skipped
        </p>
        <p className="rounded-xl bg-(--danger-soft) p-4 text-(--danger)">
          {counts.failed} failed
        </p>
      </div>
      <div className="mt-4 grid gap-2 rounded-xl border border-(--border-subtle) bg-(--surface-2) p-4 text-sm text-(--text-secondary) sm:grid-cols-2">
        <p>{counts.newLeadsCreated} new Leads created</p>
        <p>{counts.existingLeads} existing Leads used</p>
        <p>{counts.duplicatesSkipped} duplicates skipped</p>
        <p>{counts.alreadyEnrolled} already enrolled</p>
      </div>
      {[...result.skipped, ...result.failed].map((item, index) => (
        <p key={index} className="mt-2 text-sm text-(--text-secondary)">
          {item.name || item.leadId}: {item.reason}
        </p>
      ))}
      <div className="mt-6 flex flex-col gap-2 min-[380px]:flex-row min-[380px]:justify-end">
        {retryableFailures.length > 0 && <button onClick={onRetry} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-(--brand-primary) px-5 py-2 font-bold text-(--brand-primary)"><RefreshCw size={15} />Retry failed rows</button>}
        <button onClick={onClose} className="min-h-11 rounded-xl bg-(--brand-primary) px-5 py-2 font-bold text-(--primary-foreground)">Close</button>
      </div>
    </div>
  );
}
