import type { CSSProperties } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import s from "@/components/reactivation/reactivation.module.css";
import h from "@/components/campaigns/workspace/campaign-head.module.css";

/** Same shape as the loaded page: back link, header, five-number strip, tabs, two panels. */
export default function Loading() {
  const bar = (width: number | string, height: number, extra?: CSSProperties) => <span className={s.skeleton} style={{ display: "block", width, height, ...extra }} />;
  return (
    <DashboardLayout title="Campaigns" titleInPage>
      <div className={h.page} role="status" aria-live="polite">
        <span className={s.srOnly}>Loading reactivation campaign</span>
        {bar(90, 14, { marginBottom: 16 })}
        <div className={h.head}>
          <div className="grid gap-3" style={{ flex: 1 }}>{bar(220, 10)}{bar("min(460px,80%)", 36)}{bar("min(560px,95%)", 12)}</div>
          <div className="flex gap-2">{bar(104, 40, { borderRadius: 12 })}{bar(146, 40, { borderRadius: 12 })}</div>
        </div>
        <div className={h.strip}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className={`${h.cell} grid gap-3`}>{bar(70, 9)}{bar(80, 28)}{bar(110, 10)}</div>)}</div>
        <div className={h.tabs} style={{ gap: 24, paddingBottom: 12 }}>{bar(70, 14)}{bar(100, 14)}{bar(110, 14)}</div>
        <div className={`${s.campaignGrid} ${s.campaignBody}`}>{[0, 1].map((i) => <div key={i} className={s.panel}><div className={s.toolbar}>{bar(190, 20)}</div><div className="grid gap-5 px-7 pb-7">{[0, 1, 2].map((j) => <div key={j} className="flex items-center gap-4">{bar(38, 38, { borderRadius: "50%" })}<div className="grid flex-1 gap-2">{bar("40%", 12)}{bar("25%", 10)}</div></div>)}</div></div>)}</div>
      </div>
    </DashboardLayout>
  );
}
