"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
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

/* ── Key numbers: a plain number strip that picks the chart below ─────────── */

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

export function MetricStrip({ metrics, selected, onSelect, panelId, previousLabel }: {
  metrics: ExplorerMetric[];
  selected: number;
  onSelect: (index: number) => void;
  panelId: string;
  previousLabel: string;
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = (selected + (event.key === "ArrowRight" ? 1 : metrics.length - 1)) % metrics.length;
    onSelect(next);
    tabRefs.current[next]?.focus();
  }
  return (
    <div className={`${o.kpis} ${o.reveal}`} style={{ "--i": 1 } as CSSProperties} role="tablist" aria-label="Key numbers. Choose one to chart it." onKeyDown={onKey}>
      {metrics.map((item, i) => (
        <button
          key={item.key}
          ref={(el) => { tabRefs.current[i] = el; }}
          id={`${panelId}-tab-${i}`}
          type="button"
          role="tab"
          aria-selected={i === selected}
          aria-controls={panelId}
          tabIndex={i === selected ? 0 : -1}
          className={o.kpi}
          onClick={() => onSelect(i)}
        >
          <span className={o.kpiLabel}>{item.label}</span>
          <span className={o.kpiValue}>{item.display}</span>
          <Delta metric={item.metric} invert={item.invert} previousLabel={previousLabel} />
        </button>
      ))}
    </div>
  );
}

/** Whole-number gridlines that never repeat (0, 1, 2 … or 0, 5, 10 …). */
function axisTicks(max: number, percent: boolean) {
  if (percent) return [0, 25, 50, 75, 100];
  const top = Math.max(1, Math.ceil(max));
  const step = top <= 4 ? 1 : [1, 2, 5, 10, 20, 25, 50, 100, 250, 500].find((s) => top / s <= 4) ?? Math.ceil(top / 4);
  const ticks: number[] = [];
  for (let t = 0; t <= top + step - 1 && ticks.length < 6; t += step) ticks.push(t);
  return ticks;
}

export function MetricChart({ metric: m, trend, periodLabel, panelId, tabId }: {
  metric: ExplorerMetric;
  trend: LeadTrendPoint[];
  periodLabel: string;
  panelId: string;
  tabId: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const percent = m.unit === "percent";
  // Draw at the real on-screen width so text and bars keep their true size on every screen.
  const wrapRef = useRef<HTMLElement>(null);
  const [W, setW] = useState(760);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const narrow = W < 520;
  const fmt = (v: number) => (percent ? `${Math.round(v)}%` : integer.format(Math.round(v)));

  const H = narrow ? 200 : 240, PL = 30, PR = 8, PT = 22, PB = 26;
  const chart = useMemo(() => {
    const series = m.series ?? [];
    const values = series.filter((v): v is number => v !== null);
    if (!values.length || !values.some((v) => v > 0)) return null;
    const ticks = axisTicks(Math.max(...values), percent);
    const top = ticks[ticks.length - 1] || 1;
    const slot = (W - PL - PR) / series.length;
    const bw = Math.max(3, Math.min(26, slot * 0.58));
    const y = (v: number) => H - PB - (v / top) * (H - PT - PB);
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    let peak = -1;
    series.forEach((v, i) => { if (v !== null && (peak < 0 || v >= (series[peak] ?? 0))) peak = i; });
    let last = -1;
    series.forEach((v, i) => { if (v !== null) last = i; });
    const labelEvery = series.length <= 35 && !narrow ? 7 : Math.ceil(series.length / (narrow ? 4 : 6));
    return { series, ticks, top, slot, bw, y, avg, peak, last, labelEvery };
  }, [m.series, percent, W, H, narrow]);

  const hv = hover !== null && chart ? chart.series[hover] : null;
  const showValues = chart ? chart.bw >= 9 && (!percent || chart.slot >= 30) : false;

  return (
    <section ref={wrapRef} className={`${o.card} ${o.chartCard} ${o.reveal}`} style={{ "--i": 2, "--c": m.color } as CSSProperties} id={panelId} role="tabpanel" aria-labelledby={tabId}>
      <div className={o.exHead}>
        <div>
          <h2 className={o.exLabel}>{m.label}{m.series ? (percent ? " by day" : " per day") : ""}</h2>
          <span className={o.exNote}>{periodLabel}</span>
        </div>
        <div className={o.exFacts}>
          {chart ? (
            <>
              <span>Average <b>{percent ? `${Math.round(chart.avg)}%` : chart.avg.toFixed(1)}</b>{percent ? "" : " a day"}</span>
              {chart.peak >= 0 && trend[chart.peak] ? <span>Best day <b>{trend[chart.peak].label}</b> · {fmt(chart.series[chart.peak] ?? 0)}</span> : null}
            </>
          ) : null}
          {m.note ? <Link href={m.note.href} className={o.link}>{m.note.label}</Link> : null}
        </div>
      </div>
      {chart ? (
        <div className={o.chartWrap}>
          <svg className={o.chart} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${m.label} by day, ${periodLabel}`} onMouseLeave={() => setHover(null)}>
            {chart.ticks.map((t) => (
              <g key={t}>
                <line x1={PL} x2={W - PR} y1={chart.y(t)} y2={chart.y(t)} className={t === 0 ? o.base : o.grid} />
                <text x={PL - 10} y={chart.y(t) + 4} textAnchor="end">{percent ? `${t}%` : t}</text>
              </g>
            ))}
            {chart.series.map((v, i) => {
              const cx = PL + chart.slot * (i + 0.5);
              const labelled = (chart.series.length - 1 - i) % chart.labelEvery === 0;
              const active = hover === i || (hover === null && i === chart.last);
              const h = v === null ? 0 : Math.max(v > 0 ? 3 : 2, H - PB - chart.y(v));
              return (
                <g key={i} onMouseEnter={() => setHover(i)}>
                  <rect x={PL + chart.slot * i} y={PT} width={chart.slot} height={H - PT - PB} fill="transparent" />
                  {v !== null ? (
                    <rect
                      className={`${o.col} ${v === 0 ? o.colZero : ""} ${active ? o.colOn : ""}`}
                      x={cx - chart.bw / 2}
                      y={H - PB - h}
                      width={chart.bw}
                      height={h}
                      rx={Math.min(5, chart.bw / 2)}
                      style={{ "--d": `${i * 14}ms` } as CSSProperties}
                    />
                  ) : null}
                  {showValues && v !== null && v > 0 ? <text className={o.colValue} x={cx} y={H - PB - h - 6} textAnchor="middle">{fmt(v)}</text> : null}
                  {labelled && trend[i] ? <text x={cx} y={H - 6} textAnchor="middle">{trend[i].label}</text> : null}
                </g>
              );
            })}
            <line x1={PL} x2={W - PR} y1={chart.y(chart.avg)} y2={chart.y(chart.avg)} className={o.avg} />
            <text className={o.avgLabel} x={W - PR} y={chart.y(chart.avg) - 5} textAnchor="end">avg</text>
          </svg>
          {hover !== null && trend[hover] ? (
            <div className={o.tip} style={{ left: `${((PL + chart.slot * (hover + 0.5)) / W) * 100}%` }}>
              {trend[hover].label}<b>{hv === null ? "No leads" : fmt(hv)}</b>
            </div>
          ) : null}
        </div>
      ) : (
        <div className={o.chartEmpty}>{m.emptyNote ?? `No ${m.label.toLowerCase()} in this period yet.`}</div>
      )}
    </section>
  );
}

/* ── Lead journey: one row per stage, measured against new leads ─────────── */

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
    <ol className={o.funnel} aria-label="Lead conversion stages">
      {stages.map((stage, i) => {
        const prev = stages[i - 1];
        const conv = prev && prev.count > 0 ? stage.conversionFromPrevious : null;
        const share = Math.round((stage.count / first) * 100);
        const weak = conv !== null && conv < 50 && (prev?.count ?? 0) >= 3;
        return (
          <li key={stage.key} style={{ "--c": STAGE_COLORS[stage.key], "--w": `${Math.max(stage.count ? 2 : 0, share)}%`, "--d": `${i * 90}ms` } as CSSProperties}>
            <span className={o.fName}>
              {stage.label}
              {i === 0 ? <small>Everyone who reached out</small> : conv !== null ? <small className={weak ? o.fWeak : ""}>{conv}% of {prev.label.toLowerCase()}</small> : <small>{share}% of new leads</small>}
            </span>
            <span className={o.fTrack} aria-hidden="true"><i /></span>
            <b className={o.fCount}>{integer.format(stage.count)}</b>
            <span className={o.fShare}>{i === 0 ? "100%" : `${share}%`}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* ── Today at the clinic ──────────────────────────────────────────────────── */

export function TodayCard({ trend, todayKey }: { trend: LeadTrendPoint[]; todayKey: string }) {
  const todayPoint = trend.find((p) => p.date.slice(0, 10) === todayKey);
  const latest = todayPoint ?? trend[trend.length - 1];
  const lastWeek = trend.slice(-7);
  const weekMax = Math.max(1, ...lastWeek.map((p) => p.leads));
  const weekTotal = lastWeek.reduce((sum, p) => sum + p.leads, 0);
  const tiles: Array<[string, number]> = [
    ["New leads", latest?.leads ?? 0],
    ["Contacted", latest?.contacted ?? 0],
    ["Replied", latest?.replied ?? 0],
    ["Booked", latest?.booked ?? 0],
  ];
  return (
    <section className={`${o.card} ${o.panel} ${o.today} ${o.reveal}`} style={{ "--i": 2 } as CSSProperties} aria-labelledby="today-title">
      <div className={o.panelHead}>
        <div>
          <h2 id="today-title" className={o.panelTitle}>{todayPoint ? <>Today at the <em>clinic</em></> : <>Latest <em>day</em></>}</h2>
          <p className={o.panelSub}>{latest ? latest.label : "No days in this range"}</p>
        </div>
        {todayPoint ? <span className={o.liveTag}><i aria-hidden="true" />Live</span> : null}
      </div>
      <dl className={o.todayGrid}>
        {tiles.map(([label, value]) => (
          <div key={label} className={o.todayTile} data-zero={value === 0 ? "" : undefined}>
            <dt>{label}</dt>
            <dd>{integer.format(value)}</dd>
          </div>
        ))}
      </dl>
      {lastWeek.length > 1 ? (
        <div className={o.weekBlock}>
          <p className={o.weekHead}><span>Last 7 days</span><b>{integer.format(weekTotal)} new {weekTotal === 1 ? "lead" : "leads"}</b></p>
          <div className={o.week} role="img" aria-label={`New leads over the last 7 days: ${lastWeek.map((p) => `${p.label} ${p.leads}`).join(", ")}`}>
            {lastWeek.map((p, i) => (
              <div key={p.date} className={o.weekCol} data-now={i === lastWeek.length - 1 ? "" : undefined} title={`${p.label}: ${p.leads} ${p.leads === 1 ? "lead" : "leads"}`}>
                <span className={o.weekNum}>{p.leads || ""}</span>
                <i style={{ height: p.leads ? `${Math.max(12, (p.leads / weekMax) * 100)}%` : "3px" }} />
                <span className={o.weekDay}>{WEEKDAYS[weekdayOf(p.date)]?.[0] ?? ""}</span>
              </div>
            ))}
          </div>
        </div>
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
