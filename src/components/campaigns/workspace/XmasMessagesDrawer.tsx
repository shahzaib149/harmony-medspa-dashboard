"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowUpRight, Clock3, Mail, MessageSquare, Sparkles, UserPlus, X } from "lucide-react";
import { canEmail, canText, memberTimeline, messagesReceived, sourceLabel, type ListMember, type TimelineEntry, type XmasDayCopy } from "@/lib/xmas/campaign";
import { formatCampaignDate } from "@/lib/campaigns/campaign-date";
import d from "./drawer.module.css";
import t from "./xmas-timeline.module.css";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "C";
}
const dayLabel = (ymd: string) => new Date(`${ymd}T12:00:00-05:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" });

function Entry({ entry }: { entry: TimelineEntry }) {
  const upcoming = entry.kind === "upcoming";
  const icon = entry.kind === "joined" ? <UserPlus size={14} /> : upcoming ? <Clock3 size={14} /> : <Sparkles size={14} />;
  const when = entry.kind === "joined" ? formatCampaignDate(entry.date)
    : entry.kind === "teaser" ? "Before Dec 14"
      : `${dayLabel(entry.date)}, 9 AM ET`;
  const channels = [entry.email ? "Email" : "", entry.text ? "Text" : ""].filter(Boolean);
  return (
    <li className={t.entry} data-kind={entry.kind}>
      <span className={t.dot} aria-hidden="true">{icon}</span>
      <div className={t.content}>
        <p className={t.when}>{upcoming ? `Scheduled · ${when}` : when}</p>
        <p className={t.title}>{entry.title}</p>
        {entry.kind !== "joined" ? (
          <p className={t.channels}>{channels.length ? `${upcoming ? "Will go by" : "Sent by"} ${channels.join(" and ").toLowerCase()}` : "No channel (opted out)"}</p>
        ) : null}
        {entry.kind === "sent" || entry.kind === "upcoming" ? (
          <div className={t.messages}>
            {entry.email && entry.emailSubject ? (
              <div className={t.email}>
                <p className={t.label}><Mail size={12} aria-hidden="true" /> Email</p>
                <p className={t.subject}>{entry.emailSubject}</p>
                {entry.emailPreheader ? <p className={t.preheader}>{entry.emailPreheader}</p> : null}
              </div>
            ) : null}
            {entry.text && entry.smsText ? (
              <div className={t.sms}>
                <p className={t.label}><MessageSquare size={12} aria-hidden="true" /> Text</p>
                <p className={t.bubble}>{entry.smsText}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** Right-hand drawer: every 12 Days message one person got, and what is still to come. */
export default function XmasMessagesDrawer({ member, copy, nowMs, onClose }: { member: ListMember; copy: XmasDayCopy[]; nowMs: number; onClose: () => void }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [onClose]);

  const entries = memberTimeline(member, copy, new Date(nowMs));
  const gets = [canEmail(member) ? "Email" : "", canText(member) ? "Text" : ""].filter(Boolean).join(" + ") || "Nothing";
  const unsub = [member.unsubscribedEmail ? "email" : "", member.unsubscribedSms ? "text" : ""].filter(Boolean).join(" and ");
  const leadId = member.linkedLeads[0];

  // Portal to <body> so a transformed page ancestor can't clip the fixed drawer.
  return createPortal(
    <div className={d.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-labelledby="xmas-messages-title" className={d.drawer}>
        <header className={d.head}>
          <span className={d.avatar} aria-hidden="true">{initials(member.name)}</span>
          <div className={d.who}>
            <p className={d.eyebrow}>12 Days messages</p>
            <h2 id="xmas-messages-title" className={d.name}>{member.name}</h2>
            <p className={d.contact}>{[member.email, member.phone].filter(Boolean).join(" · ") || "No contact details"}</p>
          </div>
          <button ref={closeButton} type="button" className={d.close} aria-label="Close messages" onClick={onClose}><X size={17} /></button>
        </header>

        <dl className={d.facts}>
          <div><dt>Joined from</dt><dd>{sourceLabel(member.source)}<small>{formatCampaignDate(member.joinedAt)}</small></dd></div>
          <div><dt>Gets</dt><dd data-tone={unsub ? "warn" : gets === "Nothing" ? "bad" : "ok"}>{gets}<small>{unsub ? `Unsubscribed from ${unsub}` : "Reply STOP or unsubscribe anytime"}</small></dd></div>
          <div><dt>Received</dt><dd>{messagesReceived(member)}<small>daily messages so far</small></dd></div>
        </dl>

        <div className={d.body}>
          <ol className={t.timeline}>
            {entries.map((entry) => <Entry key={entry.key} entry={entry} />)}
          </ol>
          <p className={t.note}>Each day goes out at 9 AM ET to the channels this person agreed to. Wording comes from the approved 12 Days Offers table.</p>
        </div>

        {leadId ? (
          <footer className={d.foot}>
            <Link href={`/leads?lead=${encodeURIComponent(leadId)}`} className={d.footLink}>Open their gift request in Leads <ArrowUpRight size={14} aria-hidden="true" /></Link>
          </footer>
        ) : null}
      </aside>
    </div>,
    document.body,
  );
}
