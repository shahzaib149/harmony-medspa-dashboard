"use client";

import Link from "next/link";
import { useCallback, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, CalendarCheck, Copy, Eye, Globe, Inbox, Leaf, Mail, MessageSquare, QrCode, RefreshCw, Ticket, Upload } from "lucide-react";
import EventbriteImport from "@/components/campaigns/EventbriteImport";
import { useAuth } from "@/contexts/AuthContext";
import CampaignConversationTable, { groupConversations, type Conversation } from "@/components/campaigns/CampaignConversationTable";
import { CampaignHead, CampaignTabs, campaignHead as h } from "@/components/campaigns/workspace/CampaignHead";
import { CommunicationOverview } from "@/components/campaigns/workspace/CommunicationOverview";
import ConversationDrawer from "@/components/campaigns/workspace/ConversationDrawer";
import CampaignLeadModal from "@/components/campaigns/workspace/CampaignLeadModal";
import { useQuietRefresh } from "@/components/campaigns/workspace/useQuietRefresh";
import {
  Avatar, ClearFilters, EmptyState, FilterSelect, RowMenu, SearchField, TablePagination,
  workspace as s,
} from "@/components/campaigns/workspace/parts";
import { formatCampaignDate } from "@/lib/campaigns/campaign-date";
import { countdown, paginate, relativeTime } from "@/lib/campaigns/paginate";
import { NMG_EVENT_AT, ORIGIN_LABEL, buildNourishCampaign, isBooked, isContacted, isQualified, originOf, partySize } from "@/lib/nourish/campaign";
import type { NourishWorkspace } from "@/lib/nourish/server";
import type { Lead } from "@/lib/leads/map-lead";

type TabKey = "overview" | "leads" | "conversations";
const TABS: TabKey[] = ["overview", "leads", "conversations"];
const copy = (value: string) => void navigator.clipboard?.writeText(value);
const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : "—");
/** "40% of registrations", or a plain note while there are none yet. */
const share = (part: number, total: number) => (total ? `${pct(part, total)} of registrations` : "no registrations yet");

const subscribeClock = (cb: () => void) => { const t = window.setInterval(cb, 30_000); return () => window.clearInterval(t); };
const clock = () => Math.floor(Date.now() / 30_000) * 30_000;
function useNow() { return useSyncExternalStore(subscribeClock, clock, () => 0); }

export default function NourishCampaign({ initial, initialError }: { initial: NourishWorkspace | null; initialError: string }) {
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
  const { can } = useAuth();
  const canImport = can("update:leads");
  const [importing, setImporting] = useState(false);
  const setTab = (key: TabKey) => router.replace(`${pathname}?tab=${key}`, { scroll: false });

  async function refresh() {
    setRefreshing(true);
    try {
      const response = await fetch("/api/nourish/campaign?refresh=1", { cache: "no-store" });
      const body = await response.json() as NourishWorkspace & { error?: string };
      if (!response.ok || body.error) throw new Error(body.error);
      setData(body);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "Couldn't refresh. Showing the last loaded data.");
    } finally {
      setRefreshing(false);
    }
  }

  const takeFresh = useCallback((fresh: NourishWorkspace) => { setData(fresh); setError(""); }, []);
  useQuietRefresh(data, "/api/nourish/campaign", takeFresh);

  // A status change in the lead modal updates the row and the counts at once.
  const applyUpdate = useCallback((updated: Lead) => {
    setLead((current) => (current && current.id === updated.id ? updated : current));
    setData((current) => {
      if (!current) return current;
      const rebuilt = buildNourishCampaign(current.leads.map((l) => (l.id === updated.id ? updated : l)), []);
      return { ...current, ...rebuilt, status: current.status, metrics: { ...rebuilt.metrics, messages: current.metrics.messages }, lastActivity: current.lastActivity, generatedAt: current.generatedAt, conversations: current.conversations };
    });
  }, []);

  if (!data) {
    return (
      <div className={s.panel}>
        <EmptyState icon={<Leaf size={22} />} title="Event data didn't load" text={error || "Airtable didn't answer in time. Try again in a moment."} />
        <div className="flex justify-center pb-10"><button type="button" className={s.btn} onClick={() => void refresh()}><RefreshCw size={15} /> Try again</button></div>
      </div>
    );
  }

  const m = data.metrics;
  const nowMs = now || Date.parse(data.generatedAt);
  const eventMs = Date.parse(NMG_EVENT_AT);
  const eventNote = nowMs < eventMs ? `Event Fri Jan 15, 5–7 PM · ${countdown(eventMs, nowMs)}` : "Event held Fri Jan 15, 5–7 PM";

  return (
    <div className={h.page}>
      <CampaignHead
        eyebrow="Event · Website RSVP and Eventbrite"
        title="Nourish, Move & Glow"
        status={data.status}
        description="Free evening at Harmony with The Elevated Plate. Everyone who RSVPs on the website or by the flyer QR code appears here, along with the Eventbrite guests you import."
        note={<>{eventNote}</>}
        actions={<>
          <button type="button" className={h.ghost} onClick={() => void refresh()} disabled={refreshing}><RefreshCw size={14} className={refreshing ? "animate-spin" : ""} aria-hidden="true" /> Refresh</button>
          {canImport ? <button type="button" className={h.primary} onClick={() => setImporting(true)}><Upload size={14} aria-hidden="true" /> Import Eventbrite guests</button> : null}
        </>}
        cells={[
          { label: "Registrations", value: m.registrations, sub: data.leads[0] ? `last ${relativeTime(data.leads[0].createdAt, nowMs) || "just now"}` : "none yet" },
          { label: "Seats", value: m.seats, sub: "including guests they bring" },
          { label: "Qualified leads", value: m.qualified, sub: "asked about a service" },
          { label: "Contacted", value: m.contacted, sub: share(m.contacted, m.registrations) },
          { label: "Consultations booked", value: m.booked, sub: `${pct(m.booked, m.registrations)} conversion`, tone: m.booked ? "ok" : undefined },
        ]}
      />
      {error ? <p className={h.alert} role="alert">{error}</p> : null}

      <CampaignTabs label="Event campaign sections" active={tab} onChange={setTab} tabs={[
        { key: "overview", label: "Overview" },
        { key: "leads", label: "Registrations", count: data.leads.length },
        { key: "conversations", label: "Conversations", count: data.conversations.length },
      ]} />

      <div className={h.body}>
        {tab === "overview" && <Overview data={data} nowMs={nowMs} onOpen={setLead} onTab={setTab} />}
        {tab === "leads" && <Leads leads={data.leads} onOpen={setLead} />}
        {tab === "conversations" && <Conversations data={data} />}
      </div>

      <CampaignLeadModal lead={lead} onClose={() => setLead(null)} onUpdated={applyUpdate} />
      {canImport ? <EventbriteImport open={importing} registered={data.leads} onClose={() => setImporting(false)} onImported={() => void refresh()} /> : null}
    </div>
  );
}

const seatsText = (l: Lead) => { const n = partySize(l); return `${n} seat${n === 1 ? "" : "s"}`; };
function OriginIcon({ lead }: { lead: Lead }) {
  const origin = originOf(lead);
  return origin === "qr" ? <QrCode size={15} /> : origin === "eventbrite" ? <Ticket size={15} /> : <Globe size={15} />;
}

function Bar({ label, value, total, icon }: { label: string; value: number; total: number; icon: React.ReactNode }) {
  const width = total ? Math.round((value / total) * 100) : 0;
  return (
    <li className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="inline-flex items-center gap-2 font-semibold text-[var(--text-primary)]">{icon}{label}</span>
        <span className="tabular-nums text-[var(--text-secondary)]"><b className="text-[var(--text-primary)]">{value.toLocaleString()}</b> · {total ? `${width}%` : "—"}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--border-subtle,rgba(0,0,0,.06))]" role="presentation">
        <div className="h-full rounded-full bg-[#C9A84C]" style={{ width: `${width}%` }} />
      </div>
    </li>
  );
}

function Overview({ data, nowMs, onOpen, onTab }: { data: NourishWorkspace; nowMs: number; onOpen: (l: Lead) => void; onTab: (t: TabKey) => void }) {
  const m = data.metrics;
  const recent = data.leads.slice(0, 6);
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-3">
        <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="ng-source">
          <h2 id="ng-source" className={s.panelTitle}>Where they registered</h2>
          <p className={s.panelText}>Flyer QR means they scanned the printed flyer.</p>
          <ul className="mt-4 space-y-4">
            <Bar label="Website" value={m.website} total={m.registrations} icon={<Globe size={15} aria-hidden="true" />} />
            <Bar label="Flyer QR" value={m.qr} total={m.registrations} icon={<QrCode size={15} aria-hidden="true" />} />
            <Bar label="Eventbrite" value={m.eventbrite} total={m.registrations} icon={<Ticket size={15} aria-hidden="true" />} />
          </ul>
        </section>
        <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="ng-follow">
          <h2 id="ng-follow" className={s.panelTitle}>From RSVP to consultation</h2>
          <p className={s.panelText}>Moves as staff update each person&apos;s status.</p>
          <ul className="mt-4 space-y-4">
            <Bar label="Qualified" value={m.qualified} total={m.registrations} icon={<Leaf size={15} aria-hidden="true" />} />
            <Bar label="Contacted" value={m.contacted} total={m.registrations} icon={<MessageSquare size={15} aria-hidden="true" />} />
            <Bar label="Booked" value={m.booked} total={m.registrations} icon={<CalendarCheck size={15} aria-hidden="true" />} />
          </ul>
        </section>
        <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="ng-optins">
          <h2 id="ng-optins" className={s.panelTitle}>Can be contacted later</h2>
          <p className={s.panelText}>Agreed to hear from Harmony after the event.</p>
          <ul className="mt-4 space-y-4">
            <Bar label="Email" value={m.emailOptIns} total={m.registrations} icon={<Mail size={15} aria-hidden="true" />} />
            <Bar label="Text" value={m.smsOptIns} total={m.registrations} icon={<MessageSquare size={15} aria-hidden="true" />} />
          </ul>
        </section>
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="ng-recent">
          <div className={s.panelHead}>
            <h2 id="ng-recent" className={s.panelTitle}>Latest registrations</h2>
            <button type="button" className={s.btn} onClick={() => onTab("leads")}>View all</button>
          </div>
          {recent.length ? (
            <ul className={s.feed}>
              {recent.map((l) => (
                <li key={l.id}>
                  <button type="button" className={`${s.feedItem} w-full text-left`} onClick={() => onOpen(l)}>
                    <span className={s.feedIcon}><OriginIcon lead={l} /></span>
                    <span className="min-w-0"><span className={`${s.feedTitle} block`}>{l.name || "Guest (no name)"}</span><span className={`${s.feedText} block`}>{seatsText(l)} · {ORIGIN_LABEL[originOf(l)]} · {l.status || "New"}{l.treatment ? ` · ${l.treatment}` : ""}</span></span>
                    <span className={s.feedTime}>{relativeTime(l.createdAt, nowMs)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={<Leaf size={20} />} title="No registrations yet" text="Website RSVPs appear here as they come in. Add Eventbrite guests with the import button above." />}
        </section>
        <section aria-labelledby="ng-delivery" className="space-y-3">
          <h2 id="ng-delivery" className={s.panelTitle}>Confirmation and reminder delivery</h2>
          <CommunicationOverview messages={data.conversations} />
        </section>
      </div>
    </div>
  );
}

function Leads({ leads, onOpen }: { leads: Lead[]; onOpen: (l: Lead) => void }) {
  const [query, setQuery] = useState("");
  const [channel, setChannel] = useState("all");
  const [origin, setOrigin] = useState("all");
  const [stage, setStage] = useState("all");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((l) =>
      (channel === "all" || (channel === "email" ? l.emailConsent : channel === "sms" ? l.smsConsent : l.emailConsent && l.smsConsent))
      && (origin === "all" || originOf(l) === origin)
      && (stage === "all" || (stage === "booked" ? isBooked(l) : stage === "qualified" ? isQualified(l) : stage === "contacted" ? isContacted(l) : !isContacted(l)))
      && (!q || `${l.name} ${l.email} ${l.phone} ${l.treatment}`.toLowerCase().includes(q)));
  }, [leads, query, channel, origin, stage]);
  const view = paginate(filtered, page, size);
  const reset = () => { setQuery(""); setChannel("all"); setOrigin("all"); setStage("all"); setPage(1); };

  return (
    <section className={`${s.panel} overflow-hidden`} aria-label="Event registrations">
      <div className={s.toolbar}>
        <div className={s.toolbarRow} style={{ "--filters": 3 } as CSSProperties}>
          <SearchField value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder="Search guest or interest" />
          <FilterSelect label="Opt-in" value={channel} onChange={(v) => { setChannel(v); setPage(1); }} options={[{ value: "all", label: "Any opt-in" }, { value: "email", label: "Email" }, { value: "sms", label: "Text" }, { value: "both", label: "Both" }]} />
          <FilterSelect label="Came from" value={origin} onChange={(v) => { setOrigin(v); setPage(1); }} options={[{ value: "all", label: "Anywhere" }, { value: "website", label: "Website" }, { value: "qr", label: "Flyer QR" }, { value: "eventbrite", label: "Eventbrite" }]} />
          <FilterSelect label="Follow-up" value={stage} onChange={(v) => { setStage(v); setPage(1); }} options={[{ value: "all", label: "Any follow-up" }, { value: "qualified", label: "Qualified" }, { value: "new", label: "Not contacted" }, { value: "contacted", label: "Contacted" }, { value: "booked", label: "Booked" }]} />
        </div>
        <div className={s.toolbarMeta}>
          <span>{filtered.length.toLocaleString()} of {leads.length.toLocaleString()} registrations</span>
          {query || channel !== "all" || origin !== "all" || stage !== "all" ? <ClearFilters onClear={reset} /> : null}
        </div>
      </div>
      {view.total ? (
        <>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <colgroup><col style={{ width: "27%" }} /><col style={{ width: "13%" }} /><col style={{ width: "10%" }} /><col style={{ width: "20%" }} /><col style={{ width: "11%" }} /><col /><col style={{ width: 64 }} /></colgroup>
              <thead><tr><th>Guest</th><th>Seats</th><th>Came from</th><th>Interested in</th><th>Status</th><th>Signed up</th><th><span className={s.srOnly}>Actions</span></th></tr></thead>
              <tbody>
                {view.rows.map((l) => (
                  <tr key={l.id} onClick={() => onOpen(l)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen(l); }} aria-label={`Open ${l.name || "guest"}`}>
                    <td><div className={s.cellMain}><Avatar name={l.name || "Guest"} /><div className="min-w-0"><p className={s.cellName}>{l.name || "Guest (no name)"}</p><p className={s.cellSub}>{l.email || l.phone}</p></div></div></td>
                    <td className={s.num}>{partySize(l)}</td>
                    <td>{ORIGIN_LABEL[originOf(l)]}</td>
                    <td className="truncate" title={l.treatment}>{l.treatment || "—"}</td>
                    <td>{l.status || "New"}</td>
                    <td className={s.num}>{formatCampaignDate(l.createdAt)}</td>
                    <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <RowMenu label={`Actions for ${l.name || "guest"}`}>{(close) => <>
                        <button type="button" role="menuitem" onClick={() => { close(); onOpen(l); }}><Eye size={15} /> View lead</button>
                        <Link role="menuitem" href={`/leads?lead=${l.id}`} onClick={close}><ArrowUpRight size={15} /> Open in Leads</Link>
                        {l.phone ? <button type="button" role="menuitem" onClick={() => { copy(l.phone); close(); }}><Copy size={15} /> Copy phone</button> : null}
                        {l.email ? <button type="button" role="menuitem" onClick={() => { copy(l.email); close(); }}><Copy size={15} /> Copy email</button> : null}
                      </>}</RowMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={s.cards}>
            {view.rows.map((l) => (
              <button key={l.id} type="button" className={s.card} onClick={() => onOpen(l)}>
                <div className="flex items-center justify-between gap-3"><div className={s.cellMain}><Avatar name={l.name || "Guest"} /><div className="min-w-0"><p className={s.cellName}>{l.name || "Guest (no name)"}</p><p className={s.cellSub}>{seatsText(l)} · {ORIGIN_LABEL[originOf(l)]} · {formatCampaignDate(l.createdAt)}</p></div></div><span className={s.cellSub}>{l.status || "New"}</span></div>
              </button>
            ))}
          </div>
          <TablePagination {...view} pageSize={size} noun="registrations" onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} />
        </>
      ) : <EmptyState icon={<Leaf size={22} />} title={leads.length ? "No registrations match" : "No registrations yet"} text={leads.length ? "Try a different search or clear the filters." : "Website RSVPs appear here as they come in, along with imported Eventbrite guests."} />}
    </section>
  );
}

function Conversations({ data }: { data: NourishWorkspace }) {
  const conversations = useMemo(() => groupConversations(data.conversations, data.leads), [data.conversations, data.leads]);
  const [open, setOpen] = useState<Conversation | null>(null);
  const failed = data.conversations.filter((msg) => msg.deliveryStatus === "Failed").length;
  const stats: [string, number][] = [["Guests", conversations.length], ["Messages", data.conversations.length], ["Delivered", data.conversations.length - failed], ["Failed", failed]];
  return (
    <div className="space-y-4">
      <section className={h.miniStrip} aria-label="Message numbers">{stats.map(([label, value]) => <div key={label}><b>{value.toLocaleString()}</b><span>{label}</span></div>)}</section>
      {conversations.length ? <CampaignConversationTable conversations={conversations} onOpen={setOpen} />
        : <div className={s.panel}><EmptyState icon={<Inbox size={22} />} title="No messages yet" text="Each guest's confirmation and reminders appear here once they're sent." /></div>}
      {open ? <ConversationDrawer conversation={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
