"use client";

import Link from "next/link";
import { useCallback, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, CheckCircle2, DollarSign, Eye, Gift, Mail, MessageSquare, RefreshCw, Sparkles, UserPlus, Users, Undo2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Toast } from "@/components/ui/Toast";
import { useAuth } from "@/contexts/AuthContext";
import { CampaignHead, CampaignTabs, campaignHead as h } from "@/components/campaigns/workspace/CampaignHead";
import CampaignLeadModal from "@/components/campaigns/workspace/CampaignLeadModal";
import { useQuietRefresh } from "@/components/campaigns/workspace/useQuietRefresh";
import {
  Avatar, ClearFilters, EmptyState, FilterSelect, RowMenu, SearchField, TablePagination, Tag,
  workspace as s,
} from "@/components/campaigns/workspace/parts";
import { formatCampaignDate } from "@/lib/campaigns/campaign-date";
import { paginate, relativeTime } from "@/lib/campaigns/paginate";
import { XMAS_DAY_TITLES, xmasDayFromCode } from "@/lib/campaigns/december";
import { buildXmasList, canEmail, canText, daysReceived, type ListMember, type RequestState } from "@/lib/xmas/campaign";
import type { XmasListWorkspace } from "@/lib/xmas/server";
import type { Lead } from "@/lib/leads/map-lead";

type TabKey = "overview" | "subscribers" | "requests";
const TABS: TabKey[] = ["overview", "subscribers", "requests"];
const n = (value: number) => value.toLocaleString("en-US");
const usd = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value % 1 ? 2 : 0 });
const shortDate = (iso: string) => new Date(`${iso}T12:00:00-05:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" });
const optIns = (m: ListMember) => [canEmail(m) ? "Email" : "", canText(m) ? "Text" : ""].filter(Boolean).join(" + ") || "None";

const subscribeClock = (cb: () => void) => { const t = window.setInterval(cb, 30_000); return () => window.clearInterval(t); };
const clock = () => Math.floor(Date.now() / 30_000) * 30_000;
function useNow() { return useSyncExternalStore(subscribeClock, clock, () => 0); }

export default function XmasListCampaign({ initial, initialError }: { initial: XmasListWorkspace | null; initialError: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useNow();
  const tabParam = params.get("tab") as TabKey | null;
  const tab: TabKey = tabParam && TABS.includes(tabParam) ? tabParam : "overview";
  const [data, setData] = useState(initial);
  const [error, setError] = useState(initialError);
  const [refreshing, setRefreshing] = useState(false);
  const [lead, setLead] = useState<Lead | null>(null);
  const setTab = (key: TabKey) => router.replace(`${pathname}?tab=${key}`, { scroll: false });

  async function refresh() {
    setRefreshing(true);
    try {
      const response = await fetch("/api/xmas/list?refresh=1", { cache: "no-store" });
      const body = await response.json() as XmasListWorkspace & { error?: string };
      if (!response.ok || body.error) throw new Error(body.error);
      setData(body);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "Couldn't refresh. Showing the last loaded data.");
    } finally {
      setRefreshing(false);
    }
  }

  const takeFresh = useCallback((fresh: XmasListWorkspace) => { setData(fresh); setError(""); }, []);
  useQuietRefresh(data, "/api/xmas/list", takeFresh);

  // A status change in the lead modal updates the row and the request counts at once.
  const applyUpdate = useCallback((updated: Lead) => {
    setLead((current) => (current && current.id === updated.id ? updated : current));
    setData((current) => {
      if (!current) return current;
      const rebuilt = buildXmasList(current.members, current.requests.map((l) => (l.id === updated.id ? updated : l)), new Date(current.generatedAt), current.requestState);
      return { ...rebuilt, status: current.status, generatedAt: current.generatedAt };
    });
  }, []);

  if (!data) {
    return (
      <div className={s.panel}>
        <EmptyState icon={<Gift size={22} />} title="Christmas list data didn't load" text={error || "Airtable didn't answer in time. Try again in a moment."} />
        <div className="flex justify-center pb-10"><button type="button" className={s.btn} onClick={() => void refresh()}><RefreshCw size={15} /> Try again</button></div>
      </div>
    );
  }

  const m = data.metrics;
  const nowMs = now || Date.parse(data.generatedAt);
  const today = data.today ? data.days[data.today - 1] : null;
  const note = today
    ? <>Today is Day {today.day}: <b>{today.title}</b>. The daily email and text go out at 9 AM ET.</>
    : data.status === "Scheduled" ? <>Day 1 opens Mon Dec 14 at 12:00 AM ET.</> : <>All twelve days are done.</>;

  return (
    <div className={h.page}>
      <CampaignHead
        eyebrow="Seasonal · Transactional · Christmas list · Email and text"
        title="12 Days Christmas List"
        status={data.status}
        description="People who joined Harmony's Christmas list on the website calendar, the popup or at Lyra. Each day from Dec 14 to 25 they get that day's gift by email and/or text, and anyone who requests a gift gets a confirmation."
        note={note}
        actions={<>
          <button type="button" className={h.ghost} onClick={() => void refresh()} disabled={refreshing}><RefreshCw size={14} className={refreshing ? "animate-spin" : ""} aria-hidden="true" /> Refresh</button>
          <button type="button" className={h.primary} onClick={() => setTab("requests")}>View requests <ArrowUpRight size={14} aria-hidden="true" /></button>
        </>}
        cells={[
          { label: "Subscribers", value: m.members, sub: `${n(m.reachable)} can be reached` },
          { label: "Email opt-ins", value: m.emailOptIns, sub: `${n(m.smsOptIns)} by text · ${n(m.unsubscribed)} unsubscribed` },
          { label: today ? `Day ${today.day} sent` : "Days sent", value: today ? m.todaySent : `${m.daysSent} of 12`, sub: today ? `of ${n(m.reachable)} subscribers` : `${n(m.messages)} daily messages` },
          { label: "Gift requests", value: m.requests, sub: `${n(m.contacted)} contacted · ${n(m.booked)} booked` },
          { label: "Purchased", value: m.purchased, sub: m.purchased ? `${usd(m.revenue)} in Christmas sales` : "Hayden marks each sale", tone: m.purchased ? "ok" : undefined },
        ]}
      />
      {error ? <p className={h.alert} role="alert">{error}</p> : null}

      <CampaignTabs label="Christmas list sections" active={tab} onChange={setTab} tabs={[
        { key: "overview", label: "Overview" },
        { key: "subscribers", label: "Subscribers", count: m.members },
        { key: "requests", label: "Requests", count: m.requests },
      ]} />

      <div className={h.body}>
        {tab === "overview" && <Overview data={data} nowMs={nowMs} onOpen={setLead} onTab={setTab} />}
        {tab === "subscribers" && <Subscribers members={data.members} />}
        {tab === "requests" && <Requests requests={data.requests} state={data.requestState} onOpen={setLead} onChanged={() => void refresh()} />}
      </div>

      <CampaignLeadModal lead={lead} onClose={() => setLead(null)} onUpdated={applyUpdate} />
    </div>
  );
}

function Bar({ label, value, total, icon }: { label: string; value: number; total: number; icon: React.ReactNode }) {
  const width = total ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <li className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="inline-flex items-center gap-2 font-semibold text-[var(--text-primary)]">{icon}{label}</span>
        <span className="tabular-nums text-[var(--text-secondary)]"><b className="text-[var(--text-primary)]">{n(value)}</b> · {total ? `${width}%` : "—"}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--border-subtle,rgba(0,0,0,.06))]" role="presentation">
        <div className="h-full rounded-full bg-[#3F6B4F]" style={{ width: `${width}%` }} />
      </div>
    </li>
  );
}

const DAY_TONE = { done: "success", today: "gold", upcoming: "muted" } as const;
const DAY_LABEL = { done: "Sent", today: "Today", upcoming: "Upcoming" } as const;

function Overview({ data, nowMs, onOpen, onTab }: { data: XmasListWorkspace; nowMs: number; onOpen: (l: Lead) => void; onTab: (t: TabKey) => void }) {
  const m = data.metrics;
  const recent = data.requests.slice(0, 6);
  return (
    <div className="space-y-5">
      <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="xl-days">
        <h2 id="xl-days" className={s.panelTitle}>The twelve days</h2>
        <p className={s.panelText}>Subscribers each day&apos;s gift went to, and the requests it brought in.</p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {data.days.map((day) => (
            <li key={day.day} className="rounded-2xl border border-[var(--border-subtle)] p-3.5" style={day.state === "today" ? { borderColor: "#3F6B4F", boxShadow: "0 0 0 1px #3F6B4F inset" } : undefined}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-[.14em] text-[var(--text-muted)]">Day {day.day} · {shortDate(day.date)}</span>
                <Tag tone={DAY_TONE[day.state]}>{DAY_LABEL[day.state]}</Tag>
              </div>
              <p className="mt-1.5 truncate text-sm font-semibold text-[var(--text-primary)]" title={day.title}>{day.title}</p>
              <p className="mt-1 text-xs tabular-nums text-[var(--text-secondary)]">{day.state === "upcoming" ? "Not sent yet" : `Sent to ${n(day.sent)}`} · {n(day.requests)} {day.requests === 1 ? "request" : "requests"}{day.booked ? ` · ${n(day.booked)} booked` : ""}</p>
            </li>
          ))}
        </ol>
      </section>
      <div className="grid gap-5 lg:grid-cols-3">
        <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="xl-src">
          <h2 id="xl-src" className={s.panelTitle}>Where they joined</h2>
          <p className={s.panelText}>The Source on each Christmas list row.</p>
          <ul className="mt-4 space-y-4">
            {data.sources.length ? data.sources.map((src) => <Bar key={src.source} label={src.source} value={src.count} total={m.members} icon={<Users size={15} aria-hidden="true" />} />)
              : <li className={s.panelText}>Nobody has joined yet.</li>}
          </ul>
        </section>
        <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="xl-optins">
          <h2 id="xl-optins" className={s.panelTitle}>Opt-ins</h2>
          <p className={s.panelText}>Unsubscribed channels are not counted.</p>
          <ul className="mt-4 space-y-4">
            <Bar label="Email" value={m.emailOptIns} total={m.members} icon={<Mail size={15} aria-hidden="true" />} />
            <Bar label="Text" value={m.smsOptIns} total={m.members} icon={<MessageSquare size={15} aria-hidden="true" />} />
          </ul>
        </section>
        <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="xl-follow">
          <h2 id="xl-follow" className={s.panelTitle}>Request follow-up</h2>
          <p className={s.panelText}>From each request&apos;s Status in Leads.</p>
          <ul className="mt-4 space-y-4">
            <Bar label="Contacted" value={m.contacted} total={m.requests} icon={<MessageSquare size={15} aria-hidden="true" />} />
            <Bar label="Booked" value={m.booked} total={m.requests} icon={<Sparkles size={15} aria-hidden="true" />} />
            <Bar label="Purchased" value={m.purchased} total={m.requests} icon={<CheckCircle2 size={15} aria-hidden="true" />} />
            <Bar label="Added to the list" value={m.requestersOnList} total={m.requests} icon={<UserPlus size={15} aria-hidden="true" />} />
          </ul>
        </section>
      </div>
      <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="xl-recent">
        <div className={s.panelHead}>
          <h2 id="xl-recent" className={s.panelTitle}>Latest gift requests</h2>
          <button type="button" className={s.btn} onClick={() => onTab("requests")}>All requests</button>
        </div>
        {recent.length ? (
          <ul className={s.feed}>
            {recent.map((l) => {
              const day = xmasDayFromCode(l.offerCode);
              return (
                <li key={l.id}>
                  <button type="button" className={`${s.feedItem} w-full text-left`} onClick={() => onOpen(l)}>
                    <span className={s.feedIcon}><Gift size={15} /></span>
                    <span className="min-w-0"><span className={`${s.feedTitle} block`}>{l.name || "Guest (no name)"}</span><span className={`${s.feedText} block`}>{day ? `Day ${day}: ${XMAS_DAY_TITLES[day]}` : l.offerCode} · {l.status || "New"}</span></span>
                    <span className={s.feedTime}>{relativeTime(l.createdAt, nowMs)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={<Gift size={20} />} title="No requests yet" text="When someone requests a day's gift on /christmas, it appears here and in Leads." />}
      </section>
    </div>
  );
}

function Subscribers({ members }: { members: ListMember[] }) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const sources = useMemo(() => [...new Set(members.map((m) => m.source).filter(Boolean))].sort(), [members]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((m) => (source === "all" || m.source === source) && (!q || `${m.name} ${m.email} ${m.phone}`.toLowerCase().includes(q)));
  }, [members, query, source]);
  const view = paginate(filtered, page, size);

  return (
    <section className={`${s.panel} overflow-hidden`} aria-label="Christmas list subscribers">
      <div className={s.toolbar}>
        <div className={s.toolbarRow} style={{ "--filters": 1 } as CSSProperties}>
          <SearchField value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder="Search name, email or phone" />
          <FilterSelect label="Joined from" value={source} onChange={(v) => { setSource(v); setPage(1); }} options={[{ value: "all", label: "Any source" }, ...sources.map((x) => ({ value: x, label: x }))]} />
        </div>
        <div className={s.toolbarMeta}>
          <span>{n(filtered.length)} of {n(members.length)} subscribers</span>
          {query || source !== "all" ? <ClearFilters onClear={() => { setQuery(""); setSource("all"); setPage(1); }} /> : null}
        </div>
      </div>
      {view.total ? (
        <>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <colgroup><col style={{ width: "32%" }} /><col style={{ width: "17%" }} /><col style={{ width: "15%" }} /><col style={{ width: "14%" }} /><col /></colgroup>
              <thead><tr><th>Subscriber</th><th>Joined from</th><th>Gets</th><th>Days received</th><th>Joined</th></tr></thead>
              <tbody>
                {view.rows.map((m) => (
                  <tr key={m.id}>
                    <td><div className={s.cellMain}><Avatar name={m.name} /><div className="min-w-0"><p className={s.cellName}>{m.name}</p><p className={s.cellSub}>{m.email || m.phone}</p></div></div></td>
                    <td>{m.source || "—"}</td>
                    <td>{m.unsubscribedEmail || m.unsubscribedSms ? <Tag tone="warning">{optIns(m)}</Tag> : optIns(m)}</td>
                    <td className={s.num}>{daysReceived(m).length} of 12</td>
                    <td className={s.num}>{formatCampaignDate(m.joinedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={s.cards}>
            {view.rows.map((m) => (
              <div key={m.id} className={s.card}>
                <div className="flex items-center justify-between gap-3"><div className={s.cellMain}><Avatar name={m.name} /><div className="min-w-0"><p className={s.cellName}>{m.name}</p><p className={s.cellSub}>{m.source || "—"} · {optIns(m)}</p></div></div><span className={s.cellSub}>{daysReceived(m).length}/12</span></div>
              </div>
            ))}
          </div>
          <TablePagination {...view} pageSize={size} noun="subscribers" onPage={setPage} onPageSize={(x) => { setSize(x); setPage(1); }} />
        </>
      ) : <EmptyState icon={<Users size={22} />} title={members.length ? "Nobody matches" : "No subscribers yet"} text={members.length ? "Try a different search or clear the filters." : "People who join on /christmas, the popup or at Lyra appear here."} />}
    </section>
  );
}

type Pending = { kind: "purchase" | "unpurchase" | "subscribe"; lead: Lead } | null;

function Requests({ requests, state, onOpen, onChanged }: { requests: Lead[]; state: Record<string, RequestState>; onOpen: (l: Lead) => void; onChanged: () => void }) {
  const { can } = useAuth();
  const canUpdate = can("update:leads");
  const [query, setQuery] = useState("");
  const [day, setDay] = useState("all");
  const [show, setShow] = useState("all");
  const [pending, setPending] = useState<Pending>(null);
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ variant: "success" | "danger"; message: string } | null>(null);
  const info = (l: Lead): RequestState => state[l.id] ?? { purchased: false, amount: null, purchasedAt: "", onList: false, canSubscribe: false };

  async function save() {
    if (!pending) return;
    const amountValue = Number(amount.replace(/[$,\s]/g, ""));
    if (pending.kind === "purchase" && (!amount.trim() || !Number.isFinite(amountValue) || amountValue < 0)) {
      setToast({ variant: "danger", message: "Enter the amount paid, in dollars." });
      return;
    }
    setSaving(true);
    try {
      const body = pending.kind === "subscribe" ? { action: "subscribe" }
        : { action: "purchase", purchased: pending.kind === "purchase", amount: amountValue };
      const response = await fetch(`/api/xmas/requests/${pending.lead.id}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok || data.error) throw new Error(data.error || "That didn't save. Try again.");
      const who = pending.lead.name || "this person";
      setToast({ variant: "success", message: pending.kind === "subscribe" ? `${who} is now on the Christmas list and gets the next daily gift.` : pending.kind === "purchase" ? `Marked ${who} purchased, ${usd(amountValue)}.` : `Purchase cleared for ${who}.` });
      setPending(null);
      setAmount("");
      onChanged();
    } catch (error) {
      setToast({ variant: "danger", message: error instanceof Error ? error.message : "That didn't save. Try again." });
    } finally {
      setSaving(false);
    }
  }
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return requests.filter((l) => {
      const st = state[l.id];
      return (day === "all" || String(xmasDayFromCode(l.offerCode)) === day)
        && (show === "all" || (show === "purchased" ? st?.purchased : show === "open" ? !st?.purchased : show === "listed" ? st?.onList : !st?.onList))
        && (!q || `${l.name} ${l.email} ${l.phone}`.toLowerCase().includes(q));
    });
  }, [requests, state, query, day, show]);
  const view = paginate(filtered, page, size);

  return (
    <section className={`${s.panel} overflow-hidden`} aria-label="12 Days gift requests">
      <div className={s.toolbar}>
        <div className={s.toolbarRow} style={{ "--filters": 2 } as CSSProperties}>
          <SearchField value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder="Search name, email or phone" />
          <FilterSelect label="Show" value={show} onChange={(v) => { setShow(v); setPage(1); }} options={[{ value: "all", label: "All requests" }, { value: "open", label: "Not purchased yet" }, { value: "purchased", label: "Purchased" }, { value: "listed", label: "On the list" }, { value: "unlisted", label: "Not on the list" }]} />
          <FilterSelect label="Day" value={day} onChange={(v) => { setDay(v); setPage(1); }} options={[{ value: "all", label: "Any day" }, ...Object.entries(XMAS_DAY_TITLES).map(([d, title]) => ({ value: d, label: `Day ${d}: ${title}` }))]} />
        </div>
        <div className={s.toolbarMeta}>
          <span>{n(filtered.length)} of {n(requests.length)} requests</span>
          {query || day !== "all" || show !== "all" ? <ClearFilters onClear={() => { setQuery(""); setDay("all"); setShow("all"); setPage(1); }} /> : null}
        </div>
      </div>
      {view.total ? (
        <>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <colgroup><col style={{ width: "24%" }} /><col style={{ width: "21%" }} /><col style={{ width: "10%" }} /><col style={{ width: "14%" }} /><col style={{ width: "15%" }} /><col /><col style={{ width: 64 }} /></colgroup>
              <thead><tr><th>Lead</th><th>Gift</th><th>Status</th><th>Purchased</th><th>Christmas list</th><th>Requested</th><th><span className={s.srOnly}>Actions</span></th></tr></thead>
              <tbody>
                {view.rows.map((l) => {
                  const d = xmasDayFromCode(l.offerCode);
                  return (
                    <tr key={l.id} onClick={() => onOpen(l)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen(l); }} aria-label={`Open ${l.name || "lead"}`}>
                      <td><div className={s.cellMain}><Avatar name={l.name || "Guest"} /><div className="min-w-0"><p className={s.cellName}>{l.name || "Guest (no name)"}</p><p className={s.cellSub}>{l.email || l.phone}</p></div></div></td>
                      <td className="truncate">{d ? `Day ${d}: ${XMAS_DAY_TITLES[d]}` : l.offerCode}</td>
                      <td>{l.status || "New"}</td>
                      <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        {info(l).purchased ? <Tag tone="success">{info(l).amount !== null ? usd(info(l).amount as number) : "Purchased"}</Tag>
                          : canUpdate ? <button type="button" className={s.btn} onClick={() => { setAmount(""); setPending({ kind: "purchase", lead: l }); }}><DollarSign size={14} aria-hidden="true" /> Mark purchased</button> : <span className={s.cellSub}>Not yet</span>}
                      </td>
                      <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        {info(l).onList ? <Tag tone="success">Subscriber</Tag>
                          : canUpdate && info(l).canSubscribe ? <button type="button" className={s.btn} onClick={() => setPending({ kind: "subscribe", lead: l })}><UserPlus size={14} aria-hidden="true" /> Add to list</button>
                          : <span className={s.cellSub} title="They did not agree to emails or texts on the request form.">{info(l).canSubscribe ? "Not on list" : "No consent"}</span>}
                      </td>
                      <td className={s.num}>{formatCampaignDate(l.createdAt)}</td>
                      <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        <RowMenu label={`Actions for ${l.name || "lead"}`}>{(close) => <>
                          <button type="button" role="menuitem" onClick={() => { close(); onOpen(l); }}><Eye size={15} /> View lead</button>
                          <Link role="menuitem" href={`/leads?lead=${l.id}`} onClick={close}><ArrowUpRight size={15} /> Open in Leads</Link>
                          {canUpdate && !info(l).purchased ? <button type="button" role="menuitem" onClick={() => { close(); setAmount(""); setPending({ kind: "purchase", lead: l }); }}><DollarSign size={15} /> Mark purchased</button> : null}
                          {canUpdate && info(l).purchased ? <button type="button" role="menuitem" onClick={() => { close(); setPending({ kind: "unpurchase", lead: l }); }}><Undo2 size={15} /> Clear purchase</button> : null}
                          {canUpdate && !info(l).onList && info(l).canSubscribe ? <button type="button" role="menuitem" onClick={() => { close(); setPending({ kind: "subscribe", lead: l }); }}><UserPlus size={15} /> Add to Christmas list</button> : null}
                        </>}</RowMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className={s.cards}>
            {view.rows.map((l) => {
              const d = xmasDayFromCode(l.offerCode);
              return (
                <button key={l.id} type="button" className={s.card} onClick={() => onOpen(l)}>
                  <div className="flex items-center justify-between gap-3"><div className={s.cellMain}><Avatar name={l.name || "Guest"} /><div className="min-w-0"><p className={s.cellName}>{l.name || "Guest (no name)"}</p><p className={s.cellSub}>{d ? `Day ${d}` : l.offerCode} · {formatCampaignDate(l.createdAt)} · {info(l).onList ? "On list" : "Not on list"}</p></div></div>{info(l).purchased ? <Tag tone="success">{info(l).amount !== null ? usd(info(l).amount as number) : "Purchased"}</Tag> : <span className={s.cellSub}>{l.status || "New"}</span>}</div>
                </button>
              );
            })}
          </div>
          <TablePagination {...view} pageSize={size} noun="requests" onPage={setPage} onPageSize={(x) => { setSize(x); setPage(1); }} />
        </>
      ) : <EmptyState icon={<Gift size={22} />} title={requests.length ? "No requests match" : "No requests yet"} text={requests.length ? "Try a different search or clear the filters." : "Gift requests from /christmas appear here as soon as they're submitted."} />}
      <ConfirmDialog
        open={!!pending}
        title={pending?.kind === "subscribe" ? "Add to the Christmas list?" : pending?.kind === "unpurchase" ? "Clear this purchase?" : "Mark this gift purchased"}
        description={pending ? (pending.kind === "subscribe"
          ? `${pending.lead.name || "This person"} agreed to ${[pending.lead.emailConsent && pending.lead.email ? "emails" : "", pending.lead.smsConsent && pending.lead.phone ? "texts" : ""].filter(Boolean).join(" and ")} on the request form. They'll get each remaining day's gift, starting with the next 9 AM ET send.`
          : pending.kind === "unpurchase" ? `${pending.lead.name || "This request"} goes back to not purchased, and the sale comes off the totals.`
          : `${pending.lead.name || "This person"} bought ${(() => { const d = xmasDayFromCode(pending.lead.offerCode); return d ? `Day ${d}: ${XMAS_DAY_TITLES[d]}` : "the gift"; })()}. Enter what they paid.`) : ""}
        confirmLabel={pending?.kind === "subscribe" ? "Add to list" : pending?.kind === "unpurchase" ? "Clear purchase" : "Save purchase"}
        destructive={pending?.kind === "unpurchase"}
        loading={saving}
        loadingLabel="Saving…"
        onConfirm={() => void save()}
        onCancel={() => { if (!saving) { setPending(null); setAmount(""); } }}
      >
        {pending?.kind === "purchase" ? (
          <label className="mt-3 block text-sm font-semibold text-[var(--text-primary)]">
            Amount paid
            <span className="mt-1.5 flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3">
              <span aria-hidden="true" className="text-[var(--text-muted)]">$</span>
              <input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} placeholder="199" className="h-11 w-full bg-transparent text-base outline-none" aria-label="Amount paid in dollars" />
            </span>
          </label>
        ) : null}
      </ConfirmDialog>
      {toast ? <Toast variant={toast.variant} message={toast.message} onClose={() => setToast(null)} /> : null}
    </section>
  );
}
