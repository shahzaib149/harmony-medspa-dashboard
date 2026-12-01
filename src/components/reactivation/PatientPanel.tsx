"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { DateTime } from "luxon";
import { CalendarCheck, MailX, MessageCircleReply, RefreshCw, Trash2 } from "lucide-react";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { CLINIC_ZONE, campaignLabel, type Patient, type PatientMessage } from "@/lib/reactivation/model";
import { MessageCard } from "./PatientDrawer";
import { DeletePatientDialog } from "./DeletePatientButton";
import d from "./dormant.module.css";

type Detail = { patient: Patient; messages: PatientMessage[] };
type Action = "replied" | "booked" | "opted-out";

function date(value: string, withTime = false) {
  if (!value) return "Not recorded";
  const parsed = DateTime.fromISO(value, { zone: CLINIC_ZONE }).setZone(CLINIC_ZONE);
  return parsed.isValid ? parsed.toFormat(withTime ? "MMM d, yyyy · h:mm a" : "MMM d, yyyy") : "Not recorded";
}

async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed. Please retry.");
  return data;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "P";
}

/**
 * The selected patient, shown beside the list on desktop. Same server actions as PatientDrawer
 * (which stays the phone view and the campaign page's view).
 */
export default function PatientPanel({ patientId, canManage, canDelete, onChanged, onDeleted, enrollSlot }: {
  patientId: string;
  canManage: boolean;
  canDelete: boolean;
  onChanged: (message: string) => void | Promise<void>;
  onDeleted: () => void | Promise<void>;
  enrollSlot?: (patient: Patient) => ReactNode;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [stopId, setStopId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<Action | "">("");
  const [openMessage, setOpenMessage] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const reload = useCallback(async (id: string, signal?: AbortSignal) => {
    setLoading(true); setError("");
    try { setDetail(await json<Detail>("/api/reactivation/patients/" + id, { signal })); }
    catch (e) { if (!signal?.aborted) setError(e instanceof Error ? e.message : "Could not load this patient."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setDetail(null); setStopId(null); setOpenMessage(null);
    void reload(patientId, controller.signal);
    return () => controller.abort();
  }, [patientId, reload]);

  async function patientAction(action: Action) {
    if (actionBusy) return;
    setActionBusy(action); setError("");
    try {
      const r = await json<{ stopped: number }>("/api/reactivation/patients/" + patientId + "/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const label = action === "replied" ? "Marked as replied" : action === "booked" ? "Marked as booked" : "Unsubscribed from emails";
      await reload(patientId);
      await onChanged(label + (r.stopped ? " · " + r.stopped + " enrollment stopped" : ""));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update this patient."); }
    finally { setActionBusy(""); }
  }

  async function stop() {
    if (!stopId) return;
    setBusy(true); setError("");
    try {
      await json("/api/reactivation/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enrollmentIds: [stopId] }) });
      setStopId(null);
      await reload(patientId);
      await onChanged("Removed from campaign. Sent messages stay in history.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not remove from the campaign."); }
    finally { setBusy(false); }
  }

  const patient = detail?.patient;
  if (!patient) {
    return (
      <div className={d.profile}>
        {loading && <LoadingRegion label="Loading patient" className="grid gap-4"><div className="flex items-center gap-4"><Skeleton className="size-14 rounded-full" /><div className="grid gap-2"><Skeleton className="h-5 w-48 rounded-full" /><Skeleton className="h-3 w-40 rounded-full" /></div></div><Skeleton className="h-9 w-2/3 rounded-xl" /><Skeleton className="h-24 w-full rounded-2xl" /><Skeleton className="h-16 w-full rounded-2xl" /></LoadingRegion>}
        {error && <div className={d.inlineError} role="alert"><span>{error}</span><button type="button" onClick={() => void reload(patientId)}>Try again</button></div>}
      </div>
    );
  }

  const enrollments = [...patient.enrollments].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const locked = busy || Boolean(actionBusy);
  return (
    <div className={d.profile} key={patient.id}>
      <div className={d.profileHead}>
        <span className={d.bigAvatar} aria-hidden="true">{initials(patient.name)}</span>
        <div>
          <p className={d.kicker}>Patient profile</p>
          <h2>{patient.name}</h2>
          <p className={d.profileSub}>{patient.email || "No email on file"} · <span className={d.status} data-booked={patient.status === "Booked" || undefined}>{patient.status}</span></p>
        </div>
      </div>

      {error && <div className={d.inlineError} role="alert"><span>{error}</span></div>}

      {canManage && (
        <div className={d.actions}>
          {!locked && enrollSlot?.(patient)}
          {([["replied", "Mark replied", MessageCircleReply], ["booked", "Mark booked", CalendarCheck], ["opted-out", "Unsubscribe", MailX]] as const).map(([action, label, Icon]) => (
            <button key={action} type="button" className={d.ghost} disabled={locked} onClick={() => void patientAction(action)}>
              {actionBusy === action ? <RefreshCw size={13} className="animate-spin" /> : <Icon size={13} />}{label}
            </button>
          ))}
          {canDelete && <button type="button" className={`${d.ghost} ${d.danger}`} disabled={locked} onClick={() => setDeleteOpen(true)}><Trash2 size={13} />Delete</button>}
        </div>
      )}

      <p className={d.sectionKicker}>Reactivation</p>
      {!enrollments.length ? (
        <p className={d.muted}>Not invited to a reactivation campaign yet.</p>
      ) : (
        <div className={d.enrollments}>
          {enrollments.map((e) => (
            <article key={e.id} className={d.enrollment} data-state={e.status.toLowerCase()}>
              <div className={d.enrollmentTop}>
                <b>{campaignLabel(e.campaign)}</b>
                <span className={d.state}>{e.status}</span>
              </div>
              <p className={d.step}>{e.currentStep || "No step recorded"}</p>
              <dl className={d.enrollmentFacts}>
                <div><dt>Invited</dt><dd>{date(e.createdAt)}</dd></div>
                <div><dt>Last sent</dt><dd>{date(e.lastSentAt)}</dd></div>
                <div><dt>Next send</dt><dd>{date(e.nextSendAt, true)}</dd></div>
                {e.stopReason && <div><dt>Stopped because</dt><dd>{e.stopReason}</dd></div>}
              </dl>
              {canManage && (stopId === e.id ? (
                <div className={d.confirm}>
                  <p>Remove {patient.name.split(" ")[0]} from this campaign? No more emails are scheduled; sent messages stay in history.</p>
                  <div><button type="button" className={d.ghost} disabled={busy} onClick={() => setStopId(null)}>Keep</button><button type="button" className={`${d.ghost} ${d.danger}`} disabled={busy} onClick={() => void stop()}>{busy ? "Removing…" : "Remove from campaign"}</button></div>
                </div>
              ) : (
                <button type="button" className={d.textButton} disabled={locked} onClick={() => setStopId(e.id)}>Remove from campaign</button>
              ))}
            </article>
          ))}
        </div>
      )}

      <p className={d.sectionKicker}>Messages · {detail.messages.length}</p>
      {!detail.messages.length ? (
        <p className={d.muted}>No messages logged for this patient yet.</p>
      ) : (
        <div className={d.messages}>
          {detail.messages.map((m) => <MessageCard key={m.id} message={m} open={openMessage === m.id} onToggle={() => setOpenMessage((current) => (current === m.id ? null : m.id))} />)}
        </div>
      )}

      <p className={d.sectionKicker}>Details</p>
      <dl className={d.details}>
        {([
          ["Email", patient.email],
          ["Phone", patient.phone],
          ["Last visit", patient.lastVisit ? date(patient.lastVisit) : ""],
          ["Days since last visit", patient.days === null ? "" : String(patient.days)],
          ["Last treatment", patient.lastTreatment],
          ["Email consent", patient.emailConsent ? "Yes" : ""],
          ["Opted out", patient.optedOut ? "Yes" : "No"],
          ["Do not contact", patient.doNotContact ? "Yes" : "No"],
          ["Future booking", patient.futureBooking ? "Yes" : "No"],
        ] as const).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd className={value ? "" : d.missing}>{value || "Not recorded"}</dd></div>
        ))}
      </dl>

      {canDelete && <DeletePatientDialog id={patient.id} name={patient.name} open={deleteOpen} onClose={() => setDeleteOpen(false)} onDeleted={onDeleted} />}
    </div>
  );
}
