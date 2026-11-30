"use client";

import { Mail, MessageSquare } from "lucide-react";
import type { MessageLog } from "@/types/message-log";
import s from "./workspace.module.css";

/** Delivery bar plus text and email totals for a set of campaign messages. */
export function CommunicationOverview({ messages, barOnly = false }: { messages: MessageLog[]; barOnly?: boolean }) {
  const sent = messages.filter((item) => item.deliveryStatus === "Sent").length;
  const failed = messages.filter((item) => item.deliveryStatus === "Failed").length;
  const sms = messages.filter((item) => item.channel === "SMS").length;
  const email = messages.filter((item) => item.channel === "Email").length;
  const total = Math.max(messages.length, 1);
  const other = messages.length - sent - failed;
  return (
    <div className={s.delivery} data-bar-only={barOnly || undefined}>
      <div className={s.deliveryMain}>
        <span className={s.deliveryKicker}>Delivery</span>
        <div className={s.deliveryBar} role="img" aria-label={`${sent} delivered, ${failed} failed${other ? `, ${other} pending` : ""}`}>
          <span data-tone="ok" style={{ width: `${(sent / total) * 100}%` }} />
          <span data-tone="bad" style={{ width: `${(failed / total) * 100}%` }} />
        </div>
        <span className={s.deliveryLegend}>
          <span><i data-tone="ok" /> {sent.toLocaleString("en-US")} delivered</span>
          <span><i data-tone="bad" /> {failed.toLocaleString("en-US")} failed</span>
          {other > 0 ? <span><i /> {other.toLocaleString("en-US")} pending</span> : null}
        </span>
      </div>
      {barOnly ? null : <div className={s.deliveryCount}><MessageSquare size={15} aria-hidden="true" /><b>{sms.toLocaleString("en-US")}</b><span>texts</span></div>}
      {barOnly ? null : <div className={s.deliveryCount}><Mail size={15} aria-hidden="true" /><b>{email.toLocaleString("en-US")}</b><span>emails</span></div>}
    </div>
  );
}
