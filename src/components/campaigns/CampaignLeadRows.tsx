"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Eye, Mail, MessageSquare, Plus, Search, Square, Trash2 } from "lucide-react";
import { RowMenu } from "@/components/campaigns/workspace/parts";
import { formatCampaignDate } from "@/lib/campaigns/campaign-date";
import { campaignDeliveryFor, displayedNextTouch, sentStepsForLead } from "@/lib/campaigns/campaign-display";
import type { NurtureEnrollment } from "@/lib/types/campaigns";
import type { MessageLog } from "@/types/message-log";
import r from "./lead-rows.module.css";

export type SpeedLeadRow = {
  id: string; name: string; email: string; phone: string; status: string; source: string;
  createdAt: string; lastContactedAt: string | null; emailSentStatus: string; smsSentStatus: string; replied: boolean;
};

const NOW = Date.now();
const STEPS = ["Day 1 SMS", "Day 3 Email", "Day 5 SMS", "Day 8 Email", "Day 12 SMS"] as const;
type Tone = "active" | "done" | "stopped" | "muted" | "neutral" | "warn";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "L";
const shortDate = (value: string | null | undefined) => (value ? formatCampaignDate(value).replace(/,? \d{4},?/, "").replace(/ (AM|PM) [A-Z]{3,4}$/, " $1") : "—");
const words = (value: string | null | undefined) => (value || "").replace("SMS", "text").replace("Email", "email");

function relative(value: string | null | undefined, future = false) {
  if (!value) return "No activity";
  const diff = Date.parse(value) - NOW, abs = Math.abs(diff);
  const amount = abs < 3_600_000 ? `${Math.max(1, Math.round(abs / 60_000))} min`
    : abs < 86_400_000 ? `${Math.round(abs / 3_600_000)} h`
      : `${Math.round(abs / 86_400_000)} day${Math.round(abs / 86_400_000) === 1 ? "" : "s"}`;
  if (diff >= 0) return `in ${amount}`;
  return future ? `${amount} overdue` : `${amount} ago`;
}

/** Lead status words (from Leads) as a quiet tone. */
function leadTone(status: string): Tone {
  const s = status.toLowerCase();
  if (s.includes("booked")) return "done";
  if (s.includes("not ") || s.includes("lost") || s.includes("spam")) return "muted";
  if (s.includes("contacted") || s.includes("new")) return "active";
  return "neutral";
}

function Dot({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={r.state} data-tone={tone}><i aria-hidden="true" />{children}</span>;
}

/* ---------- Toolbar ---------- */

export function LeadsToolbar({ query, onQuery, status, onStatus, step, onStep, canAdd, onAdd, nurture }: {
  query: string; onQuery: (v: string) => void;
  status?: string; onStatus?: (v: string) => void;
  step?: string; onStep?: (v: string) => void;
  canAdd?: boolean; onAdd?: () => void; nurture: boolean;
}) {
  return (
    <div className={r.toolbar}>
      <label className={r.search}>
        <Search size={15} aria-hidden="true" />
        <input value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Search name, email or phone" aria-label="Search leads" />
      </label>
      {nurture && onStatus ? (
        <select aria-label="Enrollment status" className={r.select} value={status} onChange={(e) => onStatus(e.target.value)}>
          <option value="All">Any status</option>
          {["Active", "Stopped", "Completed"].map((v) => <option key={v}>{v}</option>)}
        </select>
      ) : null}
      {nurture && onStep ? (
        <select aria-label="Current step" className={r.select} value={step} onChange={(e) => onStep(e.target.value)}>
          <option value="All">Any step</option>
          {STEPS.map((v) => <option key={v} value={v}>{words(v)}</option>)}
        </select>
      ) : null}
      {canAdd && onAdd ? <button type="button" className={r.add} onClick={onAdd}><Plus size={15} aria-hidden="true" /> Add leads</button> : null}
    </div>
  );
}

/* ---------- 14-Day Nurture ---------- */

export function NurtureLeadRows({ items, messages, stopping, removing, canRemove, onStop, onRemove }: {
  items: NurtureEnrollment[]; messages: MessageLog[]; stopping: boolean; removing: boolean; canRemove: boolean;
  onStop: (item: NurtureEnrollment) => void; onRemove: (item: NurtureEnrollment) => void;
}) {
  const router = useRouter();
  return (
    <div className={r.list} data-kind="nurture">
      <div className={r.head} aria-hidden="true">
        <span /><span>Lead</span><span>Progress</span><span>What’s next</span><span>Delivery</span><span>Last activity</span><span />
      </div>
      {items.map((item) => {
        const lead = item.lead!;
        const health = campaignDeliveryFor(messages, item.linkedLeadId);
        const last = health.lastActivity || item.lastSentAt || item.createdAt;
        const sent = new Set(sentStepsForLead(messages, item.linkedLeadId));
        const current = STEPS.indexOf(item.currentStep as (typeof STEPS)[number]);
        const overdue = item.status === "Active" && item.nextSendAt && Date.parse(item.nextSendAt) < NOW;
        const open = () => router.push(`/leads?lead=${encodeURIComponent(lead.id)}`);
        return (
          <div key={item.airtableRecordId} className={r.row} role="button" tabIndex={0} aria-label={`Open ${lead.name} in Leads`}
            onClick={open} onKeyDown={(e) => { if (e.key === "Enter") open(); }}>
            <span className={r.avatar} aria-hidden="true">{initials(lead.name)}</span>
            <span className={r.who}>
              <b>{lead.name}</b>
              <small>{lead.email || lead.phone || "No contact on file"}</small>
              <span className={r.tags}><Dot tone={leadTone(lead.status)}>{lead.status || "No status"}</Dot>{lead.replied ? <Dot tone="done">Replied</Dot> : null}</span>
            </span>
            <span className={r.progress}>
              <span className={r.dots} aria-label={`${item.status}: ${item.currentStep || "no step"}`}>
                {STEPS.map((stepName, i) => {
                  const state = item.status === "Completed" || sent.has(stepName) ? "sent"
                    : i === current && item.status === "Active" ? "now"
                      : i === current && item.status === "Stopped" ? "stopped" : undefined;
                  return <i key={stepName} data-state={state} />;
                })}
              </span>
              <small>{item.status === "Stopped" ? `Stopped at ${words(item.stoppedAtStep || item.currentStep) || "an unknown step"}` : words(item.currentStep) || "No step"}</small>
            </span>
            <span className={r.next}>
              {item.status === "Completed" ? <Dot tone="done">Finished every message</Dot>
                : item.status === "Stopped" ? <><Dot tone="stopped">No more messages</Dot><small>{item.stopReason || "Reason not recorded"}</small></>
                  : <><Dot tone={overdue ? "warn" : "active"}>{words(displayedNextTouch(item.currentStep))}</Dot><small>{relative(item.nextSendAt, true)} · {shortDate(item.nextSendAt)}</small></>}
            </span>
            <span className={r.delivery}>
              <Dot tone={health.failed ? "stopped" : health.sent ? "done" : "muted"}>{health.failed ? `${health.failed} failed` : health.sent ? "Delivered" : "Nothing sent yet"}</Dot>
              <small>{health.sent} sent{health.lastChannel ? ` · last by ${health.lastChannel === "SMS" ? "text" : "email"}` : ""}</small>
            </span>
            <span className={r.when}><b>{relative(last)}</b><small>{shortDate(last)}</small></span>
            <span className={r.menu} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
              <RowMenu label={`Actions for ${lead.name}`}>{(close) => <>
                <Link role="menuitem" href={`/leads?lead=${encodeURIComponent(lead.id)}`} onClick={close}><Eye size={15} /> View lead</Link>
                <Link role="menuitem" href={`/campaigns/14-day-nurture?tab=conversations&lead=${encodeURIComponent(lead.id)}`} onClick={close}><MessageSquare size={15} /> Open conversation</Link>
                {item.status === "Active" ? <button type="button" role="menuitem" disabled={stopping} style={{ color: "var(--danger-text)" }} onClick={() => { close(); onStop(item); }}><Square size={14} /> Stop nurture</button> : null}
                {canRemove ? <button type="button" role="menuitem" disabled={removing} style={{ color: "var(--danger-text)" }} onClick={() => { close(); onRemove(item); }}><Trash2 size={15} /> Remove from campaign</button> : null}
              </>}</RowMenu>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Speed-to-Lead ---------- */

const channelTone = (value: string): Tone => {
  const v = value.toLowerCase();
  if (!v) return "muted";
  if (/(reject|fail|bounce|invalid|spam)/.test(v)) return "stopped";
  if (/(sent|deliver)/.test(v)) return "done";
  return "neutral";
};

export function SpeedLeadRows({ items }: { items: SpeedLeadRow[] }) {
  const router = useRouter();
  return (
    <div className={r.list} data-kind="speed">
      <div className={r.head} aria-hidden="true">
        <span /><span>Lead</span><span>Came from</span><span>Instant reply</span><span>Lead status</span><span>Came in</span><span />
      </div>
      {items.map((item) => {
        const open = () => router.push(`/leads?lead=${encodeURIComponent(item.id)}`);
        return (
          <div key={item.id} className={r.row} role="button" tabIndex={0} aria-label={`Open ${item.name} in Leads`}
            onClick={open} onKeyDown={(e) => { if (e.key === "Enter") open(); }}>
            <span className={r.avatar} aria-hidden="true">{initials(item.name)}</span>
            <span className={r.who}><b>{item.name}</b><small>{item.email || item.phone || "No contact on file"}</small></span>
            <span className={r.source}>{item.source || "Unknown source"}</span>
            <span className={r.channels}>
              <Dot tone={channelTone(item.emailSentStatus)}><Mail size={12} aria-hidden="true" /> Email {item.emailSentStatus || "not sent"}</Dot>
              <Dot tone={channelTone(item.smsSentStatus)}><MessageSquare size={12} aria-hidden="true" /> Text {item.smsSentStatus || "not sent"}</Dot>
            </span>
            <span className={r.next}><Dot tone={leadTone(item.status)}>{item.status || "No status"}</Dot><small>{item.replied ? "Replied" : "No reply yet"}</small></span>
            <span className={r.when}><b>{relative(item.createdAt)}</b><small>{shortDate(item.createdAt)}</small></span>
            <span className={r.open} aria-hidden="true"><ArrowUpRight size={15} /></span>
          </div>
        );
      })}
    </div>
  );
}
