"use client";

import { ArrowUpRight, Mail, MessageSquare } from "lucide-react";
import { formatCampaignDate } from "@/lib/campaigns/campaign-date";
import type { MessageLog } from "@/types/message-log";
import c from "./conversation-list.module.css";

type LeadLike = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  status?: string;
  currentStep?: string;
};
export type Conversation = {
  leadId: string;
  lead: LeadLike | null;
  messages: MessageLog[];
  sms: number;
  email: number;
  failed: number;
  lastActivity: string;
  lastPreview: string;
};

export function groupConversations(
  messages: MessageLog[],
  leads: LeadLike[],
): Conversation[] {
  const map = new Map<string, Conversation>();
  const leadMap = new Map(leads.map((lead) => [lead.id, lead]));
  for (const message of messages) {
    const key = message.recipientLeadId ?? `orphan:${message.id}`;
    const current = map.get(key) ?? {
      leadId: key,
      lead: message.recipientLeadId
        ? (leadMap.get(message.recipientLeadId) ?? null)
        : null,
      messages: [],
      sms: 0,
      email: 0,
      failed: 0,
      lastActivity: message.sentAt ?? message.createdTime,
      lastPreview: "",
    };
    current.messages.push(message);
    if (message.channel === "SMS") current.sms++;
    if (message.channel === "Email") current.email++;
    if (message.deliveryStatus === "Failed") current.failed++;
    const time = message.sentAt ?? message.createdTime;
    if (Date.parse(time) > Date.parse(current.lastActivity)) {
      current.lastActivity = time;
      current.lastPreview = message.messageBody;
    }
    if (!current.lastPreview) current.lastPreview = message.messageBody;
    map.set(key, current);
  }
  return [...map.values()].sort(
    (a, b) => Date.parse(b.lastActivity) - Date.parse(a.lastActivity),
  );
}

function health(item: Conversation) {
  if (!item.messages.length) return ["No messages yet", "none"];
  if (item.failed === 0) return ["Delivered", "ok"];
  if (item.failed < item.messages.length) return ["Some failed", "warn"];
  return ["Not delivered", "bad"];
}

const shortDate = (value: string) => formatCampaignDate(value).replace(/,? \d{4},?/, "").replace(/ (AM|PM) [A-Z]{3,4}$/, " $1");
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "L";
}

/** Calm conversation list: one row per lead, opens the thread on click. Same row grammar as the campaign people list. */
export default function CampaignConversationTable({
  conversations,
  onOpen,
}: {
  conversations: Conversation[];
  onOpen: (item: Conversation) => void;
}) {
  if (!conversations.length)
    return (
      <div className={c.empty}>
        <MessageSquare size={22} aria-hidden="true" />
        <h3>No campaign conversations yet</h3>
        <p>Messages appear here after the first campaign message is sent.</p>
      </div>
    );

  return (
    <div className={c.list} aria-label="Conversations">
      <div className={c.head} aria-hidden="true">
        <span /><span>Lead</span><span>Where they are</span><span>Last message</span><span>Messages</span><span>Last activity</span>
      </div>
      {conversations.map((item) => {
        const [label, tone] = health(item);
        const name = item.lead?.name ?? "Deleted or unavailable lead";
        return (
          <button key={item.leadId} type="button" className={c.row} onClick={() => onOpen(item)} aria-label={`Open conversation with ${name}`}>
            <span className={c.avatar} aria-hidden="true">{initials(name)}</span>
            <span className={c.who}>
              <b>{name}</b>
              <small>{item.lead?.email || item.lead?.phone || "Contact unavailable"}</small>
            </span>
            <span className={c.where}>
              <b>{item.lead?.currentStep || "No step"}</b>
              <small>{item.lead?.status || "Status unavailable"}</small>
            </span>
            <span className={c.preview}>{item.lastPreview || "No message preview"}</span>
            <span className={c.counts}>
              <b>{item.messages.length}</b>
              <small><MessageSquare size={11} aria-hidden="true" /> {item.sms} · <Mail size={11} aria-hidden="true" /> {item.email}</small>
              <i data-tone={tone}>{label}</i>
            </span>
            <span className={c.when}>{shortDate(item.lastActivity)}<ArrowUpRight size={14} aria-hidden="true" /></span>
          </button>
        );
      })}
    </div>
  );
}
