"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowUpRight, Mail, MessageSquare, X } from "lucide-react";
import type { Conversation } from "@/components/campaigns/CampaignConversationTable";
import { MessageThread } from "./MessageThread";
import d from "./drawer.module.css";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "L";
}

/** Right-hand drawer with one lead's campaign messages, shown as the same email cards and text bubbles as the inbox. */
export default function ConversationDrawer({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [onClose]);

  const lead = conversation.lead;
  const name = lead?.name ?? "Deleted or unavailable lead";
  const leadId = lead?.id && !conversation.leadId.startsWith("orphan:") ? lead.id : null;
  const failed = conversation.failed;
  const total = conversation.messages.length;
  const delivery = !total ? "No messages yet" : failed === 0 ? "All delivered" : failed === total ? "None delivered" : `${failed} failed`;
  const sequence = conversation.messages.find((m) => m.sequence)?.sequence ?? "Harmony Med Spa";

  // Portal to <body>: a transformed or filtered ancestor (the page entry animation) would
  // otherwise become the fixed backdrop's containing block and clip the drawer to the content area.
  return createPortal(
    <div className={d.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-labelledby="conversation-title" className={d.drawer}>
        <header className={d.head}>
          <span className={d.avatar} aria-hidden="true">{initials(name)}</span>
          <div className={d.who}>
            <p className={d.eyebrow}>Conversation</p>
            <h2 id="conversation-title" className={d.name}>{name}</h2>
            <p className={d.contact}>{[lead?.email, lead?.phone].filter(Boolean).join(" · ") || "Contact unavailable"}</p>
          </div>
          <button ref={closeButton} type="button" className={d.close} aria-label="Close conversation" onClick={onClose}><X size={17} /></button>
        </header>

        <dl className={d.facts}>
          <div><dt>Where they are</dt><dd>{lead?.currentStep || "No step"}<small>{lead?.status || "Status unavailable"}</small></dd></div>
          <div><dt>Messages</dt><dd>{total}<small><MessageSquare size={11} aria-hidden="true" /> {conversation.sms} · <Mail size={11} aria-hidden="true" /> {conversation.email}</small></dd></div>
          <div><dt>Delivery</dt><dd data-tone={failed ? (failed === total ? "bad" : "warn") : total ? "ok" : undefined}>{delivery}</dd></div>
        </dl>

        <div className={d.body}>
          <MessageThread
            messages={conversation.messages}
            stepLabel={(m) => m.sequenceStep || m.sequence || "Message"}
            fromName="Harmony Med Spa"
            fromPhone="Harmony Med Spa"
            defaultSubject={sequence}
            empty={<p className={d.empty}>No messages have been sent to this lead yet.</p>}
          />
        </div>

        {leadId ? (
          <footer className={d.foot}>
            <Link href={`/leads?lead=${encodeURIComponent(leadId)}`} className={d.footLink}>Open in Leads <ArrowUpRight size={14} aria-hidden="true" /></Link>
          </footer>
        ) : null}
      </aside>
    </div>,
    document.body,
  );
}
