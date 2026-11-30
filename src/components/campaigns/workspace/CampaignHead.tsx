"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import h from "./campaign-head.module.css";

export { h as campaignHead };

export type StripCell = { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok"; meter?: number; meterLabel?: string };

/** The campaign page top: back link, eyebrow, serif title with a status label, short description, actions and a number strip. */
export function CampaignHead({ eyebrow, title, status, description, note, actions, cells }: {
  eyebrow: string; title: string; status: string; description: string; note?: ReactNode; actions?: ReactNode; cells: StripCell[];
}) {
  const running = status === "Active" || status === "Running";
  return (
    <>
      <Link href="/campaigns" className={h.back}><ArrowLeft size={15} aria-hidden="true" /> Campaigns</Link>
      <header className={h.head}>
        <div className="min-w-0">
          <p className={h.eyebrow}>{eyebrow}</p>
          <h1 className={h.title}>
            <span>{title}</span>
            <span className={h.state} data-running={running || undefined}><i aria-hidden="true" />{running ? "Running" : status}</span>
          </h1>
          <p className={h.lead}>{description}</p>
          {note ? <p className={h.note}>{note}</p> : null}
        </div>
        {actions ? <div className={h.headActions}>{actions}</div> : null}
      </header>
      <section className={h.strip} data-cells={cells.length} aria-label="Campaign numbers">
        {cells.map((cell) => (
          <div key={cell.label} className={h.cell}>
            <span className={h.kicker}>{cell.label}</span>
            <b className={`${h.big} ${cell.tone === "ok" ? h.ok : ""}`}>{typeof cell.value === "number" ? cell.value.toLocaleString("en-US") : cell.value}</b>
            {cell.sub ? <span className={h.sub}>{cell.sub}</span> : null}
            {typeof cell.meter === "number" ? (
              <span className={h.meter} role="img" aria-label={cell.meterLabel ?? `${Math.round(cell.meter)}%`}><i style={{ width: `${Math.max(0, Math.min(100, cell.meter))}%` }} /></span>
            ) : null}
          </div>
        ))}
      </section>
    </>
  );
}

/** Plain-text tabs with dividers and a gold underline. */
export function CampaignTabs<T extends string>({ tabs, active, onChange, label }: {
  tabs: { key: T; label: string; count?: number }[]; active: T; onChange: (key: T) => void; label: string;
}) {
  return (
    <nav className={h.tabs} aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab.key} type="button" className={h.tab} aria-pressed={active === tab.key} onClick={() => onChange(tab.key)}>
          {tab.label}{typeof tab.count === "number" ? <small>{tab.count.toLocaleString("en-US")}</small> : null}
        </button>
      ))}
    </nav>
  );
}
