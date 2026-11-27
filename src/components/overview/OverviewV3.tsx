"use client";

import Link from "next/link";
import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import { ArrowRight } from "lucide-react";
import type {
  DeliveryChannelHealth,
  GoogleAdsSummary,
  LeadFunnelStage,
  LeadSourcePerformance,
  LeadTrendPoint,
  NurtureJourneyStep,
  OverviewMetric,
  RecentActivityItem,
} from "@/lib/overview-types";
import o from "./overview.module.css";

/** Overview v3 building blocks. All numbers come from /api/overview; nothing here is invented. */

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const money2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const SOURCE_COLORS = ["var(--brand-primary)", "var(--accent-sage)", "var(--accent-teal)", "var(--accent-rose)", "var(--chart-3)", "var(--chart-5)", "var(--chart-6)"];

/** Day of week for an ISO date or "YYYY-MM-DD" (read at noon UTC so the calendar day never shifts). */
function weekdayOf(date: string) {
  const d = new Date(date.length === 10 ? `${date}T12:00:00Z` : date);
  return Number.isNaN(d.getTime()) ? -1 : d.getUTCDay();
}

export function formatSpeed(value: number | null) {
  if (value === null) return "—";
  if (value < 60) return `${value}s`;
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function Delta({ metric, invert = false, previousLabel }: { metric: OverviewMetric; invert?: boolean; previousLabel: string }) {
  const change = metric.changePercent;
  if (change === null || change === undefined) return <span className={o.tabDelta}>No prior comparison</span>;
  const good = invert ? change <= 0 : change >= 0;
  return (
    <span className={o.tabDelta}>
      <span className={good ? o.good : o.bad}>{change >= 0 ? "▲" : "▼"} {Math.abs(change)}%</span> <span title={`Compared with ${previousLabel}`}>vs prev.</span>
    </span>
  );
}

/* ── Metric explorer: the six numbers are tabs over one chart ─────────────── */

export type ExplorerMetric = {
  key: string;
  label: string;
  display: string;
  metric: OverviewMetric;
  color: string;
  /** Daily values; null entries are gaps. Omit when the metric has no daily series. */
  series?: Array<number | null>;
  unit?: "count" | "percent";
  invert?: boolean;
  emptyNote?: string;
  note?: { label: string; href: string };
};

export function MetricExplorer({ metrics, trend, previousLabel, periodLabel }: { metrics: ExplorerMetric[]; trend: LeadTrendPoint[]; previousLabel: string; periodLabel: string }) {
  const [selected, setSelected] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId();
  const m = metrics[selected];

  const W = 760, H = 250, PX = 36, PY = 22;
  const geometry = useMemo(() => {
    const series = m.series ?? [];
    const values = series.filter((v): v is number => v !== null);
    if (!values.length || !values.some((v) => v > 0)) return null;
    const max = Math.max(...values) * 1.15 || 1;
    const step = series.length > 1 ? (W - PX * 2) / (series.length - 1) : 0;
    const points = series.map((v, i) => (v === null ? null : { x: PX + i * step, y: H - PY - (v / max) * (H - PY * 2), v }));
    let line = "";
    let open = false;
    points.forEach((p) => {
      if (!p) { open = false; return; }
      line += `${open ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)} `;
      open = true;
    });
    const valid = points.filter((p): p is { x: number; y: number; v: number } => !!p);
    const area = valid.length > 1 ? `M${valid[0].x},${H - PY} ${valid.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} L${valid[valid.length - 1].x},${H - PY} Z` : "";
    return { max, step, points, line, area, last: valid[valid.length - 1] };
  }, [m.series]);

  const labelIdx = trend.length > 1 ? [0, Math.round((trend.length - 1) / 3), Math.round(((trend.length - 1) * 2) / 3), trend.length - 1] : [0];
  const fmt = (v: number) => (m.unit === "percent" ? `${Math.round(v)}%` : integer.format(Math.round(v)));

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = (selected + (event.key === "ArrowRight" ? 1 : metrics.length - 1)) % metrics.length;
    setSelected(next);
    tabRefs.current[next]?.focus();
  }

  function onMove(event: MouseEvent<SVGSVGElement>) {
    if (!geometry || !geometry.step) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(trend.length - 1, Math.round((x - PX) / geometry.step)));
    setHover(geometry.points[i] ? i : null);
  }

  const hp = hover !== null && geometry ? geometry.points[hover] : null;

  return (
    <section className={`${o.card} ${o.explorer} ${o.reveal}`} style={{ "--i": 1 } as CSSProperties} aria-label="Key numbers">
      <div className={o.tabs} role="tablist" aria-label="Choose a metric" onKeyDown={onKey}>
        {metrics.map((item, i) => (
          <button
            key={item.key}
            ref={(el) => { tabRefs.current[i] = el; }}
            id={`${id}-tab-${i}`}
            type="button"
            role="tab"
            aria-selected={i === selected}
            aria-controls={`${id}-panel`}
            tabIndex={i === selected ? 0 : -1}
            className={o.tab}
            style={{ "--c": item.color } as CSSProperties}
            onClick={() => setSelected(i)}
          >
            <span className={o.tabLabel}>{item.label}</span>
            <span className={o.tabValue}>{item.display}</span>
            <Delta metric={item.metric} invert={item.invert} previousLabel={previousLabel} />
          </button>
        ))}
      </div>
      <div className={o.exBody} id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${selected}`}>
        <div className={o.exHead}>
          <div>
            <span className={o.exLabel}>{m.label}{m.series && m.unit !== "percent" ? " per day" : m.unit === "percent" ? " by day" : ""}</span>
            <span className={o.exNote}>{periodLabel}</span>
          </div>
          {m.note ? <Link href={m.note.href} className={o.link}>{m.note.label}</Link> : null}
        </div>
        {geometry ? (
          <div className={o.chartWrap}>
            <svg className={o.chart} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${m.label} by day, ${periodLabel}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
              {[0, 1, 2, 3, 4].map((g) => {
                const y = PY + (g * (H - PY * 2)) / 4;
                return (
                  <g key={g}>
                    <line x1={PX} x2={W - PX} y1={y} y2={y} stroke="var(--border-subtle)" strokeDasharray="2 6" />
                    <text x={0} y={y + 4}>{fmt(geometry.max * (1 - g / 4))}</text>
                  </g>
                );
              })}
              {labelIdx.map((i, n) => trend[i] ? (
                <text key={i} x={PX + i * geometry.step} y={H - 2} textAnchor={n === 0 ? "start" : n === labelIdx.length - 1 ? "end" : "middle"}>{trend[i].label}</text>
              ) : null)}
              {geometry.area ? <path d={geometry.area} fill={m.color} opacity={0.08} /> : null}
              <path d={geometry.line} fill="none" stroke={m.color} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" />
              {hp ? <line x1={hp.x} x2={hp.x} y1={PY} y2={H - PY} stroke="var(--border-strong)" /> : null}
              {hp ? <circle cx={hp.x} cy={hp.y} r={5} fill={m.color} stroke="var(--surface-1)" strokeWidth={2.5} /> :
                geometry.last ? <circle cx={geometry.last.x} cy={geometry.last.y} r={5} fill={m.color} stroke="var(--surface-1)" strokeWidth={2.5} /> : null}
            </svg>
            {hp && hover !== null ? (
              <div className={o.tip} style={{ left: `${(hp.x / W) * 100}%` }}>{trend[hover]?.label}<b>{fmt(hp.v)}</b></div>
            ) : null}
          </div>
        ) : (
          <div className={o.chartEmpty}>{m.emptyNote ?? `No ${m.label.toLowerCase()} in this period yet.`}</div>
        )}
      </div>
    </section>
  );
}

/* ── Lead journey: funnel as a stage flow ─────────────────────────────────── */

const STAGE_COLORS: Record<LeadFunnelStage["key"], string> = {
  new: "var(--brand-primary)",
  contacted: "var(--accent-sage)",
  replied: "var(--chart-3)",
  booked: "var(--accent-teal)",
};

export function LeadJourney({ stages }: { stages: LeadFunnelStage[] }) {
  const first = stages[0]?.count ?? 0;
  if (!first) return <p className={o.muted}>Lead stages appear once records arrive.</p>;
  return (
    <div className={o.flow} role="list" aria-label="Lead conversion stages">
      {stages.map((stage, i) => {
        const next = stages[i + 1];
        const conv = next?.conversionFromPrevious ?? null;
        return (
          <div key={stage.key} className={o.stage} role="listitem" style={{ "--c": STAGE_COLORS[stage.key] } as CSSProperties}>
            <div className={o.bar}><i style={{ height: `${Math.max(6, (stage.count / first) * 100)}%` }} /></div>
            <span className={o.stageValue}>{integer.format(stage.count)}</span>
            <span className={o.stageLabel}>{stage.label}</span>
            {next && conv !== null ? (
              <span className={`${o.conv} ${conv < 50 ? o.convLow : ""}`} title={`${conv}% move on to ${next.label}`}>{conv}%</span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/* ── Today at the clinic ──────────────────────────────────────────────────── */

export function TodayCard({ trend, todayKey }: { trend: LeadTrendPoint[]; todayKey: string }) {
  const todayPoint = trend.find((p) => p.date.slice(0, 10) === todayKey);
  const latest = todayPoint ?? trend[trend.length - 1];
  const lastWeek = trend.slice(-7);
  const weekMax = Math.max(1, ...lastWeek.map((p) => p.leads));
  return (
    <section className={`${o.card} ${o.panel} ${o.today} ${o.reveal}`} style={{ "--i": 2 } as CSSProperties} aria-labelledby="today-title">
      <div className={o.panelHead}>
        <div>
          <h2 id="today-title" className={o.panelTitle}>{todayPoint ? <>Today at the <em>clinic</em></> : <>Latest <em>day</em></>}</h2>
          <p className={o.panelSub}>{latest ? latest.label : "No days in this range"}</p>
        </div>
        {todayPoint ? <span className={o.liveTag}><i aria-hidden="true" />Live</span> : null}
      </div>
      <div className={o.todayGrid}>
        <div className={o.todayTile}><b>{integer.format(latest?.leads ?? 0)}</b><span>New leads</span></div>
        <div className={o.todayTile}><b>{integer.format(latest?.contacted ?? 0)}</b><span>Contacted</span></div>
        <div className={o.todayTile}><b>{integer.format(latest?.replied ?? 0)}</b><span>Replied</span></div>
        <div className={o.todayTile}><b>{integer.format(latest?.booked ?? 0)}</b><span>Booked</span></div>
      </div>
      {lastWeek.length > 1 ? (
        <>
          <div className={o.week} role="img" aria-label="New leads over the last 7 days">
            {lastWeek.map((p, i) => <i key={p.date} className={i === lastWeek.length - 1 ? o.weekNow : ""} style={{ height: `${(p.leads / weekMax) * 100}%` }} title={`${p.label}: ${p.leads} leads`} />)}
          </div>
          <div className={o.weekAxis} aria-hidden="true">{lastWeek.map((p) => <span key={p.date}>{WEEKDAYS[weekdayOf(p.date)]?.[0] ?? ""}</span>)}</div>
        </>
      ) : null}
    </section>
  );
}

/* ── Insights: finding-first columns ──────────────────────────────────────── */

export function SourcesInsight({ sources }: { sources: LeadSourcePerformance[] }) {
  const list = sources.filter((s) => s.leads > 0).slice(0, 6);
  if (!list.length) return <><span className={o.kicker}>Lead sources</span><p className={o.muted}>Sources appear as new leads arrive.</p></>;
  const solid = list.filter((s) => s.leads >= 3);
  const best = (solid.length ? solid : list).reduce((a, b) => (b.conversionRate > a.conversionRate ? b : a));
  const top = list[0];
  return (
    <>
      <span className={o.kicker}>Lead sources</span>
      <h3 className={o.insLine}>
        {best.conversionRate > 0
          ? <>{best.source} books best: <em>{best.conversionRate}%</em> of its leads book.</>
          : <>{top.source} brings the most leads, <em>{top.share}%</em> of the total.</>}
      </h3>
      <div className={o.share} role="img" aria-label="Share of leads by source">
        {list.map((s, i) => <i key={s.source} style={{ flex: s.leads, background: SOURCE_COLORS[i % SOURCE_COLORS.length] }} title={`${s.source}: ${s.leads} leads`} />)}
      </div>
      <ul className={o.srcList}>
        {list.map((s, i) => (
          <li key={s.source}>
            <span className={o.sw} style={{ background: SOURCE_COLORS[i % SOURCE_COLORS.length] }} aria-hidden="true" />
            <span className={o.nm} title={s.source}>{s.source}</span>
            <span className={o.pc}>{s.share}%</span>
            <span className={`${o.bk} ${s.conversionRate >= 35 ? o.bkHi : ""}`}>{s.conversionRate}% book</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function TimingInsight({ trend }: { trend: LeadTrendPoint[] }) {
  const totals = Array(7).fill(0) as number[];
  const counts = Array(7).fill(0) as number[];
  trend.forEach((p) => { const d = weekdayOf(p.date); if (d >= 0) { totals[d] += p.leads; counts[d] += 1; } });
  const avg = totals.map((t, d) => (counts[d] ? t / counts[d] : 0));
  const order = [1, 2, 3, 4, 5, 6, 0];
  const max = Math.max(...avg);
  const overall = avg.filter((_, d) => counts[d]).reduce((a, b) => a + b, 0) / Math.max(1, counts.filter(Boolean).length);
  const topDay = avg.indexOf(max);
  return (
    <>
      <span className={o.kicker}>Timing</span>
      {max > 0 ? (
        <>
          <h3 className={o.insLine}>{WEEKDAY_NAMES[topDay]} bring the most leads{overall > 0 && max / overall >= 1.15 ? <>, <em>{(max / overall).toFixed(1)}×</em> the daily average</> : null}.</h3>
          <div className={o.days} role="img" aria-label="Average new leads by day of the week">
            {order.map((d) => (
              <div key={d} className={o.dayCol}>
                <i className={d === topDay ? o.dayTop : ""} style={{ height: `${max ? Math.max(4, Math.round((avg[d] / max) * 96)) : 4}px` }} title={`${WEEKDAY_NAMES[d]}: ${avg[d].toFixed(1)} leads on average`} />
                <span>{WEEKDAYS[d]}</span>
              </div>
            ))}
          </div>
          <p className={o.insFoot}>Average new leads per weekday in this range. Plan front-desk cover around the busiest days.</p>
        </>
      ) : <p className={o.muted}>Timing appears once leads arrive in this range.</p>}
    </>
  );
}

const ACTIVITY_COLORS: Record<RecentActivityItem["category"], string> = {
  lead: "var(--brand-primary)",
  campaign: "var(--accent-teal)",
  message: "var(--chart-3)",
  clinic: "var(--accent-sage)",
  audit: "var(--accent-rose)",
};

export function ActivityInsight({ items, now, todayLeads, todayBooked, canViewAuditLog }: { items: RecentActivityItem[]; now: number; todayLeads: number; todayBooked: number; canViewAuditLog: boolean }) {
  // Sign-in/out audit entries are noise here; the full trail stays in the Audit Log.
  const recent = items.filter((item) => item.category !== "audit").slice(0, 5);
  return (
    <>
      <span className={o.kicker}>Latest activity</span>
      <h3 className={o.insLine}>{todayBooked} {todayBooked === 1 ? "booking" : "bookings"} and <em>{todayLeads} new {todayLeads === 1 ? "lead" : "leads"}</em> on the latest day.</h3>
      {recent.length ? (
        <ol className={o.feed}>
          {recent.map((item) => (
            <li key={item.id} style={{ "--c": ACTIVITY_COLORS[item.category] } as CSSProperties}>
              {item.href ? <Link href={item.href}>{item.title}</Link> : <b>{item.title}</b>}
              {item.resource ? <> · {item.resource}</> : null}
              <time dateTime={item.occurredAt}>{relative(item.occurredAt, now)}</time>
            </li>
          ))}
        </ol>
      ) : <p className={o.muted}>Lead, campaign and message updates appear here.</p>}
      {canViewAuditLog ? <Link href="/audit-log" className={o.link} style={{ marginTop: "auto" }}>View Audit Log <ArrowRight size={14} /></Link> : null}
    </>
  );
}

function relative(value: string, now: number) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "";
  const minutes = Math.max(0, Math.round((now - time) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 7 ? `${days} d ago` : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(time));
}

/* ── Channel strip ────────────────────────────────────────────────────────── */

function Spark({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2 || !values.some((v) => v > 0)) return null;
  const max = Math.max(...values) * 1.15;
  const pts = values.map((v, i) => `${(2 + (i * 156) / (values.length - 1)).toFixed(1)},${(34 - (v / max) * 30).toFixed(1)}`);
  return (
    <svg className={o.spark} viewBox="0 0 160 36" preserveAspectRatio="none" aria-hidden="true">
      <path d={`M2,36 L${pts.join(" L")} L158,36 Z`} fill={color} opacity={0.1} />
      <path d={`M${pts.join(" L")}`} fill="none" stroke={color} strokeWidth={1.8} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
    </svg>
  );
}

export function ChannelStrip({ ads, delivery, journey }: {
  ads: GoogleAdsSummary | null;
  delivery: { channels: DeliveryChannelHealth[]; totalMessages: number; successful: number; failed: number; successRate: number | null };
  journey: NurtureJourneyStep[];
}) {
  const steps = journey.filter((s) => s.key !== "completed" && s.key !== "stopped");
  const started = steps[0]?.reached ?? 0;
  const final = steps[steps.length - 1]?.reached ?? 0;
  const stepMax = Math.max(1, ...steps.map((s) => s.reached));
  return (
    <div className={o.strip} aria-label="Channels">
      <div className={o.cell}>
        <span className={o.kicker}>Google Ads spend</span>
        <b className={o.big}>{ads ? money.format(ads.spend) : "—"}</b>
        <span className={o.sub}>{ads ? `${integer.format(ads.conversions)} conversions · ${integer.format(ads.clicks)} clicks` : "Google Ads unavailable"}</span>
        {ads ? <Spark values={ads.daily.map((d) => d.spend)} color="var(--brand-primary)" /> : null}
      </div>
      <div className={o.cell}>
        <span className={o.kicker}>Cost per conversion</span>
        <b className={o.big}>{ads?.costPerConversion != null ? money2.format(ads.costPerConversion) : "—"}</b>
        <span className={o.sub}>{ads?.costPerLead != null ? `${money2.format(ads.costPerLead)} per attributed lead` : "No attributed leads yet"}</span>
        {ads ? <Spark values={ads.daily.map((d) => d.conversions)} color="var(--accent-teal)" /> : null}
      </div>
      <div className={o.cell}>
        <span className={o.kicker}>Messages delivered</span>
        <b className={o.big}>{delivery.successRate !== null ? `${delivery.successRate}%` : "—"}</b>
        <span className={o.sub}>{integer.format(delivery.successful)} of {integer.format(delivery.totalMessages)} · {integer.format(delivery.failed)} failed</span>
        <div className={o.thin} role="img" aria-label={`${delivery.successRate ?? 0}% delivered`}><i style={{ width: `${delivery.successRate ?? 0}%` }} /></div>
      </div>
      <div className={o.cell}>
        <span className={o.kicker}>14-Day Nurture</span>
        <b className={o.big}>{integer.format(started)} <small>→ {integer.format(final)}</small></b>
        <span className={o.sub}>started → on the final step</span>
        {steps.length ? (
          <div className={o.steps} role="img" aria-label="People reached at each nurture step">
            {steps.map((s) => <i key={s.key} style={{ height: `${(s.reached / stepMax) * 100}%` }} title={`${s.step}: ${s.reached}`} />)}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export { o as overviewStyles };
