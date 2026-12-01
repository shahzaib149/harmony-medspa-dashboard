"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { DailyPoint, SelectedEntity, WorkspaceSnapshot, WorkspaceTotals } from "../workspace-types";
import type { WorkspaceTab } from "./GoogleAdsWorkspace";
import a from "./ads.module.css";

const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value || 0);
const whole = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value || 0);
const pct = (value: number) => `${(value || 0).toFixed(2)}%`;
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function change(current?: number, previous?: number) {
  if (current === undefined || previous === undefined || !previous) return null;
  return ((current - previous) / previous) * 100;
}
function Delta({ value, neutral = false }: { value: number | null; neutral?: boolean }) {
  if (value === null || !Number.isFinite(value)) return null;
  return <span className={neutral ? a.flat : value > 0 ? a.up : a.down}>{value > 0 ? "▲" : "▼"} {Math.abs(Math.round(value))}%</span>;
}

/** "CS2 | Harmony Main | Sarasota" → code "CS2" and a readable name. */
function campaignLabel(name: string) {
  const match = name.match(/^(CS\d+)\s*\|\s*(.+)$/i);
  const rest = (match ? match[2] : name).split(/\s*\|\s*/).join(" · ");
  const code = match ? match[1].toUpperCase() : name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  return { code, name: rest };
}

const METRICS = [
  { key: "cost", label: "Spend", format: money },
  { key: "clicks", label: "Clicks", format: whole },
  { key: "conversions", label: "Conversions", format: whole },
] as const;

export default function AdsOverview({ snapshot, setTab, onOpen }: {
  snapshot: WorkspaceSnapshot;
  setTab: (tab: WorkspaceTab, status?: string) => void;
  onOpen: (entity: SelectedEntity) => void;
}) {
  const [metric, setMetric] = useState<(typeof METRICS)[number]["key"]>("cost");
  const totals = useMemo<WorkspaceTotals>(() => {
    if (snapshot.summary?.current) return snapshot.summary.current;
    const t = snapshot.campaigns.reduce((acc, c) => ({ cost: acc.cost + c.cost, impressions: acc.impressions + c.impressions, clicks: acc.clicks + c.clicks, conversions: acc.conversions + c.conversions, conversionValue: acc.conversionValue + c.conversionValue }), { cost: 0, impressions: 0, clicks: 0, conversions: 0, conversionValue: 0 });
    return { ...t, allConversions: t.conversions, ctrPct: t.impressions ? (t.clicks / t.impressions) * 100 : 0, avgCpc: t.clicks ? t.cost / t.clicks : 0, cpa: t.conversions ? t.cost / t.conversions : 0, conversionRatePct: t.clicks ? (t.conversions / t.clicks) * 100 : 0, roas: t.cost ? t.conversionValue / t.cost : 0 };
  }, [snapshot]);
  const prev = snapshot.summary?.previous;
  const valueKnown = snapshot.campaigns.some((c) => c.conversionValueAvailable !== false);

  const through = snapshot.sync?.dataThrough ?? null;
  const daily: Array<DailyPoint & { missing: boolean }> = (snapshot.daily ?? []).map((point) => ({ ...point, missing: Boolean(through && point.date > through) }));
  const active = METRICS.find((m) => m.key === metric) ?? METRICS[0];
  const peak = Math.max(1, ...daily.filter((d) => !d.missing).map((d) => d[metric]));
  const peakDay = daily.find((d) => !d.missing && d[metric] === peak);

  const ads = snapshot.ads;
  const has = (value: string | undefined, word: string) => (value || "").toUpperCase().includes(word);
  const pending = ads.filter((ad) => has(`${ad.reviewStatus} ${ad.primaryStatus}`, "REVIEW")).length;
  const disapproved = ads.filter((ad) => has(`${ad.approvalStatus} ${ad.primaryStatus}`, "DISAPPROV")).length;
  const pausedApproved = ads.filter((ad) => ad.status?.toUpperCase() === "PAUSED" && has(ad.approvalStatus, "APPROVED")).length;
  const running = ads.filter((ad) => ad.status?.toUpperCase() === "ENABLED").length;

  const campaigns = [...snapshot.campaigns].sort((x, y) => y.cost - x.cost);
  const spending = campaigns.filter((c) => c.cost > 0 || c.clicks > 0);
  const idle = campaigns.length - spending.length;
  const totalSpend = Math.max(totals.cost, 0.0001);
  const topSpend = Math.max(1, spending[0]?.cost ?? 1);
  const topGroups = [...snapshot.adGroups].sort((x, y) => y.cost - x.cost).slice(0, 5);
  const topAds = ads.filter((ad) => ad.status?.toUpperCase() === "ENABLED").sort((x, y) => y.clicks - x.clicks).slice(0, 5);

  return (
    <div className={a.overview}>
      <section className={a.funnel} aria-label="From impression to conversion">
        <div className={a.step}>
          <span className={a.kicker}>Seen</span>
          <b>{whole(totals.impressions)}</b>
          <small>impressions <Delta value={change(totals.impressions, prev?.impressions)} /></small>
          <i className={a.shape} style={{ width: "100%" }} />
        </div>
        <div className={a.step}>
          <span className={a.kicker}>Clicked</span>
          <b>{whole(totals.clicks)}</b>
          <span className={a.rate}>{pct(totals.ctrPct)} of seen</span>
          <small>{money(totals.avgCpc)} a click <Delta value={change(totals.clicks, prev?.clicks)} /></small>
          <i className={a.shape} style={{ width: "64%" }} />
        </div>
        <div className={a.step}>
          <span className={a.kicker}>Converted</span>
          <b>{whole(totals.conversions)}</b>
          <span className={a.rate}>{pct(totals.conversionRatePct)} of clicks</span>
          <small>{totals.conversions ? `${money(totals.cpa)} each` : "No conversions yet"} <Delta value={change(totals.conversions, prev?.conversions)} /></small>
          <i className={a.shape} style={{ width: "30%" }} />
        </div>
        <div className={a.step}>
          <span className={a.kicker}>Spent</span>
          <b>{money(totals.cost)}</b>
          {valueKnown ? <span className={a.rate}>{totals.roas.toFixed(2)}× return</span> : null}
          <small>{valueKnown ? `${money(totals.conversionValue)} value · ` : ""}<Delta value={change(totals.cost, prev?.cost)} neutral /> vs before</small>
          <i className={a.shape} data-tone="spend" style={{ width: "16%" }} />
        </div>
      </section>

      <div className={a.grid}>
        <section className={a.panel} aria-labelledby="ads-days-title">
          <div className={a.panelHead}>
            <h2 id="ads-days-title">Every day in the range</h2>
            <div className={a.metricTabs} role="radiogroup" aria-label="Chart metric">
              {METRICS.map((m) => (
                <button key={m.key} type="button" role="radio" aria-checked={metric === m.key} onClick={() => setMetric(m.key)}>{m.label}</button>
              ))}
            </div>
          </div>
          {daily.length ? (
            <>
              <div className={a.days} style={{ gridTemplateColumns: `repeat(${daily.length}, minmax(0, 1fr))` }}>
                {daily.map((point) => (
                  <span key={point.date} className={a.dayCol} data-missing={point.missing || undefined}
                    title={point.missing ? `${day(point.date)}: not imported yet` : `${day(point.date)}: ${active.format(point[metric])}${point.conversions ? ` · ${point.conversions} conversion${point.conversions === 1 ? "" : "s"}` : ""}`}>
                    {!point.missing ? <i style={{ height: `${Math.max(point[metric] ? 3 : 0, (point[metric] / peak) * 100)}%` }}>{point.conversions > 0 ? <em aria-hidden="true" /> : null}</i> : null}
                  </span>
                ))}
              </div>
              <div className={a.dayAxis} style={{ gridTemplateColumns: `repeat(${daily.length}, minmax(0, 1fr))` }} aria-hidden="true">
                {daily.map((point, i) => <span key={point.date}>{i === 0 || i === daily.length - 1 || i % 5 === 0 ? day(point.date) : ""}</span>)}
              </div>
              <div className={a.legend}>
                <span><i data-tone="bar" />{active.label} that day{peakDay ? ` · peak ${active.format(peak)} on ${day(peakDay.date)}` : ""}</span>
                <span><i data-tone="dot" />a day with a conversion</span>
                {daily.some((d) => d.missing) ? <span><i data-tone="missing" />Not imported yet</span> : null}
              </div>
            </>
          ) : <p className={a.empty}>No daily numbers for this range yet.</p>}
        </section>

        <section className={a.panel} aria-labelledby="ads-attention-title">
          <div className={a.panelHead}><h2 id="ads-attention-title">Needs a look</h2></div>
          <div className={a.attention}>
            <button type="button" onClick={() => setTab("workflow")}><i data-tone="warn" /><span>Waiting for Google review<small>Opens Publishing</small></span><b>{pending}</b></button>
            <button type="button" onClick={() => setTab("ads", "DISAPPROVED")}><i data-tone="bad" /><span>Disapproved<small>Policy attention</small></span><b>{disapproved}</b></button>
            <button type="button" onClick={() => setTab("ads", "PAUSED APPROVED")}><i data-tone="info" /><span>Approved, paused<small>Ready to switch on</small></span><b>{pausedApproved}</b></button>
            <button type="button" onClick={() => setTab("ads", "ENABLED")}><i data-tone="ok" /><span>Running ads<small>Enabled and serving</small></span><b>{running}</b></button>
          </div>
          <div className={a.counts}>
            {([["Campaigns", snapshot.campaigns.length, "campaigns"], ["Ad groups", snapshot.adGroups.length, "ad-groups"], ["Ads", snapshot.pagination?.total ?? ads.length, "ads"], ["Keywords", snapshot.keywords.length, "keywords"]] as const).map(([label, value, tab]) => (
              <button key={label} type="button" onClick={() => setTab(tab)}><b>{whole(value)}</b><small>{label}</small></button>
            ))}
          </div>
        </section>
      </div>

      <section aria-labelledby="ads-campaigns-title">
        <div className={a.sectionHead}>
          <h2 id="ads-campaigns-title">Campaigns</h2>
          <button type="button" className={a.textButton} onClick={() => setTab("campaigns")}>See all {campaigns.length} →</button>
        </div>
        {spending.length ? (
          <div className={a.rows}>
            <div className={a.rowHead} aria-hidden="true"><span /><span>Campaign</span><span>Spend</span><span>Clicks</span><span>Conv.</span><span>Cost / conv.</span><span /></div>
            {spending.map((c) => {
              const label = campaignLabel(c.campaignName);
              const on = c.campaignStatus?.toUpperCase() === "ENABLED";
              return (
                <button key={c.campaignId} type="button" className={a.row} onClick={() => onOpen({ kind: "campaign", value: c })} aria-label={`Open ${c.campaignName}`}>
                  <span className={a.code} aria-hidden="true">{label.code}</span>
                  <span className={a.who}><b>{label.name}</b><span className={a.state} data-on={on || undefined}><i />{on ? "Running" : c.campaignStatus ? c.campaignStatus.charAt(0) + c.campaignStatus.slice(1).toLowerCase() : "Unknown"}</span></span>
                  <span className={a.spend}><span><b>{money(c.cost)}</b><small>{Math.round((c.cost / totalSpend) * 100)}%</small></span><i><em style={{ width: `${(c.cost / topSpend) * 100}%` }} /></i></span>
                  <span className={a.num}>{whole(c.clicks)}<small>{pct(c.impressions ? (c.clicks / c.impressions) * 100 : 0)} CTR</small></span>
                  <span className={a.num}>{whole(c.conversions)}</span>
                  <span className={a.num}>{c.conversions ? money(c.cost / c.conversions) : "—"}</span>
                  <span className={a.arrow} aria-hidden="true"><ArrowUpRight size={15} /></span>
                </button>
              );
            })}
            {idle ? <p className={a.more}>+ {idle} campaign{idle === 1 ? "" : "s"} with no spend in this range</p> : null}
          </div>
        ) : <p className={a.empty}>No campaign spent anything in this range.</p>}
      </section>

      <div className={a.twoUp}>
        <section aria-labelledby="ads-groups-title">
          <div className={a.sectionHead}><h2 id="ads-groups-title">Top ad groups</h2><button type="button" className={a.textButton} onClick={() => setTab("ad-groups")}>All ad groups →</button></div>
          <ol className={a.ranked}>
            {topGroups.map((g, i) => (
              <li key={g.adGroupId}><button type="button" onClick={() => onOpen({ kind: "ad-group", value: g })}>
                <em>{i + 1}</em><span><b>{g.adGroupName}</b><small>{campaignLabel(g.campaignName).code} · {whole(g.clicks)} clicks{g.conversions ? ` · ${whole(g.conversions)} conv.` : ""}</small></span><strong>{money(g.cost)}</strong>
              </button></li>
            ))}
          </ol>
          {!topGroups.length ? <p className={a.empty}>No ad groups in this range.</p> : null}
        </section>
        <section aria-labelledby="ads-top-title">
          <div className={a.sectionHead}><h2 id="ads-top-title">Top ads</h2><button type="button" className={a.textButton} onClick={() => setTab("ads")}>All ads →</button></div>
          <ol className={a.ranked}>
            {topAds.map((ad, i) => (
              <li key={ad.adId}><button type="button" onClick={() => onOpen({ kind: "ad", value: ad })}>
                <em>{i + 1}</em><span><b>{ad.adName}</b><small>{campaignLabel(ad.campaignName).code} · {ad.adGroupName}{ad.approvalStatus ? ` · ${ad.approvalStatus.charAt(0) + ad.approvalStatus.slice(1).toLowerCase().replaceAll("_", " ")}` : ""}</small></span><strong>{whole(ad.clicks)} clicks</strong>
              </button></li>
            ))}
          </ol>
          {!topAds.length ? <p className={a.empty}>No running ads in this range.</p> : null}
        </section>
      </div>
    </div>
  );
}
