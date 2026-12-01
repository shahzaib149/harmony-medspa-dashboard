"use client";

import { LoadingRegion, Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Mail,
  MessageSquare,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import CampaignConversationTable, {
  groupConversations,
  type Conversation,
} from "@/components/campaigns/CampaignConversationTable";
import { DestructiveConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Alert } from "@/components/ui/Alert";
import { Toast } from "@/components/ui/Toast";
import DisconnectedEnrollmentCleanupModal, {
  type CleanupAction,
} from "@/components/campaigns/DisconnectedEnrollmentCleanupModal";
import {
  formatCampaignDate,
  isCampaignDateToday,
} from "@/lib/campaigns/campaign-date";
import {
  campaignDeliveryFor,
  displayedNextTouch,
  sentStepsForLead,
} from "@/lib/campaigns/campaign-display";
import type { CampaignSummary, NurtureEnrollment } from "@/lib/types/campaigns";
import type { MessageLog } from "@/types/message-log";
import { LeadsToolbar, NurtureLeadRows, SpeedLeadRows } from "@/components/campaigns/CampaignLeadRows";
import { CommunicationOverview } from "@/components/campaigns/workspace/CommunicationOverview";
import ConversationDrawer from "@/components/campaigns/workspace/ConversationDrawer";
import cd from "./campaign-detail.module.css";

const AddLeadsToCampaignModal = dynamic(() => import("@/components/campaigns/AddLeadsToCampaignModal"));

type SpeedLead = {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: string;
  source: string;
  createdAt: string;
  lastContactedAt: string | null;
  emailSentStatus: string;
  smsSentStatus: string;
  replied: boolean;
};
export type CampaignDetailData = {
  campaign: CampaignSummary;
  leads: Array<NurtureEnrollment | SpeedLead>;
  messages: MessageLog[];
};
const REFERENCE_NOW = Date.now();

export default function CampaignDetailClient({ slug, initial, initialError = "" }: { slug: string; initial: CampaignDetailData | null; initialError?: string }) {
  const { role } = useAuth();
  const router = useRouter(),
    searchParams = useSearchParams(),
    rawTab = searchParams.get("tab");
  const tab =
    rawTab === "leads"
      ? "leads"
      : rawTab === "conversations" ||
          rawTab === "message-history" ||
          rawTab === "messages"
        ? "conversations"
        : "overview";
  const [data, setData] = useState<CampaignDetailData | null>(initial),
    [loading, setLoading] = useState(!initial),
    [error, setError] = useState(initialError),
    [addOpen, setAddOpen] = useState(false),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("All"),
    [step, setStep] = useState("All"),
    [stopTarget, setStopTarget] = useState<NurtureEnrollment | null>(null),
    [stopping, setStopping] = useState(false),
    [removeTarget, setRemoveTarget] = useState<NurtureEnrollment | null>(null),
    [removing, setRemoving] = useState(false),
    [conversation, setConversation] = useState<Conversation | null>(null),
    [cleanup, setCleanup] = useState<{
      open: boolean;
      enrollmentId: string | null;
      action: CleanupAction;
    }>({ open: false, enrollmentId: null, action: "review" }),
    [cleanupToast, setCleanupToast] = useState("");
  const load = useCallback(async (showLoading = true) => {
    if (showLoading) {
      setLoading(true);
      setError("");
    }
    try {
      const response = await fetch(`/api/airtable/campaigns/${slug}`, {
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setData(body);
      return true;
    } catch (event) {
      if (showLoading) setError(event instanceof Error ? event.message : "Could not load campaign");
      return false;
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [slug]);
  useEffect(() => {
    if (!initial) void load();
  }, [initial, load]);
  useEffect(() => {
    if (rawTab === "message-history" || rawTab === "messages")
      router.replace(`/campaigns/${slug}?tab=conversations`, { scroll: false });
  }, [rawTab, router, slug]);
  useEffect(() => {
    if (!cleanupToast) return;
    const timeout = window.setTimeout(() => setCleanupToast(""), 5_000);
    return () => window.clearTimeout(timeout);
  }, [cleanupToast]);
  const visible = useMemo(
    () =>
      data?.leads
        .filter((item) => {
          const nurture = "airtableRecordId" in item,
            lead = nurture ? item.lead : item,
            itemStatus = nurture ? item.status : item.status,
            itemStep = nurture ? item.currentStep : "",
            haystack =
              `${lead?.name ?? ""} ${lead?.email ?? ""} ${lead?.phone ?? ""}`.toLowerCase();
          return (
            (status === "All" || itemStatus === status) &&
            (step === "All" || itemStep === step) &&
            haystack.includes(query.toLowerCase())
          );
        })
        .sort((a, b) => {
          const statusRank = (item: typeof a) => {
            const itemStatus = "airtableRecordId" in item ? item.status : item.status;
            if (itemStatus === "Active") return 1;
            if (itemStatus === "Stopped") return 2;
            if (itemStatus === "Completed") return 3;
            return 4;
          };
          const rankA = statusRank(a);
          const rankB = statusRank(b);
          if (rankA !== rankB) return rankA - rankB;

          const getTime = (item: typeof a) => {
            if ("airtableRecordId" in item) {
              const next = Date.parse(item.nextSendAt || "");
              if (item.status === "Active" && Number.isFinite(next)) return next;
              const last = Date.parse(item.lastSentAt || item.createdAt || "");
              return Number.isFinite(last) ? last : 0;
            }
            const last = Date.parse(item.lastContactedAt || item.createdAt || "");
            return Number.isFinite(last) ? last : 0;
          };

          const timeA = getTime(a);
          const timeB = getTime(b);
          if (rankA === 1) {
            return timeA - timeB;
          }
          return timeB - timeA;
        }) ?? [],
    [data, query, status, step],
  );
  const disconnectedEnrollments = useMemo(
    () =>
      data?.leads.filter(
        (item): item is NurtureEnrollment =>
          "airtableRecordId" in item && !item.lead,
      ) ?? [],
    [data],
  );
  async function stopNurture() {
    if (!stopTarget) return;
    setStopping(true);
    const target = stopTarget;
    const response = await fetch(
      `/api/airtable/nurture-enrollments/${target.airtableRecordId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop" }),
      },
    );
    setStopping(false);
    if (response.ok) {
      setData((current) =>
        current
          ? {
              ...current,
              leads: current.leads.map((item) =>
                "airtableRecordId" in item &&
                item.airtableRecordId === target.airtableRecordId
                  ? {
                      ...item,
                      status: "Stopped",
                      stopReason: "Manual",
                      stoppedAtStep: item.currentStep,
                    }
                  : item,
              ),
            }
          : current,
      );
      setStopTarget(null);
      window.setTimeout(() => void load(), 0);
    } else
      setError(
        `Could not stop nurture for ${target.lead?.name ?? "this Lead"}. Try again.`,
      );
  }
  async function removeEnrollment() {
    if (!removeTarget) return;
    setRemoving(true);
    setError("");
    const target = removeTarget;
    try {
      const response = await fetch(
        `/api/airtable/nurture-enrollments/${target.airtableRecordId}`,
        { method: "DELETE" },
      );
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(body.error || "The enrollment could not be removed");
      }
      setData((current) =>
        current
          ? {
              ...current,
              leads: current.leads.filter(
                (item) =>
                  !("airtableRecordId" in item) ||
                  item.airtableRecordId !== target.airtableRecordId,
              ),
            }
          : current,
      );
      setRemoveTarget(null);
      setCleanupToast(
        `${target.lead?.name ?? "Lead"} was removed from 14-Day Nurture.`,
      );
      window.setTimeout(() => void load(false), 0);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : `Could not remove ${target.lead?.name ?? "this Lead"} from the campaign.`,
      );
    } finally {
      setRemoving(false);
    }
  }
  if (loading)
    return (
      <LoadingRegion label="Loading campaign" className="grid gap-4">
        <Skeleton className="h-4 w-32 rounded-full" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-28 rounded-2xl" />)}</div>
        <Skeleton className="h-11 w-full max-w-md rounded-xl" />
        <div className="overflow-hidden rounded-2xl border" style={{ borderColor: "var(--border-subtle)" }}><SkeletonRows rows={6} /></div>
      </LoadingRegion>
    );
  if (error || !data)
    return (
      <div role="alert" className="grid justify-items-center gap-3 p-10 text-center text-sm" style={{ color: "var(--danger-text)" }}>
        <p>{error || "Campaign not found"}</p>
        <button onClick={() => void load()} className="mt-3 rounded-lg border px-4 py-2">
          Retry
        </button>
      </div>
    );
  const c = data.campaign,
    nurture = c.slug === "14-day-nurture",
    failed = data.messages.filter(
      (message) => message.deliveryStatus === "Failed",
    ).length;
  const conversationLeads = data.leads.flatMap((item) =>
    "airtableRecordId" in item
      ? item.lead
        ? [
            {
              id: item.lead.id,
              name: item.lead.name,
              email: item.lead.email,
              phone: item.lead.phone,
              status: item.status,
              currentStep: item.currentStep,
            },
          ]
        : []
      : [
          {
            id: item.id,
            name: item.name,
            email: item.email,
            phone: item.phone,
            status: item.status,
          },
        ],
  );
  const conversations = groupConversations(data.messages, conversationLeads),
    sms = data.messages.filter((message) => message.channel === "SMS").length,
    email = data.messages.filter(
      (message) => message.channel === "Email",
    ).length;
  const enrollments = data.leads.filter((item): item is NurtureEnrollment => "airtableRecordId" in item);
  const repliedCount = data.leads.filter((item) => "replied" in item && item.replied).length;
  const speedLeads = visible.filter((item): item is SpeedLead => !("airtableRecordId" in item));
  const stripCells: Array<{ label: string; value: string | number; sub: string; tone?: "ok" }> = nurture
    ? [
        { label: "Enrolled", value: c.totalLeads, sub: "all time" },
        { label: "In progress", value: c.activeLeads, sub: `${c.metrics.dueToday ?? 0} ${Number(c.metrics.dueToday) === 1 ? "message" : "messages"} due today` },
        { label: "Finished", value: c.completedLeads, sub: "received every message", tone: "ok" },
        { label: "Stopped early", value: c.metrics.stopped ?? 0, sub: "booked, replied or not a lead" },
      ]
    : [
        { label: "Leads handled", value: c.totalLeads, sub: "all time" },
        { label: "Booked", value: c.metrics.bookedLeads ?? 0, sub: "came in after the reply", tone: "ok" },
        { label: "Replied", value: repliedCount, sub: "answered a message" },
        { label: "Last activity", value: shortDay(c.lastActivity), sub: formatCampaignDate(c.lastActivity) },
      ];
  const deliveredShare = c.messagesSent ? Math.max(0, Math.min(100, ((c.messagesSent - failed) / c.messagesSent) * 100)) : 100;
  const goTab = (key: string) => router.replace(`/campaigns/${slug}?tab=${key}`, { scroll: false });
  const running = c.status === "Active";
  return (
    <div className={cd.page}>
      <Link href="/campaigns" className={cd.back}>
        <ArrowLeft size={15} aria-hidden="true" /> Campaigns
      </Link>

      <header className={cd.head}>
        <div className="min-w-0">
          <p className={cd.eyebrow}>{c.type} · {c.channels.join(" & ")}</p>
          <h1 className={cd.title}>
            <span>{c.name}</span>
            <span className={cd.state} data-running={running || undefined}><i aria-hidden="true" />{running ? "Running" : c.status}</span>
          </h1>
          <p className={cd.lead}>{c.description}</p>
        </div>
        <div className={cd.headActions}>
          <button type="button" className={cd.ghost} onClick={() => goTab("leads")}>
            View contacts <ArrowUpRight size={14} aria-hidden="true" />
          </button>
          {nurture && role === "admin" && (
            <button type="button" className={cd.primary} onClick={() => setAddOpen(true)}>
              <Plus size={15} aria-hidden="true" /> Add leads
            </button>
          )}
        </div>
      </header>

      <section className={cd.strip} aria-label="Campaign numbers">
        {stripCells.map((cell) => (
          <div key={cell.label} className={cd.cell}>
            <span className={cd.kicker}>{cell.label}</span>
            <b className={`${cd.big} ${cell.tone === "ok" ? cd.ok : ""}`}>{typeof cell.value === "number" ? cell.value.toLocaleString("en-US") : cell.value}</b>
            <span className={cd.sub}>{cell.sub}</span>
          </div>
        ))}
        <div className={cd.cell}>
          <span className={cd.kicker}>Messages sent</span>
          <b className={cd.big}>{c.messagesSent.toLocaleString("en-US")}</b>
          <span className={cd.sub}>{sms} texts · {email} emails{failed ? <> · <span className={cd.bad}>{failed} failed</span></> : null}</span>
          <span className={cd.meter} role="img" aria-label={`${Math.round(deliveredShare)}% delivered`}><i style={{ width: `${deliveredShare}%` }} /></span>
        </div>
      </section>

      <nav className={cd.tabs} aria-label="Campaign sections">
        {([["overview", "Overview", null], ["leads", "Leads", data.leads.length], ["conversations", "Conversations", conversations.length]] as const).map(([key, label, count]) => (
          <button key={key} type="button" className={cd.tab} aria-pressed={tab === key} onClick={() => goTab(key)}>
            {label}{count !== null ? <small>{count}</small> : null}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <div className={cd.overview}>
          {nurture && (
            <section className={cd.journey} aria-labelledby="journey-title">
              <div className={cd.journeyHead}>
                <h2 id="journey-title">Where everyone is</h2>
                <span>Each lead moves left to right. A reply or a booking stops the messages.</span>
              </div>
              <ol className={cd.rail}>
                {JOURNEY_STEPS.map((stepName) => {
                  const countAt = stepName === "Completed"
                    ? enrollments.filter((item) => item.status === "Completed").length
                    : enrollments.filter((item) => item.status === "Active" && item.currentStep === stepName).length;
                  const isEnd = stepName === "Completed";
                  return (
                    <li key={stepName} className={cd.stop} data-has={countAt > 0 || undefined} data-end={isEnd || undefined}>
                      <span className={cd.node} aria-hidden="true">
                        {isEnd ? <Check size={17} /> : stepName.includes("SMS") ? <MessageSquare size={16} /> : <Mail size={16} />}
                      </span>
                      <b>{countAt}</b>
                      <small>{isEnd ? "Finished" : stepName.replace("SMS", "text").replace("Email", "email")}</small>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          {!nurture && <SpeedJourney leads={data.leads.filter((item): item is SpeedLead => !("airtableRecordId" in item))} booked={Number(c.metrics.bookedLeads ?? 0) || 0} />}

          <section aria-labelledby="people-title">
            <div className={cd.sectionHead}>
              <h2 id="people-title">People in this campaign</h2>
              {data.leads.length > PEOPLE_PREVIEW && (
                <button type="button" className={cd.textButton} onClick={() => goTab("leads")}>
                  See all {data.leads.length} in Leads →
                </button>
              )}
            </div>
            {visible.length === 0 ? (
              <p className={cd.empty}>Nobody is in this campaign yet.</p>
            ) : !nurture ? (
              <SpeedLeadRows items={speedLeads.slice(0, PEOPLE_PREVIEW)} />
            ) : (
              <div className={cd.people}>
                <div className={cd.peopleHead} aria-hidden="true">
                  <span /><span>Lead</span><span>{nurture ? "Progress" : "Messages"}</span><span>{nurture ? "What’s next" : "Status"}</span><span>Last activity</span><span />
                </div>
                {visible.slice(0, PEOPLE_PREVIEW).map((item) => <PersonRow key={"airtableRecordId" in item ? item.airtableRecordId : item.id} item={item} messages={data.messages} />)}
              </div>
            )}
          </section>
        </div>
      )}
      {tab === "leads" && (
        <CampaignLeadsPanel
          allItems={data.leads}
          visible={visible}
          messages={data.messages}
          nurture={nurture}
          query={query}
          status={status}
          step={step}
          stopping={stopping}
          removing={removing}
          canAdd={role === "admin"}
          canRemove={role === "admin"}
          canManageCleanup={role === "admin"}
          onQuery={setQuery}
          onStatus={setStatus}
          onStep={setStep}
          onAdd={() => setAddOpen(true)}
          onStop={setStopTarget}
          onRemove={setRemoveTarget}
          onOpenCleanup={(enrollmentId = null, action = "review") =>
            setCleanup({ open: true, enrollmentId, action })
          }
          onClear={() => {
            setQuery("");
            setStatus("All");
            setStep("All");
          }}
        />
      )}
      {tab === "conversations" && (
        <div className={cd.overview}>
          <section className={cd.miniStrip} aria-label="Conversation numbers">
            {([
              ["Conversations", conversations.length],
              ["Messages", data.messages.length],
              ["Texts", sms],
              ["Emails", email],
              ["Failed", failed],
              ["Most recent", shortDay(c.lastActivity)],
            ] as const).map(([label, value]) => (
              <div key={label}>
                <b>{typeof value === "number" ? value.toLocaleString("en-US") : value}</b>
                <span>{label}</span>
              </div>
            ))}
          </section>
          <CommunicationOverview messages={data.messages} barOnly />
          <CampaignConversationTable
            conversations={conversations}
            onOpen={setConversation}
          />
        </div>
      )}
      <AddLeadsToCampaignModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onComplete={() => void load(false)}
      />
      <DisconnectedEnrollmentCleanupModal
        open={cleanup.open}
        enrollments={disconnectedEnrollments}
        messages={data.messages}
        canManage={role === "admin"}
        initialEnrollmentId={cleanup.enrollmentId}
        initialAction={cleanup.action}
        onClose={() =>
          setCleanup({ open: false, enrollmentId: null, action: "review" })
        }
        onChanged={async (message) => {
          setCleanup((current) => ({
            ...current,
            enrollmentId: null,
            action: "review",
          }));
          const refreshed = await load(false);
          if (!refreshed) {
            throw new Error(
              "The enrollment was updated, but Campaign Leads could not be refreshed. Refresh this page before continuing.",
            );
          }
          setCleanupToast(message);
        }}
      />
      <DestructiveConfirmDialog
        open={Boolean(stopTarget)}
        title={`Stop nurture for ${stopTarget?.lead?.name ?? "this Lead"}?`}
        description="Future nurture messages will stop. The enrollment and communication history will remain available for reporting."
        confirmLabel="Stop nurture"
        loading={stopping}
        onCancel={() => setStopTarget(null)}
        onConfirm={() => void stopNurture()}
      >
        <p>
          Current step: <b>{stopTarget?.currentStep || "Not available"}</b>
        </p>
      </DestructiveConfirmDialog>
      <DestructiveConfirmDialog
        open={Boolean(removeTarget)}
        title={`Remove ${removeTarget?.lead?.name ?? "this Lead"} from 14-Day Nurture?`}
        description="This deletes the campaign enrollment, so no future nurture messages will be scheduled. The Lead and all existing communication history will remain available."
        confirmLabel="Remove from campaign"
        loading={removing}
        loadingLabel="Removing…"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void removeEnrollment()}
      >
        <p>
          Current step: <b>{removeTarget?.currentStep || "Not available"}</b>
        </p>
        <p className="mt-2">The Lead can be enrolled again later.</p>
      </DestructiveConfirmDialog>
      {conversation && (
        <ConversationDrawer
          conversation={conversation}
          onClose={() => setConversation(null)}
        />
      )}
      {cleanupToast && (
        <Toast
          variant="success"
          message={cleanupToast}
          onClose={() => setCleanupToast("")}
        />
      )}
    </div>
  );
}


const JOURNEY_STEPS = ["Day 1 SMS", "Day 3 Email", "Day 5 SMS", "Day 8 Email", "Day 12 SMS", "Completed"] as const;
const MESSAGE_STEPS = JOURNEY_STEPS.slice(0, 5);
const PEOPLE_PREVIEW = 8;

function personInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "L";
}
const shortDay = (value: string | null | undefined) => {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }).format(time) : "—";
};
const stepWords = (value: string | null | undefined) => (value || "").replace("SMS", "text").replace("Email", "email");

/** One calm row on the Overview: who, how far along, what happens next, last activity. */
function PersonRow({ item, messages }: { item: NurtureEnrollment | SpeedLead; messages: MessageLog[] }) {
  const nurtureItem = "airtableRecordId" in item ? item : null;
  const lead = nurtureItem ? nurtureItem.lead : (item as SpeedLead);
  const name = lead?.name || "Lead no longer in Leads";
  const contact = lead?.email || lead?.phone || "";
  const leadId = nurtureItem ? nurtureItem.lead?.id ?? null : (item as SpeedLead).id;

  let next: { text: string; tone: "active" | "done" | "stopped" | "neutral" };
  let last = "";
  let progress: React.ReactNode;
  if (nurtureItem) {
    const sent = new Set(nurtureItem.lead ? sentStepsForLead(messages, nurtureItem.lead.id) : []);
    const current = MESSAGE_STEPS.indexOf(nurtureItem.currentStep as (typeof MESSAGE_STEPS)[number]);
    progress = (
      <span className={cd.dots} aria-label={`${nurtureItem.status}: ${nurtureItem.currentStep || "no step"}`}>
        {MESSAGE_STEPS.map((stepName, index) => {
          const state = nurtureItem.status === "Completed" || sent.has(stepName)
            ? "sent"
            : index === current && nurtureItem.status === "Active"
              ? "now"
              : index === current && nurtureItem.status === "Stopped"
                ? "stopped"
                : "";
          return <i key={stepName} data-state={state || undefined} />;
        })}
      </span>
    );
    if (nurtureItem.status === "Completed") next = { text: "Finished every message", tone: "done" };
    else if (nurtureItem.status === "Stopped") next = { text: `Stopped at ${stepWords(nurtureItem.stoppedAtStep || nurtureItem.currentStep) || "an unknown step"}${nurtureItem.stopReason ? " · " + nurtureItem.stopReason : ""}`, tone: "stopped" };
    else next = { text: `Next: ${stepWords(displayedNextTouch(nurtureItem.currentStep))}${nurtureItem.nextSendAt ? " · " + formatCampaignDate(nurtureItem.nextSendAt) : ""}`, tone: "active" };
    last = shortDay(nurtureItem.lastSentAt || nurtureItem.createdAt);
  } else {
    const speed = item as SpeedLead;
    progress = <span className={cd.channels}>Email {speed.emailSentStatus || "—"} · Text {speed.smsSentStatus || "—"}</span>;
    next = speed.replied ? { text: "Replied", tone: "done" } : { text: speed.status || "No status", tone: "neutral" };
    last = shortDay(speed.lastContactedAt || speed.createdAt);
  }

  return (
    <div className={cd.person}>
      <span className={cd.avatar} aria-hidden="true">{personInitials(name)}</span>
      <span className={cd.who}>
        <b>{name}</b>
        {contact && <small>{contact}</small>}
      </span>
      {progress}
      <span className={cd.next} data-tone={next.tone}><i aria-hidden="true" />{next.text}</span>
      <span className={cd.last}>{last}</span>
      <span className={cd.rowAction}>
        {leadId ? <Link href={`/leads?lead=${encodeURIComponent(leadId)}`} aria-label={`Open ${name} in Leads`}>Open →</Link> : null}
      </span>
    </div>
  );
}

const sentOk = (value: string) => /(sent|deliver)/i.test(value) && !/(reject|fail|bounce|invalid)/i.test(value);

/** Speed-to-Lead: what happens to each new lead, and where leads come from. */
function SpeedJourney({ leads, booked }: { leads: SpeedLead[]; booked: number }) {
  const total = leads.length;
  const stops = [
    { key: "in", label: "Came in", count: total, icon: <Plus size={16} /> },
    { key: "email", label: "Instant email", count: leads.filter((l) => sentOk(l.emailSentStatus)).length, icon: <Mail size={16} /> },
    { key: "text", label: "Instant text", count: leads.filter((l) => sentOk(l.smsSentStatus)).length, icon: <MessageSquare size={16} /> },
    { key: "replied", label: "Replied", count: leads.filter((l) => l.replied).length, icon: <ArrowUpRight size={16} /> },
    { key: "booked", label: "Booked", count: booked, icon: <Check size={17} />, end: true },
  ];
  const sources = Object.entries(leads.reduce<Record<string, number>>((acc, l) => {
    const key = l.source || "Unknown source"; acc[key] = (acc[key] ?? 0) + 1; return acc;
  }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const top = Math.max(1, ...sources.map(([, n]) => n));
  return (
    <div className={cd.speedGrid}>
      <section className={cd.journey} aria-labelledby="speed-journey-title">
        <div className={cd.journeyHead}>
          <h2 id="speed-journey-title">What happens to each new lead</h2>
          <span>An email and a text go out the moment a website form comes in.</span>
        </div>
        <ol className={cd.rail} data-stops="5">
          {stops.map((stop) => (
            <li key={stop.key} className={cd.stop} data-has={stop.count > 0 || undefined} data-end={stop.end || undefined}>
              <span className={cd.node} aria-hidden="true">{stop.icon}</span>
              <b>{stop.count}</b>
              <small>{stop.label}</small>
              {stop.key !== "in" && total ? <em className={cd.stopPct}>{Math.round((stop.count / total) * 100)}%</em> : null}
            </li>
          ))}
        </ol>
      </section>
      <section className={cd.journey} aria-labelledby="speed-sources-title">
        <div className={cd.journeyHead}>
          <h2 id="speed-sources-title">Where leads came from</h2>
        </div>
        {sources.length ? (
          <ul className={cd.sources}>
            {sources.map(([source, n]) => (
              <li key={source}>
                <span>{source}</span><b>{n}</b>
                <i aria-hidden="true"><em style={{ width: `${(n / top) * 100}%` }} /></i>
              </li>
            ))}
          </ul>
        ) : <p className={cd.empty}>No leads yet.</p>}
      </section>
    </div>
  );
}

function CampaignLeadsPanel(props: {
  allItems: Array<NurtureEnrollment | SpeedLead>;
  visible: Array<NurtureEnrollment | SpeedLead>;
  messages: MessageLog[];
  nurture: boolean;
  query: string;
  status: string;
  step: string;
  stopping: boolean;
  removing: boolean;
  canAdd: boolean;
  canRemove: boolean;
  canManageCleanup: boolean;
  onQuery: (v: string) => void;
  onStatus: (v: string) => void;
  onStep: (v: string) => void;
  onAdd: () => void;
  onStop: (item: NurtureEnrollment) => void;
  onRemove: (item: NurtureEnrollment) => void;
  onOpenCleanup: (
    enrollmentId?: string | null,
    action?: CleanupAction,
  ) => void;
  onClear: () => void;
}) {
  const enrollments = props.allItems.filter(
      (item): item is NurtureEnrollment => "airtableRecordId" in item,
    ),
    disconnected = enrollments.filter((item) => !item.lead),
    valid = enrollments.filter((item) => item.lead),
    due = valid.filter(
      (item) =>
        item.status === "Active" &&
        item.nextSendAt &&
        isCampaignDateToday(item.nextSendAt, REFERENCE_NOW),
    ).length,
    needsAttention = valid.filter(
      (item) => campaignDeliveryFor(props.messages, item.linkedLeadId).failed > 0,
    ).length;
  if (!props.nurture) {
    const speed = props.visible.filter((item): item is SpeedLead => !("airtableRecordId" in item));
    return (
      <div className="space-y-4">
        <LeadsToolbar nurture={false} query={props.query} onQuery={props.onQuery} />
        {speed.length ? <SpeedLeadRows items={speed} /> : <p className={cd.empty}>{props.query ? "No leads match this search." : "No leads have come through yet."}</p>}
      </div>
    );
  }
  const visibleValid = props.visible.filter(
    (item): item is NurtureEnrollment =>
      "airtableRecordId" in item && Boolean(item.lead),
  );
  return (
    <div className="space-y-4">
      <div className={cd.miniStrip} data-cells="5">
        {[
          ["Active", valid.filter((item) => item.status === "Active").length],
          ["Due Today", due],
          [
            "Completed",
            valid.filter((item) => item.status === "Completed").length,
          ],
          ["Stopped", valid.filter((item) => item.status === "Stopped").length],
          ["Needs Attention", needsAttention],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
      {disconnected.length > 0 && (
        <Alert
          variant="warning"
          title={
            disconnected.length === 1
              ? "1 enrollment is no longer connected to a Lead."
              : `${disconnected.length} enrollments are no longer connected to Leads.`
          }
          action={
            <button
              onClick={() => props.onOpenCleanup()}
              className="min-h-10 rounded-xl border px-3 text-xs font-bold"
              style={{
                color: "var(--warning-text)",
                borderColor: "var(--warning-border)",
                backgroundColor: "var(--surface-1)",
              }}
            >
              Review cleanup
            </button>
          }
        >
          The enrollment cannot continue because its linked Lead record is
          unavailable.
        </Alert>
      )}
      {disconnected.length > 0 && (
        <DisconnectedEnrollmentRows
          items={disconnected}
          canManage={props.canManageCleanup}
          onOpen={props.onOpenCleanup}
        />
      )}
      <LeadsToolbar nurture query={props.query} onQuery={props.onQuery} status={props.status} onStatus={props.onStatus} step={props.step} onStep={props.onStep} canAdd={props.canAdd} onAdd={props.onAdd} />
      {valid.length === 0 && disconnected.length === 0 ? (
        <EmptyLeads onAdd={props.canAdd ? props.onAdd : undefined} />
      ) : visibleValid.length === 0 ? (
        <div className={cd.emptyBlock}>
          <h3>{disconnected.length && valid.length === 0 ? "Enrollment records need attention" : "No leads match these filters"}</h3>
          <p>{disconnected.length && valid.length === 0 ? "Enrollment records exist, but they are not linked to available Leads." : "Clear the filters to see everyone in this campaign."}</p>
          {valid.length > 0 && <button type="button" className={cd.textButton} onClick={props.onClear}>Clear filters</button>}
        </div>
      ) : (
        <NurtureLeadRows
          items={visibleValid}
          messages={props.messages}
          stopping={props.stopping}
          removing={props.removing}
          canRemove={props.canRemove}
          onStop={props.onStop}
          onRemove={props.onRemove}
        />
      )}
    </div>
  );
}

function DisconnectedEnrollmentRows({
  items,
  canManage,
  onOpen,
}: {
  items: NurtureEnrollment[];
  canManage: boolean;
  onOpen: (enrollmentId?: string | null, action?: CleanupAction) => void;
}) {
  const [menu, setMenu] = useState<string | null>(null);
  return (
    <section
      aria-label="Disconnected Enrollments"
      className="rounded-2xl border"
      style={{
        borderColor: "var(--warning-border)",
        backgroundColor: "var(--surface-1)",
      }}
    >
      <div
        className="border-b px-4 py-3"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <h3 className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
          Disconnected Enrollments
        </h3>
        <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
          Lead-dependent actions are unavailable until a Lead is reconnected.
        </p>
      </div>
      <div className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
        {items.map((item) => (
          <div
            key={item.airtableRecordId}
            className="relative flex items-center gap-3 px-4 py-3"
          >
            <button
              type="button"
              onClick={() => onOpen(item.airtableRecordId, "review")}
              className="min-w-0 flex-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{ outlineColor: "var(--focus)" }}
            >
              <span className="block text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                Lead unavailable
              </span>
              <span className="mt-1 block truncate text-xs" style={{ color: "var(--text-muted)" }}>
                {item.airtableRecordId} · {item.currentStep || "Step unavailable"} · {item.status}
              </span>
            </button>
            <button
              type="button"
              aria-label={`Actions for enrollment ${item.airtableRecordId}`}
              aria-expanded={menu === item.airtableRecordId}
              onClick={() =>
                setMenu(menu === item.airtableRecordId ? null : item.airtableRecordId)
              }
              className="grid size-10 shrink-0 place-items-center rounded-xl border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{
                color: "var(--text-secondary)",
                borderColor: "var(--border-subtle)",
                outlineColor: "var(--focus)",
              }}
            >
              <MoreHorizontal size={18} />
            </button>
            {menu === item.airtableRecordId && (
              <div
                className="absolute right-4 top-12 z-30 w-56 rounded-xl border p-1"
                style={{
                  color: "var(--text-primary)",
                  backgroundColor: "var(--surface-raised)",
                  borderColor: "var(--border-subtle)",
                  boxShadow: "var(--shadow-modal)",
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenu(null);
                    onOpen(item.airtableRecordId, "review");
                  }}
                  className="min-h-11 w-full rounded-lg px-3 text-left text-xs font-bold hover:bg-[var(--surface-hover)]"
                >
                  Review enrollment
                </button>
                {canManage && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        onOpen(item.airtableRecordId, "reconnect");
                      }}
                      className="min-h-11 w-full rounded-lg px-3 text-left text-xs font-bold hover:bg-[var(--surface-hover)]"
                      style={{ color: "var(--brand-primary)" }}
                    >
                      Reconnect Lead
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        onOpen(item.airtableRecordId, "remove");
                      }}
                      className="min-h-11 w-full rounded-lg px-3 text-left text-xs font-bold hover:bg-[var(--danger-bg)]"
                      style={{ color: "var(--danger-text)" }}
                    >
                      Remove Enrollment
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function EmptyLeads({ onAdd }: { onAdd?: () => void }) {
  return (
    <div className={cd.emptyBlock}>
      <h3>No leads in this campaign yet</h3>
      <p>Add eligible leads to start the 14-Day Nurture messages.</p>
      {onAdd && <button type="button" className={cd.primary} onClick={onAdd}><Plus size={15} aria-hidden="true" /> Add leads</button>}
    </div>
  );
}
