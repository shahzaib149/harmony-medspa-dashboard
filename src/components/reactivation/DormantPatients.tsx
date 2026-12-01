"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DateTime } from "luxon";
import { CalendarClock, Download, Plus, RefreshCw, Search, Users, X, XCircle } from "lucide-react";
import { Toast } from "@/components/ui/Toast";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { DEFAULT_CAMPAIGN, campaignLabel, CLINIC_ZONE, MAX_ENROLL, MAX_PER_DAY, staggeredSendAt, currentEnrollment, exclusionReasons, nextClinicSend, clinicSendISO, type Patient, type Workspace, type EnrollmentResult } from "@/lib/reactivation/model";
import PatientDialog from "./PatientDialog";
import AddPatients from "./AddPatients";
import PatientDrawer from "./PatientDrawer";
import PatientPanel from "./PatientPanel";
import s from "./reactivation.module.css";
import d from "./dormant.module.css";

function date(value: string, withTime = false) {
  if (!value) return "Not recorded";
  const parsed = DateTime.fromISO(value, { zone: CLINIC_ZONE }).setZone(CLINIC_ZONE);
  return parsed.isValid ? parsed.toFormat(withTime ? "MMM d, yyyy · h:mm a ZZZZ" : "MMM d, yyyy") : "Not recorded";
}
const LIST_STEP = 60;
const count = (n: number) => n.toLocaleString("en-US");
function downloadCsv(filename: string, rows: string[][]) {
  const text = rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v)).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Read the clock only from event handlers; the server re-checks the send time.
const currentTime = () => Date.now();
async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed. Please retry.");
  return data;
}

type Tab = "all" | "ready" | "active" | "booked" | "out";
type SortKey = "name" | "status" | "journey";
const isReady = (p: Patient) => !currentEnrollment(p) && !exclusionReasons(p, DEFAULT_CAMPAIGN).length;
const inTab = (p: Patient, tab: Tab) =>
  tab === "all" || (tab === "ready" && isReady(p)) || (tab === "active" && Boolean(currentEnrollment(p))) || (tab === "booked" && p.status === "Booked") || (tab === "out" && p.optedOut);

/** Where a patient is in reactivation, in plain words. */
function journey(p: Patient): { label: string; tone: "out" | "booked" | "active" | "paused" | "done" | "stopped" | "new" } {
  if (p.optedOut) return { label: "Unsubscribed", tone: "out" };
  if (p.status === "Booked") return { label: "Booked", tone: "booked" };
  const current = currentEnrollment(p);
  if (current) return { label: `${current.status} · ${current.currentStep || campaignLabel(current.campaign)}`, tone: current.status === "Active" ? "active" : "paused" };
  const last = [...p.enrollments].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const short = (campaign: string) => campaignLabel(campaign).replace(/\s*Reactivation\s*\d{4}$/i, " emails");
  if (last) return last.status === "Completed" ? { label: `Finished ${short(last.campaign)}`, tone: "done" } : { label: `${last.status} · ${short(last.campaign)}`, tone: "stopped" };
  return { label: "Never contacted", tone: "new" };
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "P";
}

function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1180px)");
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return desktop;
}

export default function DormantPatients({ initial, initialError, canManage, canDelete = false }: { initial: Workspace | null; initialError: string; canManage: boolean; canDelete?: boolean }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [error, setError] = useState(initialError);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(LIST_STEP);
  const [perDay, setPerDay] = useState("");
  const [resultRows, setResultRows] = useState<string[][]>([]);
  const [sort, setSort] = useState<SortKey>("name");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState(false);
  const [campaign, setCampaign] = useState(initial?.campaigns.includes(DEFAULT_CAMPAIGN) ? DEFAULT_CAMPAIGN : initial?.campaigns[0] || "");
  const [send, setSend] = useState("");
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [result, setResult] = useState<EnrollmentResult | null>(null);
  const [toast, setToast] = useState<{ message: string; variant: "success" | "danger" | "warning" } | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const loadVersion = useRef(0);
  const isDesktop = useIsDesktop();

  const load = useCallback(async () => {
    const version = ++loadVersion.current; setLoading(true); setError("");
    try {
      const next = await json<Workspace>("/api/reactivation/patients?scope=all");
      if (version !== loadVersion.current) return;
      setData(next); setSelected(new Set()); setCampaign((c) => (next.campaigns.includes(c) ? c : next.campaigns[0] || ""));
    } catch (e) { if (version === loadVersion.current) setError(e instanceof Error ? e.message : "Could not load patients."); }
    finally { if (version === loadVersion.current) setLoading(false); }
  }, []);

  const patients = useMemo(() => data?.patients ?? [], [data]);
  const counts = useMemo(() => ({
    all: patients.length,
    ready: patients.filter(isReady).length,
    active: patients.filter((p) => Boolean(currentEnrollment(p))).length,
    booked: patients.filter((p) => p.status === "Booked").length,
    out: patients.filter((p) => p.optedOut).length,
  }), [patients]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return patients
      .filter((p) => inTab(p, tab) && [p.name, p.email, p.phone, p.phone.replace(/\D/g, "")].some((v) => v.toLowerCase().includes(needle)))
      .sort((a, b) => sort === "status" ? a.status.localeCompare(b.status) || a.name.localeCompare(b.name)
        : sort === "journey" ? journey(a).label.localeCompare(journey(b).label) || a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name));
  }, [patients, query, tab, sort]);
  const rows = visible.slice(0, shown);

  // Changing what is shown clears the selection so hidden rows are never enrolled by accident.
  function refilter(apply: () => void) { apply(); setShown(LIST_STEP); setSelected(new Set()); }

  // Moving to a phone-sized window should not pop the desktop selection open as a drawer.
  useEffect(() => { if (!isDesktop) setPatientId(null); }, [isDesktop]);

  // Desktop keeps one patient open on the right: the first in the list by default.
  useEffect(() => {
    if (!isDesktop || !visible.length) return;
    if (patientId && visible.some((p) => p.id === patientId)) return;
    setPatientId(visible[0].id);
  }, [isDesktop, visible, patientId]);

  const selectedPatients = patients.filter((p) => selected.has(p.id));
  const excluded = selectedPatients.map((p) => ({ patient: p, reasons: exclusionReasons(p, campaign) })).filter((p) => p.reasons.length);
  const eligibleCount = selectedPatients.length - excluded.length;
  const readySelected = selectedPatients.filter(isReady).length;
  const sendISO = clinicSendISO(send);
  const validSend = Boolean(sendISO && Date.parse(sendISO) > now);
  const perDayValue = perDay.trim() ? Number(perDay) : null;
  const validPerDay = perDayValue === null || (Number.isInteger(perDayValue) && perDayValue >= 1 && perDayValue <= MAX_PER_DAY);
  const sendDays = perDayValue && validPerDay && eligibleCount ? Math.ceil(eligibleCount / perDayValue) : 1;
  const lastStart = sendISO && perDayValue && validPerDay && eligibleCount ? staggeredSendAt(sendISO, eligibleCount - 1, perDayValue) : sendISO;
  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));

  function toggle(id: string) { setSelected((old) => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  // Enroll a single patient from the profile through the same review step.
  function enrollOne(id: string) { setSelected(new Set([id])); if (!isDesktop) setPatientId(null); void openReview([id]); }
  async function openReview(ids: string[] = [...selected]) {
    setReviewError(""); setNow(currentTime()); setSend(nextClinicSend()); setModal(true); setBusy(true);
    try {
      const fresh = await json<Workspace>("/api/reactivation/patients?scope=all");
      // Keep deleted selected records visible so the server can explicitly report them.
      setData({ ...fresh, patients: [...fresh.patients, ...patients.filter((p) => ids.includes(p.id) && !fresh.patients.some((n) => n.id === p.id))] });
      setCampaign((c) => (fresh.campaigns.includes(c) ? c : fresh.campaigns[0] || ""));
    } catch (e) { setReviewError(e instanceof Error ? e.message : "Could not verify eligibility."); }
    finally { setBusy(false); }
  }
  async function enroll() {
    if (!eligibleCount || !validSend || !sendISO || busy || reviewError) return;
    setBusy(true);
    try {
      const next = await json<EnrollmentResult>("/api/reactivation/enroll", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientIds: [...selected], campaign, firstSendAt: sendISO, perDay: validPerDay ? perDayValue : null }) });
      const skipped = new Map(next.skipped.map((r) => [r.id, r.reason]));
      setResultRows([["Name", "Email", "Outcome", "Reason"], ...selectedPatients.map((p) => [p.name, p.email, skipped.has(p.id) ? "Skipped" : "Enrolled", skipped.get(p.id) || ""])]);
      setResult(next); setToast({ message: next.created + " enrolled · " + next.skipped.length + " skipped", variant: next.skipped.length ? "warning" : "success" }); setModal(false); setSelected(new Set()); await load(); router.refresh();
    } catch (e) { setReviewError(e instanceof Error ? e.message : "Enrollment failed."); }
    finally { setBusy(false); }
  }

  const enrollSlot = (patient: Patient) => {
    if (!canManage) return null;
    const current = currentEnrollment(patient);
    if (current) return null;
    const reasons = exclusionReasons(patient, campaign || DEFAULT_CAMPAIGN).filter((r) => r !== "Already active in this campaign");
    return (
      <>
        <button type="button" className={d.primary} disabled={reasons.length > 0 || busy} onClick={() => enrollOne(patient.id)} title={reasons.length ? "Can’t invite: " + reasons.join("; ") : undefined}>
          <Plus size={14} />Invite to {campaignLabel(campaign || DEFAULT_CAMPAIGN)}
        </button>
        {reasons.length > 0 && <span className={d.cantInvite}>Can’t invite: {reasons.join("; ")}</span>}
      </>
    );
  };
  const onPatientChanged = async (message: string) => { setToast({ message, variant: "success" }); await load(); router.refresh(); };

  const TABS: [Tab, string][] = [["all", "All"], ["ready", "Ready to contact"], ["active", "In reactivation"], ["booked", "Booked"], ["out", "Unsubscribed"]];

  return (
    <div className={d.page}>
      {toast && <Toast {...toast} onClose={() => setToast(null)} />}

      <header className={d.head}>
        <div>
          <p className={d.eyebrow}>Patients</p>
          <h1 className={d.title}>Dormant <em>patients</em></h1>
          <p className={d.lead}>Past patients who haven’t been back. Pick who to invite, and follow each one’s return.</p>
        </div>
        <div className={d.headActions}>
          {canManage && <AddPatients onAdded={load} />}
          <button type="button" className={d.iconButton} onClick={() => void load()} disabled={loading} aria-label="Refresh patients"><RefreshCw size={15} className={loading ? "animate-spin" : ""} /></button>
        </div>
      </header>

      <div className={d.strip}>
        {([["Patients", counts.all, "in the patient directory"], ["Ready to contact", counts.ready, "email on file, nothing blocking"], ["In reactivation", counts.active, "invited and not finished"], ["Booked", counts.booked, "came back"], ["Unsubscribed", counts.out, "won’t be emailed"]] as const).map(([label, value, hint]) => (
          <div key={label} className={d.cell}>
            <span className={d.kicker}>{label}</span>
            <b className={`${d.big} ${label === "Booked" ? d.ok : ""}`}>{data ? count(value) : <Skeleton className="my-1 h-8 w-16 rounded-md" />}</b>
            <span className={d.sub}>{hint}</span>
          </div>
        ))}
      </div>

      {result && (
        <div className={d.result} role="status">
          <strong>{result.created} patients invited · {result.skipped.length} skipped</strong>
          <button type="button" className={d.textButton} onClick={() => downloadCsv("reactivation-enrollment-" + new Date().toISOString().slice(0, 10) + ".csv", resultRows)}><Download size={13} />Download results</button>
          <button type="button" className={d.textButton} onClick={() => setResult(null)} aria-label="Dismiss enrollment results">Dismiss</button>
          {result.skipped.length > 0 && <ul>{result.skipped.map((p) => <li key={p.id}><strong>{p.name}</strong> · {p.reason}</li>)}</ul>}
        </div>
      )}

      <div className={d.bar}>
        <nav className={d.tabs} aria-label="Patient groups">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" className={d.tab} aria-pressed={tab === key} onClick={() => refilter(() => setTab(key))}>
              {label} <small>{data ? count(counts[key]) : ""}</small>
            </button>
          ))}
        </nav>
        <div className={d.tools}>
          <label className={d.search}>
            <Search size={15} aria-hidden="true" />
            <input aria-label="Search patients by name, email or phone" placeholder="Search name or email" value={query} onChange={(e) => { const v = e.target.value; refilter(() => setQuery(v)); }} />
          </label>
          <select aria-label="Sort patients" className={d.select} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="name">Name A to Z</option>
            <option value="journey">Reactivation stage</option>
            <option value="status">Status</option>
          </select>
        </div>
      </div>
      {data && <p className={d.note}>{data.source} · last visit dates and treatments will show here once they’re in the patient list.</p>}

      {error ? (
        <div className={d.empty} role="alert"><XCircle size={24} /><h3>Patient records couldn’t be loaded</h3><p>{error}</p><button type="button" className={d.ghost} onClick={() => void load()}>Try again</button></div>
      ) : (
        <div className={d.split}>
          <section className={d.listCard} aria-label="Patients" aria-busy={loading}>
            <div className={d.listHead}>
              {canManage && (
                <input
                  type="checkbox"
                  aria-label="Select every patient in this view"
                  checked={allVisibleSelected}
                  onChange={(e) => setSelected((old) => { const next = new Set(old); visible.forEach((p) => (e.target.checked ? next.add(p.id) : next.delete(p.id))); return next; })}
                />
              )}
              <span>{count(visible.length)} {visible.length === 1 ? "patient" : "patients"}{canManage ? " · tick to invite" : ""}</span>
            </div>
            {loading && !data ? (
              <LoadingRegion label="Loading patients" className="grid gap-2 p-4">{[0, 1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}</LoadingRegion>
            ) : !visible.length ? (
              <div className={d.listEmpty}><Search size={22} /><p>No patients match. Try another group or search.</p></div>
            ) : (
              <div className={d.list}>
                {rows.map((p) => {
                  const stage = journey(p);
                  return (
                    <div key={p.id} className={d.item} data-open={patientId === p.id || undefined} data-checked={selected.has(p.id) || undefined}>
                      {canManage && <input type="checkbox" aria-label={"Select " + p.name} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />}
                      <button type="button" className={d.itemButton} onClick={() => setPatientId(p.id)} aria-pressed={patientId === p.id}>
                        <span className={d.avatar} aria-hidden="true">{initials(p.name)}</span>
                        <span className={d.itemText}>
                          <b>{p.name}</b>
                          <span className={d.stage} data-tone={stage.tone}><i aria-hidden="true" />{stage.label}</span>
                        </span>
                      </button>
                    </div>
                  );
                })}
                {visible.length > rows.length && (
                  <button type="button" className={d.showMore} onClick={() => setShown((n) => n + LIST_STEP)}>Show {Math.min(LIST_STEP, visible.length - rows.length)} more · {count(visible.length - rows.length)} left</button>
                )}
              </div>
            )}
          </section>

          {isDesktop && (
            <section className={d.panel} aria-label="Selected patient">
              {patientId
                ? <PatientPanel key={patientId} patientId={patientId} canManage={canManage} canDelete={canDelete} enrollSlot={enrollSlot} onChanged={onPatientChanged} onDeleted={async () => { setPatientId(null); await onPatientChanged("Patient and reactivation history permanently deleted."); }} />
                : <p className={d.panelEmpty}>Choose a patient to see their reactivation and messages.</p>}
            </section>
          )}
        </div>
      )}

      {canManage && selected.size > 0 && (
        <div className={d.bulk} role="region" aria-label="Selected patients">
          <span><b>{count(selected.size)} selected</b> · {readySelected === selected.size ? "all ready to contact" : `${count(readySelected)} ready to contact`}</span>
          <button type="button" className={d.bulkClear} onClick={() => setSelected(new Set())}><X size={13} />Clear</button>
          <button type="button" className={d.bulkPrimary} disabled={loading} onClick={() => void openReview()}><Users size={14} />Invite to reactivation</button>
        </div>
      )}

      <PatientDialog open={modal} onClose={() => { if (!busy) setModal(false); }} title="Review reactivation invitation" eyebrow="Plan the next conversation" busy={busy} footer={<><button className={s.button} disabled={busy} onClick={() => setModal(false)}>Cancel</button><button className={s.button + " " + s.primary} disabled={busy || !eligibleCount || !validSend || !campaign || Boolean(reviewError) || selected.size > MAX_ENROLL || !validPerDay || data?.unsubscribeReady === false} onClick={enroll}>{busy ? "Inviting…" : "Invite " + eligibleCount.toLocaleString("en-US") + (eligibleCount === 1 ? " patient" : " patients")}</button></>}>
        {data?.unsubscribeReady === false && <p role="alert" className={s.notice + " " + s.warning}><strong>Invitations are blocked:</strong> unsubscribe links aren’t configured on the server yet, so emails would go out with a broken unsubscribe link. Add REACTIVATION_UNSUBSCRIBE_SECRET in the hosting settings and redeploy.</p>}
        <p className={s.muted}>{selectedPatients.length} selected · <strong>{eligibleCount} eligible</strong> · {excluded.length} excluded</p>
        <label className={s.label}>Campaign<select className={s.input} disabled={busy} value={campaign} onChange={(e) => setCampaign(e.target.value)}>{data?.campaigns.map((c) => <option key={c} value={c}>{campaignLabel(c)}</option>)}</select></label>
        <label className={s.label}>First Send At · America/New_York<input className={s.input} type="datetime-local" value={send} disabled={busy} onChange={(e) => { setNow(currentTime()); setSend(e.target.value); }} /></label>
        <label className={s.label}>Patients per day · optional<input className={s.input} type="number" min={1} max={MAX_PER_DAY} step={1} inputMode="numeric" placeholder="Leave blank to start everyone at the same time" value={perDay} disabled={busy} onChange={(e) => setPerDay(e.target.value)} /></label>
        {!validPerDay && <p role="alert" className={s.notice + " " + s.warning}>Enter a whole number from 1 to {count(MAX_PER_DAY)}, or leave it blank.</p>}
        {validPerDay && perDayValue && eligibleCount > 0 && <p className={s.notice}>First emails start over <strong>{sendDays} {sendDays === 1 ? "day" : "days"}</strong>, {count(Math.min(perDayValue, eligibleCount))} per day. The last group starts {date(lastStart || "", true)}.</p>}
        <p className={s.muted}><CalendarClock size={14} className="inline mr-2" />Scheduled in the clinic’s timezone. Inviting queues the first email for your reactivation automation.</p>
        {!validSend && <p role="alert" className={s.notice + " " + s.warning}>Choose a valid future date and time.</p>}
        {selected.size > MAX_ENROLL && <p role="alert" className={s.notice + " " + s.warning}>Select up to {MAX_ENROLL.toLocaleString("en-US")} patients per invitation.</p>}
        {excluded.length > 0 && <div className={s.notice + " " + s.warning}><strong>{excluded.length} patients will be excluded</strong><ul className={s.exclusions}>{excluded.map(({ patient, reasons }) => <li key={patient.id}><strong>{patient.name}</strong> · {reasons.join("; ")}</li>)}</ul></div>}
        {reviewError && <div role="alert" className={s.notice + " " + s.warning}>{reviewError}<button className={s.button + " mt-2"} disabled={busy} onClick={() => void openReview()}>Recheck eligibility</button></div>}
      </PatientDialog>

      {!isDesktop && (
        <PatientDrawer
          patientId={patientId}
          onClose={() => setPatientId(null)}
          canManage={canManage}
          canDelete={canDelete}
          onChanged={onPatientChanged}
          enrollSlot={(patient) => {
            if (!canManage) return null;
            const current = currentEnrollment(patient);
            const reasons = exclusionReasons(patient, campaign || DEFAULT_CAMPAIGN).filter((r) => r !== "Already active in this campaign");
            return current ? <p className={s.notice}>Enrolled in {campaignLabel(current.campaign)} · {current.currentStep}</p> : <><button className={s.button + " " + s.primary} disabled={reasons.length > 0 || busy} onClick={() => enrollOne(patient.id)}><Plus size={15} />Invite to {campaignLabel(campaign || DEFAULT_CAMPAIGN)}</button>{reasons.length > 0 && <p className={s.muted}>Can’t invite: {reasons.join("; ")}.</p>}</>;
          }}
        />
      )}
    </div>
  );
}
