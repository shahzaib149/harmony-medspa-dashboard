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
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { CampaignStatusBadge } from "@/components/campaigns/CampaignBadges";
import CampaignConversationTable, {
  groupConversations,
  type Conversation,
} from "@/components/campaigns/CampaignConversationTable";
import { DestructiveConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Alert } from "@/components/ui/Alert";
import { Toast } from "@/components/ui/Toast";
import CompactJourneyProgress from "@/components/campaigns/CompactJourneyProgress";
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
import StackedTable from "@/components/ui/StackedTable";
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
const MUTED = "var(--text-muted)";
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
  if (!props.nurture) return <LeadTable items={props.visible} />;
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
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-3" size={15} color={MUTED} />
          <input
            value={props.query}
            onChange={(event) => props.onQuery(event.target.value)}
            placeholder="Search name, email, or phone"
            className="h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-transparent pl-9 pr-3 text-[var(--text-primary)]"
          />
        </label>
        <select
          aria-label="Enrollment status"
          value={props.status}
          onChange={(event) => props.onStatus(event.target.value)}
          className="h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--input-bg)] px-3 text-[var(--text-primary)] sm:w-auto"
        >
          <option value="All">All Statuses</option>
          {["Active", "Stopped", "Completed"].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <select
          aria-label="Current step"
          value={props.step}
          onChange={(event) => props.onStep(event.target.value)}
          className="h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--input-bg)] px-3 text-[var(--text-primary)] sm:w-auto"
        >
          <option value="All">All Steps</option>
          {[
            "Day 1 SMS",
            "Day 3 Email",
            "Day 5 SMS",
            "Day 8 Email",
            "Day 12 SMS",
          ].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        {props.canAdd && <button onClick={props.onAdd} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-sm font-bold text-[var(--primary-foreground)]"><Plus size={16} />Add Leads</button>}
      </div>
      {valid.length === 0 && disconnected.length === 0 ? (
        <EmptyLeads onAdd={props.canAdd ? props.onAdd : undefined} />
      ) : visibleValid.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-subtle)] p-10 text-center">
          <h3 className="font-serif text-xl text-[var(--text-primary)]">
            {disconnected.length && valid.length === 0
              ? "Enrollment records need attention"
              : "No Leads match these filters"}
          </h3>
          <p className="mt-2 text-sm text-[var(--text-muted)]">
            {disconnected.length && valid.length === 0
              ? "Enrollment records exist, but they are not linked to available Leads."
              : "Clear filters to return to the full campaign list."}
          </p>
          {valid.length > 0 && (
            <button
              onClick={props.onClear}
              className="mt-4 text-sm font-bold text-[var(--brand-primary)]"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <NurtureOperationalTable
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

function NurtureOperationalTable({
  items,
  messages,
  stopping,
  removing,
  canRemove,
  onStop,
  onRemove,
}: {
  items: NurtureEnrollment[];
  messages: MessageLog[];
  stopping: boolean;
  removing: boolean;
  canRemove: boolean;
  onStop: (item: NurtureEnrollment) => void;
  onRemove: (item: NurtureEnrollment) => void;
}) {
  const router = useRouter(),
    [menu, setMenu] = useState<string | null>(null);
  function open(item: NurtureEnrollment) {
    if (item.lead) router.push(`/leads?lead=${item.lead.id}`);
  }
  function requestStop(item: NurtureEnrollment) {
    setMenu(null);
    onStop(item);
  }
  function requestRemove(item: NurtureEnrollment) {
    setMenu(null);
    onRemove(item);
  }
  return (
    <>
      <div className="grid gap-3 md:hidden">
        {items.map((item) => {
          const health = campaignDeliveryFor(messages, item.linkedLeadId);
          const last = health.lastActivity || item.lastSentAt || item.createdAt;
          return (
            <article
              key={item.airtableRecordId}
              onClick={() => open(item)}
              className="relative rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[var(--text-primary)]">
                    {item.lead!.name}
                  </p>
                  <p className="mt-1 break-anywhere text-xs text-[var(--text-muted)]">
                    {item.lead!.email || item.lead!.phone}
                  </p>
                </div>
                <div onClick={(event) => event.stopPropagation()}>
                  <button
                    type="button"
                    aria-label={`Actions for ${item.lead!.name}`}
                    onClick={() =>
                      setMenu(
                        menu === item.airtableRecordId
                          ? null
                          : item.airtableRecordId,
                      )
                    }
                    className="grid size-10 place-items-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-muted)]"
                  >
                    <MoreHorizontal size={18} />
                  </button>
                  {menu === item.airtableRecordId && (
                    <div className="absolute right-4 top-14 z-20 w-48 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-1)] p-1 shadow-xl">
                      <button
                        onClick={() => open(item)}
                        className="min-h-11 w-full rounded-lg px-3 text-left text-xs text-[var(--text-primary)]"
                      >
                        View Lead
                      </button>
                      <button
                        onClick={() =>
                          router.push(
                            `/campaigns/14-day-nurture?tab=conversations&lead=${item.lead!.id}`,
                          )
                        }
                        className="min-h-11 w-full rounded-lg px-3 text-left text-xs text-[var(--text-primary)]"
                      >
                        Open Conversation
                      </button>
                      {item.status === "Active" && (
                        <button
                          disabled={stopping}
                          onClick={() => requestStop(item)}
                          className="min-h-11 w-full rounded-lg px-3 text-left text-xs text-[var(--danger-text)]"
                        >
                          Stop Nurture
                        </button>
                      )}
                      {canRemove && (
                        <button
                          disabled={removing}
                          onClick={() => requestRemove(item)}
                          className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-xs text-[var(--danger-text)]"
                        >
                          <Trash2 size={14} /> Remove from Campaign
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <CampaignStatusBadge status={item.status} />
                {item.lead!.replied && (
                  <span className="rounded-full bg-[var(--success-bg)] px-2 py-1 text-[10px] text-[var(--success-text)]">
                    Replied
                  </span>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-[var(--surface-2)] p-3">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Journey progress
                  </p>
                  <div className="mt-2">
                    <CompactJourneyProgress
                      currentStep={item.currentStep}
                      status={item.status}
                      sentSteps={sentStepsForLead(messages, item.linkedLeadId)}
                    />
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)] p-3">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Next touch
                  </p>
                  <div className="mt-2 text-xs">
                    <NextTouch item={item} />
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)] p-3">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Delivery health
                  </p>
                  <p
                    className="mt-2 text-xs font-bold"
                    style={{ color: health.color }}
                  >
                    {health.label}
                  </p>
                  <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                    {health.sent} sent
                    {health.failed ? ` · ${health.failed} failed` : ""}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)] p-3">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Last activity
                  </p>
                  <p className="mt-2 text-xs text-[var(--text-secondary)]">
                    {relative(last)}
                  </p>
                  <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                    {formatCampaignDate(last)}
                  </p>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <StackedTable stackBelow={900} className="hidden md:block">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
            <tr>
              {[
                "Lead",
                "Journey Progress",
                "Next Touch",
                "Delivery Health",
                "Campaign Status",
                "Last Activity",
                "Actions",
              ].map((label) => (
                <th key={label} className="p-3 uppercase tracking-wider">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const health = campaignDeliveryFor(messages, item.linkedLeadId),
                last = health.lastActivity || item.lastSentAt || item.createdAt;
              return (
                <tr
                  key={item.airtableRecordId}
                  tabIndex={0}
                  onClick={() => open(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") open(item);
                  }}
                  className="cursor-pointer border-t border-[var(--border-subtle)] transition-colors hover:bg-[color-mix(in_srgb,var(--brand-primary-soft)_35%,transparent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
                >
                  <td className="p-3">
                    <p className="font-bold text-[var(--text-primary)]">{item.lead!.name}</p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      {item.lead!.email || item.lead!.phone}
                    </p>
                    <div className="mt-2 flex gap-1">
                      <CampaignStatusBadge status={item.lead!.status} />
                      {item.lead!.replied && (
                        <span className="rounded-full bg-[var(--success-bg)] px-2 py-1 text-[10px] text-[var(--success-text)]">
                          Replied
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3">
                    <CompactJourneyProgress
                      currentStep={item.currentStep}
                      status={item.status}
                      sentSteps={sentStepsForLead(messages, item.linkedLeadId)}
                    />
                  </td>
                  <td className="p-3">
                    <NextTouch item={item} />
                  </td>
                  <td className="p-3">
                    <p className="font-bold" style={{ color: health.color }}>
                      {health.label}
                    </p>
                    <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                      {health.sent} sent
                      {health.failed ? ` · ${health.failed} failed` : ""}
                      {health.lastChannel ? ` · ${health.lastChannel}` : ""}
                    </p>
                  </td>
                  <td className="p-3">
                    <CampaignStatusBadge status={item.status} />
                    {item.status === "Stopped" && (
                      <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                        {item.stopReason || "Reason unavailable"}
                      </p>
                    )}
                  </td>
                  <td className="p-3 text-[var(--text-secondary)]">
                    <span title={formatCampaignDate(last)}>
                      {relative(last)}
                    </span>
                    <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                      {formatCampaignDate(last)}
                    </p>
                  </td>
                  <td
                    className="relative p-3"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <button
                      aria-label={`Actions for ${item.lead!.name}`}
                      onClick={() =>
                        setMenu(
                          menu === item.airtableRecordId
                            ? null
                            : item.airtableRecordId,
                        )
                      }
                      className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
                    >
                      <MoreHorizontal size={17} />
                    </button>
                    {menu === item.airtableRecordId && (
                      <div className="absolute right-3 top-11 z-20 w-44 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-1)] p-1 shadow-xl">
                        <button
                          onClick={() => open(item)}
                          className="block w-full rounded-lg px-3 py-2 text-left text-xs text-[var(--text-primary)]"
                        >
                          View Lead
                        </button>
                        <button
                          onClick={() =>
                            router.push(
                              `/campaigns/14-day-nurture?tab=conversations&lead=${item.lead!.id}`,
                            )
                          }
                          className="block w-full rounded-lg px-3 py-2 text-left text-xs text-[var(--text-primary)]"
                        >
                          Open Conversation
                        </button>
                        {item.status === "Active" && (
                          <button
                            disabled={stopping}
                            onClick={() => requestStop(item)}
                            className="block w-full rounded-lg px-3 py-2 text-left text-xs text-[var(--danger-text)]"
                          >
                            Stop Nurture
                          </button>
                        )}
                        {canRemove && (
                          <button
                            disabled={removing}
                            onClick={() => requestRemove(item)}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-[var(--danger-text)]"
                          >
                            <Trash2 size={14} /> Remove from Campaign
                          </button>
                        )}
                      </div>
                    )}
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
function NextTouch({ item }: { item: NurtureEnrollment }) {
  if (item.status === "Completed")
    return <p className="font-bold text-[var(--success-text)]">Completed</p>;
  if (item.status === "Stopped")
    return <p className="text-[var(--text-muted)]">No future messages</p>;
  return (
    <div>
      <p className="font-bold text-[var(--text-primary)]">{displayedNextTouch(item.currentStep)}</p>
      <p
        className={`mt-1 text-[10px] ${item.nextSendAt && Date.parse(item.nextSendAt) < REFERENCE_NOW ? "text-[var(--warning-text)]" : "text-[var(--text-muted)]"}`}
      >
        {relative(item.nextSendAt)}
      </p>
      <p className="mt-1 text-[var(--text-secondary)]">
        {formatCampaignDate(item.nextSendAt)}
      </p>
    </div>
  );
}
function relative(value: string | null | undefined) {
  if (!value) return "No activity";
  const diff = Date.parse(value) - REFERENCE_NOW,
    abs = Math.abs(diff),
    hours = Math.round(abs / 3600000),
    days = Math.round(abs / 86400000);
  if (abs < 3600000)
    return diff < 0
      ? `Overdue by ${Math.max(1, Math.round(abs / 60000))} min`
      : `In ${Math.max(1, Math.round(abs / 60000))} min`;
  const amount =
    abs >= 86400000
      ? `${Math.max(1, days)} day${days === 1 ? "" : "s"}`
      : `${Math.max(1, hours)} hour${hours === 1 ? "" : "s"}`;
  return diff < 0 ? `Overdue by ${amount}` : `In ${amount}`;
}
function EmptyLeads({ onAdd }: { onAdd?: () => void }) {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] p-12 text-center">
      <h3 className="font-serif text-xl text-[var(--text-primary)]">
        No Leads in this campaign yet
      </h3>
      <p className="mt-2 text-sm text-[var(--text-muted)]">
        Add eligible Leads to begin the 14-Day Nurture sequence.
      </p>
      {onAdd && <button
        onClick={onAdd}
        className="mt-5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-sm font-bold text-[var(--primary-foreground)]"
      >
        Add Leads
      </button>}
    </div>
  );
}
function LeadTable({ items }: { items: Array<NurtureEnrollment | SpeedLead> }) {
  const speedLeads = items.filter(
    (item): item is SpeedLead => !("airtableRecordId" in item),
  );
  return (
    <>
      <div className="grid gap-3 md:hidden">
        {speedLeads.map((item) => (
          <article
            key={item.id}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[var(--text-primary)]">
                  {item.name}
                </p>
                <p className="mt-1 break-anywhere text-xs text-[var(--text-muted)]">
                  {item.email || item.phone}
                </p>
              </div>
              <CampaignStatusBadge status={item.status} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {[
                ["Source", item.source || "—"],
                ["Email", item.emailSentStatus || "—"],
                ["SMS", item.smsSentStatus || "—"],
                ["Replied", item.replied ? "Yes" : "No"],
                ["Created", formatCampaignDate(item.createdAt)],
                ["Last contacted", formatCampaignDate(item.lastContactedAt)],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="min-w-0 rounded-xl bg-[var(--surface-2)] p-3"
                >
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {label}
                  </p>
                  <p className="mt-1 break-anywhere text-xs text-[var(--text-primary)]">
                    {value}
                  </p>
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
      <StackedTable stackBelow={900} className="hidden md:block">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
            <tr>
              {[
                "Lead",
                "Contact",
                "Lead Status",
                "Source",
                "Email Status",
                "SMS Status",
                "Replied",
                "Created",
                "Last Contacted",
              ].map((label) => (
                <th className="p-3" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) =>
              "airtableRecordId" in item ? null : (
                <tr key={item.id} className="border-t border-[var(--border-subtle)]">
                  <td className="p-3 font-bold text-[var(--text-primary)]">{item.name}</td>
                  <td className="p-3 text-[var(--text-secondary)]">
                    {item.email || item.phone}
                  </td>
                  <td className="p-3">
                    <CampaignStatusBadge status={item.status} />
                  </td>
                  <td className="p-3 text-[var(--text-secondary)]">{item.source}</td>
                  <td className="p-3 text-[var(--text-secondary)]">
                    {item.emailSentStatus || "—"}
                  </td>
                  <td className="p-3 text-[var(--text-secondary)]">
                    {item.smsSentStatus || "—"}
                  </td>
                  <td className="p-3 text-[var(--text-secondary)]">
                    {item.replied ? "Yes" : "No"}
                  </td>
                  <td className="p-3 text-[var(--text-secondary)]">
                    {formatCampaignDate(item.createdAt)}
                  </td>
                  <td className="p-3 text-[var(--text-secondary)]">
                    {formatCampaignDate(item.lastContactedAt)}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </StackedTable>
    </>
  );
}
