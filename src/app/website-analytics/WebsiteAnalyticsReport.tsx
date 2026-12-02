"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type {
  WebsiteAnalyticsPage,
  WebsiteAnalyticsSnapshot,
  WebsiteAnalyticsSource,
  WebsiteAnalyticsTrendPoint,
} from "@/lib/google/analytics-types";
import w from "./analytics.module.css";

/* ---------- formatting ---------- */
const fmt = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value || 0);
const pct = (ratio: number, digits = 1) => `${(ratio * 100).toFixed(digits)}%`;
const secs = (value: number) => {
  const s = Math.max(0, Math.round(value));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const cleanTitle = (title: string) => title.replace(/\s*\|\s*Harmony Med Spa.*$/i, "").replace(/\s+in Sarasota,?\s*FL$/i, "").trim() || title;

function Delta({ current, previous, points = false }: { current: number; previous: number; points?: boolean }) {
  if (points) {
    const diff = (current - previous) * 100;
    if (!Number.isFinite(diff) || Math.abs(diff) < 0.05) return <span className={w.flat}>same as before</span>;
    return <span className={diff > 0 ? w.up : w.down}>{diff > 0 ? "▲" : "▼"} {Math.abs(diff).toFixed(diff >= 1 || diff <= -1 ? 1 : 2)} pts</span>;
  }
  if (!previous) return current ? <span className={w.flat}>new</span> : <span className={w.flat}>no change</span>;
  const change = ((current - previous) / previous) * 100;
  return <span className={change >= 0 ? w.up : w.down}>{change >= 0 ? "▲" : "▼"} {Math.abs(Math.round(change))}%</span>;
}

/* ---------- main chart ---------- */
type MetricKey = "activeUsers" | "sessions" | "pageViews" | "leads" | "rate";
const METRIC_TITLE: Record<MetricKey, string> = {
  activeUsers: "Visitors per day",
  sessions: "Visits per day",
  pageViews: "Page views per day",
  leads: "Leads per day",
  rate: "Visit-to-lead rate per day",
};
const pointValue = (p: WebsiteAnalyticsTrendPoint, key: MetricKey) => (key === "rate" ? (p.sessions ? (p.leads / p.sessions) * 100 : 0) : p[key]);

function smooth(points: Array<[number, number]>) {
  if (!points.length) return "";
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const cx = (x0 + x1) / 2;
    d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
  }
  return d;
}

function TrafficChart({ current, previous, metric, previousLabel }: {
  current: WebsiteAnalyticsTrendPoint[]; previous: WebsiteAnalyticsTrendPoint[]; metric: MetricKey; previousLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000, H = 280, pt = 14, pb = 4;
  const cur = current.map((p) => pointValue(p, metric));
  const prv = previous.slice(0, current.length).map((p) => pointValue(p, metric));
  const max = Math.max(1, ...cur, ...prv) * 1.15;
  const n = Math.max(2, cur.length);
  const x = (i: number) => (i / (n - 1)) * W;
  const y = (v: number) => pt + (1 - v / max) * (H - pt - pb);
  const curPath = smooth(cur.map((v, i) => [x(i), y(v)]));
  const prvPath = smooth(prv.map((v, i) => [x(i), y(v)]));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => max * k);
  const unit = metric === "rate" ? "%" : "";
  const labelEvery = Math.max(1, Math.round(n / 6));
  const show = (v: number) => (metric === "rate" ? v.toFixed(2) : fmt(v));
  return (
    <div className={w.chart}>
      <div className={w.yAxis} aria-hidden="true">
        {[...ticks].reverse().map((t) => <span key={t}>{metric === "rate" ? t.toFixed(1) : fmt(t)}</span>)}
      </div>
      <div
        className={w.plot}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
        }}
        onMouseLeave={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${METRIC_TITLE[metric]}, this period against ${previousLabel}`}>
          <defs>
            <linearGradient id="wa-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#b8913f" stopOpacity=".24" />
              <stop offset="1" stopColor="#b8913f" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => <line key={t} x1="0" x2={W} y1={y(t)} y2={y(t)} className={w.grid} vectorEffect="non-scaling-stroke" />)}
          {prv.length > 1 ? <path d={prvPath} className={w.prevLine} vectorEffect="non-scaling-stroke" /> : null}
          <path d={`${curPath} L${x(cur.length - 1)},${H} L0,${H} Z`} fill="url(#wa-area)" />
          <path d={curPath} className={w.curLine} vectorEffect="non-scaling-stroke" />
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={pt} y2={H} className={w.cross} vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {metric !== "leads" && metric !== "rate"
          ? current.map((p, i) => (p.leads ? <i key={p.date} className={w.leadDot} style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(cur[i]) / H) * 100}%`, width: 6 + p.leads * 2, height: 6 + p.leads * 2 }} /> : null))
          : null}
        {hover !== null ? (
          <>
            <i className={w.hoverDot} style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(cur[hover]) / H) * 100}%` }} />
            <div className={w.tip} style={{ left: `${(x(hover) / W) * 100}%`, transform: hover > n * 0.7 ? "translate(calc(-100% - 14px), 0)" : "translate(14px, 0)" }}>
              <b>{day(current[hover].date)}</b>
              <div><span>This period</span><span>{show(cur[hover])}{unit}</span></div>
              {previous[hover] ? <div className={w.tipMuted}><span>{day(previous[hover].date)}</span><span>{show(prv[hover] ?? 0)}{unit}</span></div> : null}
              {current[hover].leads ? <div><span>Leads</span><span>{current[hover].leads}</span></div> : null}
            </div>
          </>
        ) : null}
        <div className={w.xAxis} aria-hidden="true">
          {current.map((p, i) => (i % labelEvery === 0 || i === n - 1 ? <span key={p.date} style={{ left: `${(x(i) / W) * 100}%` }}>{day(p.date)}</span> : null))}
        </div>
      </div>
    </div>
  );
}

/* ---------- journey ribbon ---------- */
function Journey({ visits, engaged, leads }: { visits: number; engaged: number; leads: number }) {
  const W = 1000, H = 150, c = H / 2, maxH = 132;
  const stages = [visits, engaged, leads];
  const hs = stages.map((v) => Math.max(10, maxH * Math.sqrt(visits ? v / visits : 0)));
  const seg = W / 3, plate = seg * 0.62;
  const xs: Array<[number, number]> = [[0, plate], [seg, seg + plate], [2 * seg, W]];
  let path = `M0,${c - hs[0] / 2}`;
  for (let k = 0; k < 3; k++) {
    path += ` L${xs[k][1]},${c - hs[k] / 2}`;
    if (k < 2) {
      const m = (xs[k][1] + xs[k + 1][0]) / 2;
      path += ` C${m},${c - hs[k] / 2} ${m},${c - hs[k + 1] / 2} ${xs[k + 1][0]},${c - hs[k + 1] / 2}`;
    }
  }
  for (let k = 2; k >= 0; k--) {
    path += ` L${xs[k][1]},${c + hs[k] / 2} L${xs[k][0]},${c + hs[k] / 2}`;
    if (k > 0) {
      const m = (xs[k - 1][1] + xs[k][0]) / 2;
      path += ` C${m},${c + hs[k] / 2} ${m},${c + hs[k - 1] / 2} ${xs[k - 1][1]},${c + hs[k - 1] / 2}`;
    }
  }
  path += " Z";
  const engagedRate = visits ? engaged / visits : 0;
  const leadRate = engaged ? leads / engaged : 0;
  return (
    <>
      <div className={w.flowStats}>
        <div><span className={w.kicker}>Visits</span><b>{fmt(visits)}</b><small>everyone who came to the site</small></div>
        <div><span className={w.kicker}>Engaged</span><b>{fmt(engaged)}</b><small>stayed 10s+ or opened 2+ pages</small></div>
        <div><span className={w.kicker}>Became leads</span><b className={w.okText}>{fmt(leads)}</b><small>sent a form on the site</small></div>
      </div>
      <div className={w.flow}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${fmt(visits)} visits, ${fmt(engaged)} engaged, ${fmt(leads)} leads`}>
          <defs>
            <linearGradient id="wa-flow" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#9a7428" />
              <stop offset=".45" stopColor="#5f8f7a" />
              <stop offset="1" stopColor="#2f8f88" />
            </linearGradient>
            <linearGradient id="wa-shine" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity=".22" />
              <stop offset=".5" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <pattern id="wa-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="2" height="7" className={w.hatch} />
            </pattern>
          </defs>
          <rect x="0" y={c - hs[0] / 2} width={W} height={hs[0]} fill="url(#wa-hatch)" opacity=".55" />
          <g className={w.ribbon}>
            <path d={path} fill="url(#wa-flow)" />
            <path d={path} fill="url(#wa-shine)" />
          </g>
        </svg>
        <span className={w.pill} style={{ left: `${((plate + seg) / 2 / W) * 100}%` }}>{pct(engagedRate, 0)} engaged</span>
        <span className={w.pill} style={{ left: `${((seg + plate + 2 * seg) / 2 / W) * 100}%` }}>{pct(leadRate)} became leads</span>
      </div>
      <div className={w.drops}>
        <span><i />{fmt(visits - engaged)} left without engaging</span>
        <span><i />{fmt(Math.max(0, engaged - leads))} engaged but didn&apos;t send a form</span>
      </div>
    </>
  );
}

/* ---------- insights ---------- */
type Group = { name: string; sessions: number; engaged: number; leads: number; color: string };
function channelGroups(sources: WebsiteAnalyticsSource[]): Group[] {
  const groups: Group[] = [
    { name: "Direct", sessions: 0, engaged: 0, leads: 0, color: "#9a7428" },
    { name: "Organic search", sessions: 0, engaged: 0, leads: 0, color: "#5f8f7a" },
    { name: "Google Ads", sessions: 0, engaged: 0, leads: 0, color: "#3f6f8e" },
    { name: "Everything else", sessions: 0, engaged: 0, leads: 0, color: "#d9cdb5" },
  ];
  for (const s of sources) {
    const ch = s.channel.toLowerCase();
    const g = ch === "direct" ? groups[0] : ch === "organic search" ? groups[1] : ch === "paid search" ? groups[2] : groups[3];
    g.sessions += s.sessions;
    g.engaged += s.engagedSessions;
    g.leads += s.leads;
  }
  return groups;
}

function sourceSentence(groups: Group[]) {
  const [direct, organic, paid] = groups;
  const searchSessions = organic.sessions + paid.sessions;
  const searchRate = searchSessions ? (organic.leads + paid.leads) / searchSessions : 0;
  const directRate = direct.sessions ? direct.leads / direct.sessions : 0;
  if (!searchSessions && !direct.sessions) return <>No traffic sources recorded in this range.</>;
  if (searchRate > directRate)
    return <>Search visitors convert best: <em>{pct(searchRate)}</em> become leads, against {pct(directRate)} from direct.</>;
  return <>Direct visitors convert best: <em>{pct(directRate)}</em> become leads, against {pct(searchRate)} from search.</>;
}

const PLURAL_DAY: Record<string, string> = { Mon: "Mondays", Tue: "Tuesdays", Wed: "Wednesdays", Thu: "Thursdays", Fri: "Fridays", Sat: "Saturdays", Sun: "Sundays" };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function weekdayStats(trend: WebsiteAnalyticsTrendPoint[]) {
  const sum = [0, 0, 0, 0, 0, 0, 0], count = [0, 0, 0, 0, 0, 0, 0], leads = [0, 0, 0, 0, 0, 0, 0];
  for (const p of trend) {
    const d = new Date(`${p.date}T12:00:00`).getDay();
    sum[d] += p.activeUsers;
    count[d] += 1;
    leads[d] += p.leads;
  }
  const order = [1, 2, 3, 4, 5, 6, 0];
  return order.map((d) => ({ name: WEEKDAYS[d], avg: count[d] ? sum[d] / count[d] : 0, leads: leads[d] }));
}

/* ---------- details ---------- */
type PageSort = "views" | "time" | "people";
const PAGES_PER_PAGE = 10;

export default function WebsiteAnalyticsReport({ snapshot }: { snapshot: WebsiteAnalyticsSnapshot }) {
  const [metric, setMetric] = useState<MetricKey>("activeUsers");
  const [pageSort, setPageSort] = useState<PageSort>("views");
  const [pagesPage, setPagesPage] = useState(1);
  const s = snapshot.summary;
  const p = snapshot.previousSummary;
  const today = new Date().toISOString().slice(0, 10);
  // Today's numbers are still coming in; leave the unfinished day off the chart.
  const trend = useMemo(() => snapshot.trend.filter((point, i, all) => !(i === all.length - 1 && point.date >= today && !point.sessions)), [snapshot.trend, today]);
  const previousTrend = snapshot.previousTrend ?? [];
  const previousLabel = `${day(snapshot.dateRange.previous.start)} – ${day(snapshot.dateRange.previous.end)}`;

  const groups = useMemo(() => channelGroups(snapshot.sources), [snapshot.sources]);
  const groupTotal = Math.max(1, groups.reduce((sum, g) => sum + g.sessions, 0));
  const week = useMemo(() => weekdayStats(trend), [trend]);
  const dailyAvg = trend.length ? trend.reduce((sum, t) => sum + t.activeUsers, 0) / trend.length : 0;
  const bestDay = week.reduce((best, d) => (d.avg > best.avg ? d : best), week[0]);
  const weekMax = Math.max(1, ...week.map((d) => d.avg));
  const pagesByViews = [...snapshot.pages].sort((a, b) => b.pageViews - a.pageViews);
  const home = pagesByViews.find((pg) => pg.path === "/" || pg.path.startsWith("/?"));
  const feature = pagesByViews.find((pg) => pg !== home) ?? null;
  const featureRank = feature ? pagesByViews.indexOf(feature) : -1;

  const untagged = snapshot.sources.filter((src) => src.sourceMedium === "(not set)" && src.campaign && !src.campaign.startsWith("("));
  const direct = groups[0];
  const organic = groups[1];
  const ai = snapshot.sources.filter((src) => /ai assistant/i.test(src.channel) || /chatgpt|perplexity|gemini|copilot|claude/i.test(src.sourceMedium));
  const aiSessions = ai.reduce((sum, src) => sum + src.sessions, 0);
  const aiEngaged = ai.reduce((sum, src) => sum + src.engagedSessions, 0);
  const looks: Array<{ tone: "warn" | "bad" | "ok"; icon: string; title: string; text: string }> = [];
  if (untagged.length) {
    const visits = untagged.reduce((sum, src) => sum + src.sessions, 0);
    looks.push({ tone: "warn", icon: "!", title: `${fmt(visits)} visits tagged "${untagged[0].campaign}" have no source`, text: "They arrive as \"(not set)\", so they can't be credited to a channel. Worth checking the link tags." });
  }
  if (direct.sessions && organic.sessions && direct.engaged / direct.sessions + 0.15 < organic.engaged / organic.sessions)
    looks.push({ tone: "bad", icon: "↓", title: "Direct visits rarely engage", text: `${fmt(direct.sessions)} visits, only ${pct(direct.engaged / direct.sessions, 0)} engaged, against ${pct(organic.engaged / organic.sessions, 0)} from Google search.` });
  if (aiSessions)
    looks.push({ tone: "ok", icon: "✦", title: "AI assistants are sending visitors", text: `${fmt(aiSessions)} visits from tools like ChatGPT, ${aiSessions ? pct(aiEngaged / aiSessions, 0) : "0%"} engaged.` });
  if (!looks.length) looks.push({ tone: "ok", icon: "✓", title: "Nothing unusual", text: "No tagging gaps or engagement outliers in this range." });

  const kpis: Array<{ key: MetricKey | "engaged"; label: string; value: string; delta: React.ReactNode }> = [
    { key: "activeUsers", label: "Visitors", value: fmt(s.activeUsers), delta: <Delta current={s.activeUsers} previous={p.activeUsers} /> },
    { key: "sessions", label: "Visits", value: fmt(s.sessions), delta: <Delta current={s.sessions} previous={p.sessions} /> },
    { key: "pageViews", label: "Page views", value: fmt(s.pageViews), delta: <Delta current={s.pageViews} previous={p.pageViews} /> },
    { key: "engaged", label: "Engaged", value: pct(s.engagementRate), delta: <Delta current={s.engagementRate} previous={p.engagementRate} points /> },
    { key: "leads", label: "Leads", value: fmt(s.leads), delta: <Delta current={s.leads} previous={p.leads} /> },
    { key: "rate", label: "Visit-to-lead", value: pct(s.leadRate, 2), delta: <Delta current={s.leadRate} previous={p.leadRate} points /> },
  ];

  const rt = snapshot.realtime;
  const rtBars = [...rt.trend].sort((a, b) => b.minute - a.minute);
  const rtMax = Math.max(1, ...rtBars.map((b) => b.activeUsers));
  const sparkPath = (values: number[]) => {
    const max = Math.max(1, ...values);
    return values.map((v, i) => `${i ? "L" : "M"}${(i / Math.max(1, values.length - 1)) * 100},${28 - (v / max) * 24}`).join(" ");
  };
  const deviceTotal = Math.max(1, snapshot.devices.reduce((sum, d) => sum + d.sessions, 0));
  const mobile = snapshot.devices.find((d) => d.device.toLowerCase() === "mobile");
  const desktop = snapshot.devices.find((d) => d.device.toLowerCase() === "desktop");

  const sortedPages: WebsiteAnalyticsPage[] = [...snapshot.pages].sort((a, b) =>
    pageSort === "time" ? b.averageEngagementSeconds - a.averageEngagementSeconds : pageSort === "people" ? b.activeUsers - a.activeUsers : b.pageViews - a.pageViews);
  // 10 rows per table page; clamped so a shorter range never lands on an empty page.
  const pageCount = Math.max(1, Math.ceil(sortedPages.length / PAGES_PER_PAGE));
  const currentPage = Math.min(pagesPage, pageCount);
  const firstRow = (currentPage - 1) * PAGES_PER_PAGE;
  const visiblePages = sortedPages.slice(firstRow, firstRow + PAGES_PER_PAGE);
  const pageMax = Math.max(1, ...snapshot.pages.map((pg) => pg.pageViews));
  const sourceMax = Math.max(1, ...snapshot.sources.map((src) => src.sessions));
  const campaigns = snapshot.sources.filter((src) => src.campaign && !src.campaign.startsWith("("));
  const campaignMax = Math.max(1, ...campaigns.map((c) => c.sessions));
  const channelColor = (channel: string) => {
    const c = channel.toLowerCase();
    return c === "direct" ? "#9a7428" : c.includes("organic search") ? "#5f8f7a" : c.includes("paid") ? "#3f6f8e" : c.includes("ai") ? "#6b6b6b" : c.includes("social") ? "#8f6cc0" : c.includes("referral") ? "#c9a5a0" : "#d9cdb5";
  };

  return (
    <div className={w.report}>
      <div className={w.top}>
        <section className={w.card} aria-label="Traffic over time">
          <div className={w.kpis} role="tablist" aria-label="Chart metric">
            {kpis.map((k) => (
              <button
                key={k.key}
                type="button"
                role="tab"
                aria-selected={metric === k.key}
                className={w.kpi}
                disabled={k.key === "engaged"}
                title={k.key === "engaged" ? "GA4 has no daily engagement figures in this report" : undefined}
                onClick={() => k.key !== "engaged" && setMetric(k.key)}
              >
                <span>{k.label}</span>
                <b>{k.value}</b>
                <em>{k.delta} vs before</em>
              </button>
            ))}
          </div>
          <div className={w.chartHead}>
            <h3>{METRIC_TITLE[metric]}<small>{day(snapshot.dateRange.current.start)} – {day(snapshot.dateRange.current.end)}</small></h3>
            <span className={w.legend}>
              <span><i className={w.lgCur} />This period</span>
              {previousTrend.length ? <span><i className={w.lgPrev} />{previousLabel}</span> : null}
              {metric !== "leads" && metric !== "rate" ? <span><i className={w.lgDot} />Day with a lead</span> : null}
            </span>
          </div>
          {trend.length > 1 ? <TrafficChart current={trend} previous={previousTrend} metric={metric} previousLabel={previousLabel} /> : <p className={w.empty}>Not enough days in this range to draw a trend.</p>}
        </section>

        <aside className={w.rail}>
          <section className={`${w.card} ${w.now}`} aria-labelledby="wa-now">
            <h3 id="wa-now"><span>Right now on the <em>site</em></span><span className={w.live}><i />LIVE</span></h3>
            <p>Last 30 minutes</p>
            <div className={w.tiles}>
              <div><b>{fmt(rt.activeUsers)}</b><span>Visitors</span></div>
              <div><b>{fmt(rt.pageViews)}</b><span>Page views</span></div>
              <div><b>{fmt(rt.leads)}</b><span>Leads</span></div>
              <div><b className={w.tileText}>{rt.pages[0] ? cleanTitle(rt.pages[0].name) : "—"}</b><span>Top page</span></div>
            </div>
            <div className={w.minis} aria-hidden="true">
              {rtBars.map((b) => <i key={b.minute} className={b.activeUsers ? w.on : undefined} style={{ height: `${b.activeUsers ? Math.max(30, (b.activeUsers / rtMax) * 100) : 14}%` }} />)}
            </div>
            <div className={w.miniAxis}><span>30 min ago</span><span>now</span></div>
          </section>
          <section className={`${w.card} ${w.look}`} aria-labelledby="wa-look">
            <h3 id="wa-look">Worth a look</h3>
            <p>Worked out from this range</p>
            {looks.map((item) => (
              <div key={item.title} className={w.alert}>
                <i data-tone={item.tone} aria-hidden="true">{item.icon}</i>
                <span><b>{item.title}</b><small>{item.text}</small></span>
              </div>
            ))}
          </section>
        </aside>
      </div>

      <section className={`${w.card} ${w.journey}`} aria-labelledby="wa-journey">
        <div className={w.sectionHead}>
          <div><h2 id="wa-journey">Visitor <em>journey</em></h2><p>How {fmt(s.sessions)} visits moved toward a lead</p></div>
        </div>
        <Journey visits={s.sessions} engaged={s.engagedSessions} leads={s.leads} />
      </section>

      <div>
        <p className={w.eyebrow}>Insights · this range</p>
        <h2 className={w.bigTitle}>What&apos;s driving <em>traffic</em></h2>
      </div>
      <section className={`${w.card} ${w.insights}`}>
        <div>
          <span className={w.kicker}>Traffic sources</span>
          <h4>{sourceSentence(groups)}</h4>
          <div className={w.stack} aria-hidden="true">{groups.map((g) => (g.sessions ? <span key={g.name} style={{ flex: g.sessions, background: g.color }} /> : null))}</div>
          {groups.map((g) => (
            <div key={g.name} className={w.groupRow}>
              <i style={{ background: g.color }} /><b>{g.name}</b><span>{pct(g.sessions / groupTotal, 0)}</span>
              <span className={g.leads ? w.okText : undefined}>{g.leads ? `${pct(g.leads / Math.max(1, g.sessions))} lead` : "0 leads"}</span>
            </div>
          ))}
        </div>
        <div>
          <span className={w.kicker}>Timing</span>
          <h4>{bestDay && dailyAvg ? <>{PLURAL_DAY[bestDay.name]} bring the most visitors, <em>{(bestDay.avg / dailyAvg).toFixed(1)}×</em> the daily average{s.leads ? <>, and {bestDay.leads} of {s.leads} leads</> : null}.</> : "Not enough days to compare weekdays."}</h4>
          <div className={w.week}>
            {week.map((d) => (
              <div key={d.name}>
                <em>{d.leads}</em>
                <span className={d === bestDay ? w.hi : undefined} style={{ height: Math.round((d.avg / weekMax) * 78) }} />
                <small>{d.name}</small>
              </div>
            ))}
          </div>
          <p className={w.note}>Average visitors per weekday; teal number = leads that weekday.</p>
        </div>
        <div>
          <span className={w.kicker}>Content</span>
          <h4>{feature ? <>The {cleanTitle(feature.title)} page drew <em>{fmt(feature.pageViews)}</em> views{home && featureRank === 1 ? ", second only to the home page" : ""}.</> : "No page views recorded in this range."}</h4>
          <div className={w.pageBars}>
            {pagesByViews.slice(0, 4).map((pg) => (
              <div key={`${pg.path}:${pg.title}`} className={pg === feature ? w.featured : undefined}>
                <b>{cleanTitle(pg.title)}</b><span>{fmt(pg.pageViews)}{pg.averageEngagementSeconds ? ` · ${secs(pg.averageEngagementSeconds)} read` : ""}</span>
                <i><em style={{ width: `${(pg.pageViews / pageMax) * 100}%` }} /></i>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={w.strip} aria-label="More numbers">
        <div><span className={w.kicker}>Page views</span><b>{fmt(s.pageViews)}</b><p><Delta current={s.pageViews} previous={p.pageViews} /> · {s.viewsPerSession.toFixed(1)} per visit</p>
          <svg viewBox="0 0 100 30" preserveAspectRatio="none"><path d={sparkPath(trend.map((t) => t.pageViews))} className={w.spark} vectorEffect="non-scaling-stroke" /></svg></div>
        <div><span className={w.kicker}>Time engaged</span><b>{secs(s.averageEngagementSeconds)}</b><p><Delta current={s.averageEngagementSeconds} previous={p.averageEngagementSeconds} /> · {secs(p.averageEngagementSeconds)} before (sand bar)</p>
          <div className={w.compare}><i style={{ width: "100%" }} /><i style={{ width: `${Math.min(100, (p.averageEngagementSeconds / Math.max(1, s.averageEngagementSeconds)) * 100)}%` }} /></div></div>
        <div><span className={w.kicker}>First-time visitors</span><b>{s.activeUsers ? pct(s.newUsers / s.activeUsers, 0) : "—"}</b><p>{fmt(s.newUsers)} of {fmt(s.activeUsers)} people · line = visitors a day</p>
          <svg viewBox="0 0 100 30" preserveAspectRatio="none"><path d={sparkPath(trend.map((t) => t.activeUsers))} className={w.spark} vectorEffect="non-scaling-stroke" /></svg></div>
        <div><span className={w.kicker}>Phone vs computer</span><b>{Math.round(((mobile?.sessions ?? 0) / deviceTotal) * 100)} <small>/</small> {Math.round(((desktop?.sessions ?? 0) / deviceTotal) * 100)}</b><p>{fmt(mobile?.sessions ?? 0)} mobile · {fmt(desktop?.sessions ?? 0)} desktop</p>
          <div className={w.split}><i style={{ flex: mobile?.sessions ?? 0 }} /><i style={{ flex: desktop?.sessions ?? 0 }} /></div></div>
      </section>

      <div className={w.detailsHead}>
        <div><p className={w.eyebrow}>Details · this range</p><h2 className={w.midTitle}>Every page and <em>source</em></h2></div>
      </div>

      <section className={`${w.card} ${w.table}`} aria-labelledby="wa-pages">
        <div className={w.tableHead}>
          <h3 id="wa-pages">Pages</h3>
          <div className={w.seg} role="tablist" aria-label="Sort pages">
            {([["views", "Most viewed"], ["time", "Longest read"], ["people", "Most people"]] as const).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={pageSort === key} onClick={() => { setPageSort(key); setPagesPage(1); }}>{label}</button>
            ))}
          </div>
        </div>
        <div className={`${w.th} ${w.pgCols}`}><span>#</span><span>Page</span><span>Views</span><span className={w.r}>People</span><span className={w.r}>Views each</span><span className={w.r}>Time on page</span></div>
        {visiblePages.map((pg, i) => (
          <div key={`${pg.hostName}:${pg.path}:${pg.title}`} className={`${w.tr} ${w.pgCols}`}>
            <span className={w.rank}>{firstRow + i + 1}</span>
            <span className={w.name}><b>{cleanTitle(pg.title)}</b><small>{pg.hostName}{pg.path}</small></span>
            <span className={w.vbar}><b>{fmt(pg.pageViews)}</b><i><em style={{ width: `${(pg.pageViews / pageMax) * 100}%` }} /></i></span>
            <span className={w.r}>{fmt(pg.activeUsers)}</span>
            <span className={w.r}>{pg.activeUsers ? (pg.pageViews / pg.activeUsers).toFixed(1) : "—"}</span>
            <span className={`${w.r} ${w.strong}`}>{secs(pg.averageEngagementSeconds)}</span>
          </div>
        ))}
        {!snapshot.pages.length ? <p className={w.empty}>No pages recorded in this range.</p> : null}
        {pageCount > 1 ? (
          <nav className={w.pager} aria-label="Pages table pagination">
            <span className={w.muted}>{fmt(firstRow + 1)}–{fmt(firstRow + visiblePages.length)} of {fmt(sortedPages.length)} pages</span>
            <div>
              <button type="button" onClick={() => setPagesPage(currentPage - 1)} disabled={currentPage === 1} aria-label="Previous page"><ChevronLeft size={15} aria-hidden="true" /></button>
              {Array.from({ length: pageCount }, (_, index) => index + 1)
                .filter((n) => pageCount <= 7 || n === 1 || n === pageCount || Math.abs(n - currentPage) <= 1)
                .map((n, index, list) => (
                  <span key={n} className={w.pagerGroup}>
                    {index > 0 && n - list[index - 1] > 1 ? <span className={w.pagerGap} aria-hidden="true">…</span> : null}
                    <button type="button" onClick={() => setPagesPage(n)} aria-current={n === currentPage ? "page" : undefined} aria-label={`Page ${n}`}>{n}</button>
                  </span>
                ))}
              <button type="button" onClick={() => setPagesPage(currentPage + 1)} disabled={currentPage === pageCount} aria-label="Next page"><ChevronRight size={15} aria-hidden="true" /></button>
            </div>
          </nav>
        ) : null}
      </section>

      <section className={`${w.card} ${w.table}`} aria-labelledby="wa-sources">
        <div className={w.tableHead}><h3 id="wa-sources">Traffic sources</h3><span className={w.muted}>{snapshot.sources.length} biggest · {fmt(s.sessions)} visits in total</span></div>
        <div className={`${w.th} ${w.srCols}`}><span>Source</span><span>Channel</span><span>Visits</span><span className={w.r}>People</span><span className={w.r}>Engaged</span><span className={w.r}>Leads</span><span className={w.r}>Lead rate</span></div>
        {snapshot.sources.map((src) => (
          <div key={`${src.sourceMedium}:${src.campaign}:${src.channel}`} className={`${w.tr} ${w.srCols}`}>
            <span className={w.name}><b>{src.sourceMedium}</b>{src.campaign && !src.campaign.startsWith("(") ? <small>campaign: {src.campaign}</small> : null}</span>
            <span className={w.channel}><i style={{ background: channelColor(src.channel) }} />{src.channel}</span>
            <span className={w.vbar}><b>{fmt(src.sessions)}</b><i><em style={{ width: `${(src.sessions / sourceMax) * 100}%` }} /></i></span>
            <span className={w.r}>{fmt(src.activeUsers)}</span>
            <span className={w.r}>{pct(src.engagementRate, 0)}</span>
            <span className={`${w.r} ${src.leads ? w.okText : ""}`}>{fmt(src.leads)}</span>
            <span className={w.r}>{src.leads ? pct(src.leadRate) : "—"}</span>
          </div>
        ))}
        {!snapshot.sources.length ? <p className={w.empty}>No sources recorded in this range.</p> : null}
      </section>

      <div className={w.twoUp}>
        <section className={`${w.card} ${w.table}`} aria-labelledby="wa-campaigns">
          <div className={w.tableHead}><h3 id="wa-campaigns">Campaigns</h3><span className={w.muted}>visits with a campaign tag</span></div>
          <div className={`${w.th} ${w.cpCols}`}><span>Campaign</span><span>Visits</span><span className={w.r}>Engaged</span><span className={w.r}>Leads</span></div>
          {campaigns.map((c) => (
            <div key={`${c.sourceMedium}:${c.campaign}`} className={`${w.tr} ${w.cpCols}`}>
              <span className={w.name}><b>{c.campaign}</b><small>{c.sourceMedium}</small></span>
              <span className={w.vbar}><b>{fmt(c.sessions)}</b><i><em className={w.steel} style={{ width: `${(c.sessions / campaignMax) * 100}%` }} /></i></span>
              <span className={w.r}>{pct(c.engagementRate, 0)}</span>
              <span className={`${w.r} ${c.leads ? w.okText : ""}`}>{fmt(c.leads)}</span>
            </div>
          ))}
          {!campaigns.length ? <p className={w.empty}>No tagged campaigns in this range.</p> : null}
        </section>
        <section className={`${w.card} ${w.table}`} aria-labelledby="wa-devices">
          <div className={w.tableHead}><h3 id="wa-devices">Devices</h3><span className={w.muted}>visits and people</span></div>
          <div className={`${w.th} ${w.dvCols}`}><span>Device</span><span>Visits</span><span className={w.r}>People</span><span className={w.r}>Share</span></div>
          {snapshot.devices.map((d, i) => (
            <div key={d.device} className={`${w.tr} ${w.dvCols}`}>
              <span className={w.channel}><i style={{ background: ["#9a7428", "#2f8f88", "#3f6f8e"][i] ?? "#d9cdb5" }} /><b className={w.cap}>{d.device}</b></span>
              <span className={w.vbar}><b>{fmt(d.sessions)}</b><i><em style={{ width: `${(d.sessions / Math.max(1, snapshot.devices[0]?.sessions ?? 1)) * 100}%` }} /></i></span>
              <span className={w.r}>{fmt(d.activeUsers)}</span>
              <span className={`${w.r} ${w.strong}`}>{pct(d.share, 0)}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
