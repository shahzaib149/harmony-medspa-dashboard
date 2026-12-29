"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, CalendarClock, Gift, Loader2, RefreshCw, SearchX, Sparkles, Zap } from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import Link from "next/link";
import { Button, EmptyState, SearchField } from "@/components/ui/kit";
import h from "@/components/campaigns/workspace/campaign-head.module.css";
import CampaignCard, { FailedCampaignCard } from "@/components/campaigns/CampaignCard";
import CampaignSpotlight from "@/components/campaigns/CampaignSpotlight";
import c from "@/components/campaigns/campaigns.module.css";
import {
  blackFridayCard, giftCardCard, lyraCard, nourishCard, xmasBroadCard, xmasListCard, reactivationCard, reactivationStatus, registryCard, showSpotlight, statusCounts, type CampaignCardModel,
} from "@/lib/campaigns/card-model";
import { countdown, relativeTime } from "@/lib/campaigns/paginate";
import { BLACK_FRIDAY_NAME, BLACK_FRIDAY_PATH, SEND_STEPS, nextSend } from "@/lib/black-friday/campaign";
import { GIFT_BONUS_ENDS_AT, GIFT_BONUS_STARTS_AT, GIFT_CARDS_NAME } from "@/lib/gift-cards/campaign";
import { LYRA_NAME } from "@/lib/lyra/campaign";
import { NMG_NAME } from "@/lib/nourish/campaign";
import { XMAS_BROAD_NAME, XMAS_LIST_NAME } from "@/lib/xmas/campaign";
import { DEFAULT_CAMPAIGN_LABEL } from "@/lib/reactivation/model";
import { CAMPAIGNS } from "@/lib/campaigns/registry";
import type { CampaignsOverview } from "@/lib/campaigns/overview";

/** Registry campaigns + Black Friday + Gift Cards + Lyra + Nourish event + Christmas broad + Christmas list + Reactivation. */
export const TOTAL_CAMPAIGNS = CAMPAIGNS.length + 7;

const STATUS_ORDER = ["Active", "Scheduled", "Paused", "Idle", "Ended"];
const TYPES = [["All", "All types"], ["Automatic", "Automatic"], ["Manual Enrollment", "Manual"]] as const;

// Ticks every 30s so countdowns and "x ago" stay current; 0 during server render.
const subscribeClock = (cb: () => void) => { const t = window.setInterval(cb, 30_000); return () => window.clearInterval(t); };
const clock = () => Math.floor(Date.now() / 30_000) * 30_000;
function useNow() { return useSyncExternalStore(subscribeClock, clock, () => 0); }

/** Streaming fallback in the shape of the page. */
export function CampaignsSkeleton() {
  return (
    <div className={c.page} role="status" aria-label="Loading campaigns">
      <Skeleton className="h-[230px] rounded-[28px]" />
      <div className={c.kpis}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[126px] rounded-[20px]" />)}</div>
      <Skeleton className="h-[66px] rounded-[20px]" />
      <Skeleton className="h-[220px] rounded-[26px]" />
      <div className={c.grid}>{Array.from({ length: TOTAL_CAMPAIGNS - 1 }, (_, i) => <Skeleton key={i} className="h-[330px] rounded-[24px]" />)}</div>
    </div>
  );
}

type Item = { key: string; name: string; status: string; type: string; text: string; model: CampaignCardModel | null };

type LiveItem = { key: string; icon: ReactNode; accent: string; title: string; text: string };

/** "Live now": rotates through what is happening across the campaigns. */
function LiveNow({ items }: { items: LiveItem[] }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (items.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % items.length), 5000);
    return () => window.clearInterval(id);
  }, [items.length]);
  const item = items[index % Math.max(1, items.length)];
  if (!item) return null;
  return (
    <aside className={c.live} aria-label="Live now">
      <div className={c.liveHead}>
        <span className="inline-flex items-center"><span className={c.liveDot} aria-hidden="true" />Live now</span>
        <span className={c.liveDots}>
          {items.map((it, i) => <button key={it.key} type="button" aria-label={`Show ${it.title}`} aria-current={i === index % items.length ? "true" : undefined} onClick={() => setIndex(i)} />)}
        </span>
      </div>
      <div key={item.key} className={c.liveItem} aria-live="polite" style={{ "--accent": item.accent } as CSSProperties}>
        <span className={c.liveIcon}>{item.icon}</span>
        <div className="min-w-0"><p className={c.liveTitle}>{item.title}</p><p className={c.liveText}>{item.text}</p></div>
      </div>
    </aside>
  );
}

export default function CampaignsClient({ initial }: { initial: CampaignsOverview }) {
  const [data, setData] = useState(initial);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All");
  const [type, setType] = useState("All");
  const clockNow = useNow();
  const now = clockNow || Date.parse(data.generatedAt);

  async function refresh() {
    setRefreshing(true);
    try {
      const response = await fetch("/api/airtable/campaigns?refresh=1", { cache: "no-store" });
      if (response.ok) setData(await response.json() as CampaignsOverview);
    } finally {
      setRefreshing(false);
    }
  }

  // Fixed order: lead automations, then the seasonal campaigns, then patient reactivation.
  const items: Item[] = useMemo(() => {
    const registry: Item[] = data.campaigns
      ? data.campaigns.map((s) => ({ key: s.slug, name: s.name, status: s.status, type: s.type, text: s.description, model: registryCard(s) }))
      : CAMPAIGNS.map((s) => ({ key: s.slug, name: s.name, status: s.status, type: s.type, text: s.description, model: null }));
    const bf = data.blackFriday ? blackFridayCard(data.blackFriday) : null;
    const gift = data.giftCards ? giftCardCard(data.giftCards) : null;
    const lyra = data.lyra ? lyraCard(data.lyra) : null;
    const nourish = data.nourish ? nourishCard(data.nourish) : null;
    const xmasBroad = data.xmasBroad ? xmasBroadCard(data.xmasBroad) : null;
    const xmasList = data.xmasList ? xmasListCard(data.xmasList) : null;
    const reactivationOk = data.reactivation || !data.failed.includes("reactivation");
    return [
      ...registry,
      { key: "black-friday", name: BLACK_FRIDAY_NAME, status: data.blackFriday?.status ?? "Active", type: "Automatic", text: bf?.description ?? "", model: bf },
      { key: "gift-cards", name: GIFT_CARDS_NAME, status: data.giftCards?.status ?? "Active", type: "Automatic", text: gift?.description ?? "", model: gift },
      { key: "lyra", name: LYRA_NAME, status: data.lyra?.status ?? "Active", type: "Automatic", text: lyra?.description ?? "", model: lyra },
      { key: "nourish-move-glow", name: NMG_NAME, status: data.nourish?.status ?? "Active", type: "Automatic", text: nourish?.description ?? "", model: nourish },
      { key: "christmas-broad", name: XMAS_BROAD_NAME, status: data.xmasBroad?.status ?? "Active", type: "Automatic", text: xmasBroad?.description ?? "", model: xmasBroad },
      { key: "christmas-list", name: XMAS_LIST_NAME, status: data.xmasList?.status ?? "Active", type: "Automatic", text: xmasList?.description ?? "", model: xmasList },
      { key: "reactivation", name: DEFAULT_CAMPAIGN_LABEL, status: reactivationStatus(data.reactivation), type: "Manual Enrollment", text: "", model: reactivationOk ? reactivationCard(data.reactivation) : null },
    ];
  }, [data]);

  const matches = (item: Item, ignoreStatus = false) =>
    (ignoreStatus || status === "All" || item.status === status) && (type === "All" || item.type === type)
    && `${item.name} ${item.text}`.toLowerCase().includes(query.trim().toLowerCase());
  const spotlight = showSpotlight(data.blackFriday) && data.blackFriday ? data.blackFriday : null;
  const visible = items.filter((item) => matches(item));
  const spotlightVisible = !!spotlight && visible.some((item) => item.key === "black-friday");
  // Active first, then the other statuses (STATUS_ORDER); featured cards lead their status. Sort is stable.
  const rank = (item: Item) => {
    const index = STATUS_ORDER.indexOf(item.status);
    return (index === -1 ? STATUS_ORDER.length : index) * 2 + (item.model?.featured ? 0 : 1);
  };
  const gridItems = visible.filter((item) => !(spotlight && item.key === "black-friday")).sort((a, b) => rank(a) - rank(b));
  const counts = statusCounts(items.filter((item) => matches(item, true)).map((item) => item.status));
  // Statuses with campaigns, plus the selected one so it never vanishes mid-search.
  const statusPills = ["All", ...STATUS_ORDER.filter((s) => counts[s] || s === status)];

  const registry = data.campaigns ?? [];
  const running = items.filter((item) => item.status === "Active").length;
  const kpis = [
    { label: "Campaigns running", value: running, hint: `of ${TOTAL_CAMPAIGNS} campaigns` },
    { label: "People in campaigns", value: registry.reduce((t, s) => t + s.totalLeads, 0) + (data.reactivation?.metrics.total ?? 0) + (data.blackFriday?.metrics.contacts ?? 0) + (data.giftCards?.metrics.requests ?? 0) + (data.lyra?.metrics.leads ?? 0) + (data.nourish?.metrics.registrations ?? 0) + (data.xmasList?.metrics.members ?? 0), hint: "leads, patients, list members and Black Friday contacts" },
    { label: "Messages sent", value: registry.reduce((t, s) => t + s.messagesSent, 0) + (data.reactivation?.metrics.email ?? 0) + (data.blackFriday?.metrics.messagesSent ?? 0) + (data.giftCards?.metrics.confirmations ?? 0) + (data.lyra?.metrics.messages ?? 0) + (data.nourish?.metrics.messages ?? 0) + (data.xmasBroad ? data.xmasBroad.metrics.textsSent + data.xmasBroad.metrics.emailsSent : 0) + (data.xmasList?.metrics.messages ?? 0), hint: "emails and texts, all campaigns" },
    { label: "In progress now", value: registry.reduce((t, s) => t + s.activeLeads, 0) + (data.reactivation?.metrics.active ?? 0) + (data.giftCards?.metrics.open ?? 0), hint: "mid-sequence or awaiting follow-up" },
  ];

  const next = data.blackFriday ? nextSend(data.blackFriday.steps, new Date(now)) : null;
  const latest = items.map((item) => item.model).filter((m): m is CampaignCardModel => !!m && !!m.lastActivity)
    .sort((a, b) => Date.parse(b.lastActivity) - Date.parse(a.lastActivity))[0];
  const bonus = now < Date.parse(GIFT_BONUS_STARTS_AT) ? "upcoming" : now < Date.parse(GIFT_BONUS_ENDS_AT) ? "live" : "ended";
  const live: LiveItem[] = [
    ...(next ? [{ key: "bf", icon: <CalendarClock size={19} />, accent: "#b9786a", title: `Black Friday · ${SEND_STEPS.find((s) => s.id === next.step.id)?.label}`, text: `Next send ${countdown(Date.parse(next.at), now)}, to ${next.step.remaining.toLocaleString("en-US")} people` }] : []),
    ...(data.blackFriday ? [{ key: "reach", icon: <Sparkles size={19} />, accent: "#c9a84c", title: `${data.blackFriday.metrics.reached.toLocaleString("en-US")} people reached`, text: `${data.blackFriday.metrics.messagesSent.toLocaleString("en-US")} Black Friday emails and texts so far` }] : []),
    ...(bonus !== "ended" ? [{ key: "gift", icon: <Gift size={19} />, accent: "#c8a46a", title: bonus === "live" ? "Gift card bonus is live" : "Gift card bonus starts Nov 27", text: bonus === "live" ? `10% back on $100+ · ends ${countdown(Date.parse(GIFT_BONUS_ENDS_AT), now)}` : `10% back on $100+ · ${countdown(Date.parse(GIFT_BONUS_STARTS_AT), now)}` }] : []),
    ...(data.xmasList?.today ? [{ key: "xmas-day", icon: <Gift size={19} />, accent: "#3f6b4f", title: `12 Days · Day ${data.xmasList.today} is open`, text: `${data.xmasList.days[data.xmasList.today - 1].title} · sent to ${data.xmasList.metrics.todaySent.toLocaleString("en-US")} subscribers` }] : []),
    ...(data.xmasBroad?.next ? [{ key: "xmas-broad", icon: <CalendarClock size={19} />, accent: "#8c2f39", title: `Christmas broad send ${data.xmasBroad.next.n} of 3`, text: `${data.xmasBroad.next.label}, texts at 10 AM ET · ${countdown(Date.parse(data.xmasBroad.next.at), now)}` }] : []),
    ...(latest ? [{ key: "latest", icon: <Zap size={19} />, accent: latest.accent, title: `Latest: ${latest.name}`, text: `Last activity ${relativeTime(latest.lastActivity, now)}` }] : []),
  ];
  const filtering = Boolean(query) || status !== "All" || type !== "All";

  return (
    <div className={c.page}>
      <header className={h.head}>
        <div className="min-w-0">
          <p className={h.eyebrow}>Growth automations</p>
          <h1 id="campaigns-title" className={h.title}>
            <span>Campaign <em className={c.titleAccent}>command center</em></span>
            <span className={h.state} data-running={running ? "" : undefined}><i />{running} running</span>
          </h1>
          <p className={h.lead}>
            {next ? `Next Black Friday send (${SEND_STEPS.find((s) => s.id === next.step.id)?.label.toLowerCase()}) goes out ${countdown(Date.parse(next.at), now)}. ` : ""}Every lead, patient and message in one place.
          </p>
        </div>
        <div className={h.headActions}>
          {spotlight ? <Link href={BLACK_FRIDAY_PATH} className={h.primary}><Sparkles size={15} aria-hidden="true" /> Black Friday workspace <ArrowRight size={15} aria-hidden="true" /></Link> : null}
          <button type="button" className={h.ghost} onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </header>

      <section className={h.strip} data-cells="4" aria-label="Campaign totals">
        {kpis.map((kpi) => (
          <div key={kpi.label} className={h.cell}>
            <span className={h.kicker}>{kpi.label}</span>
            <strong className={h.big}>{kpi.value.toLocaleString("en-US")}</strong>
            <span className={h.sub}>{kpi.hint}</span>
          </div>
        ))}
      </section>

      <LiveNow items={live} />

      <div className={c.filterRow}>
        <nav className={`${h.tabs} ${c.statusTabs}`} aria-label="Filter by status">
          {statusPills.map((s) => (
            <button key={s} type="button" className={h.tab} aria-pressed={status === s} onClick={() => setStatus(s)}>
              {s}<small>{counts[s] ?? 0}</small>
            </button>
          ))}
        </nav>
        <div className={c.typeLinks} role="group" aria-label="Filter by type">
          {TYPES.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}>{label}</button>
          ))}
        </div>
        <div className={c.searchSlot}><SearchField label="Search campaigns" value={query} onChange={setQuery} /></div>
      </div>

      {spotlightVisible && spotlight ? <CampaignSpotlight data={spotlight} now={now} /> : null}

      {gridItems.length ? (
        <div className={c.grid}>
          {gridItems.map((item, i) => (
            <div key={item.key} className="min-w-0">
              {item.model
                ? <CampaignCard model={item.model} index={i + 5} now={now} />
                : <FailedCampaignCard name={item.name} index={i + 5} onRetry={() => void refresh()} retrying={refreshing} />}
            </div>
          ))}
        </div>
      ) : !spotlightVisible ? (
        <EmptyState
          icon={<SearchX size={24} />}
          title="No campaigns match"
          text="Try another search, or show every campaign."
          action={filtering ? <Button onClick={() => { setQuery(""); setStatus("All"); setType("All"); }}>Clear filters</Button> : null}
        />
      ) : null}
    </div>
  );
}
