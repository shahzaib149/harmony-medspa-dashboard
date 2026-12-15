"use client";

import { useCallback, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Copy, Mail, MessageSquare, RefreshCw, Sparkles, Users } from "lucide-react";
import { CampaignHead, CampaignTabs, campaignHead as h } from "@/components/campaigns/workspace/CampaignHead";
import { useQuietRefresh } from "@/components/campaigns/workspace/useQuietRefresh";
import {
  Avatar, ClearFilters, EmptyState, FilterSelect, RowMenu, SearchField, TablePagination, Tag,
  workspace as s,
} from "@/components/campaigns/workspace/parts";
import { countdown, paginate } from "@/lib/campaigns/paginate";
import { broadEmails, broadTexts, emailEligible, isReached, textEligible, type BroadContact, type BroadSendState } from "@/lib/xmas/campaign";
import type { XmasBroadWorkspace } from "@/lib/xmas/server";

type TabKey = "overview" | "audience";
const TABS: TabKey[] = ["overview", "audience"];
const copy = (value: string) => void navigator.clipboard?.writeText(value);
const n = (value: number) => value.toLocaleString("en-US");
const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : "—");
const STATE: Record<BroadSendState, { label: string; tone: "success" | "gold" | "info" | "muted" }> = {
  done: { label: "Sent", tone: "success" },
  sending: { label: "Sending today", tone: "gold" },
  next: { label: "Next", tone: "info" },
  upcoming: { label: "Upcoming", tone: "muted" },
};

const subscribeClock = (cb: () => void) => { const t = window.setInterval(cb, 30_000); return () => window.clearInterval(t); };
const clock = () => Math.floor(Date.now() / 30_000) * 30_000;
function useNow() { return useSyncExternalStore(subscribeClock, clock, () => 0); }

function reachState(c: BroadContact) {
  if (c.unsubscribed) return { label: "Unsubscribed", tone: "danger" as const };
  const text = textEligible(c);
  const email = emailEligible(c);
  if (text && email) return { label: "Text + email", tone: "success" as const };
  if (text) return { label: "Text only", tone: "info" as const };
  if (email) return { label: "Email only", tone: "info" as const };
  return { label: "Not reachable", tone: "muted" as const };
}

export default function XmasBroadCampaign({ initial, initialError }: { initial: XmasBroadWorkspace | null; initialError: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useNow();
  const tabParam = params.get("tab") as TabKey | null;
  const tab: TabKey = tabParam && TABS.includes(tabParam) ? tabParam : "overview";
  const [data, setData] = useState(initial);
  const [error, setError] = useState(initialError);
  const [refreshing, setRefreshing] = useState(false);
  const setTab = (key: TabKey) => router.replace(`${pathname}?tab=${key}`, { scroll: false });

  async function refresh() {
    setRefreshing(true);
    try {
      const response = await fetch("/api/xmas/broad?refresh=1", { cache: "no-store" });
      const body = await response.json() as XmasBroadWorkspace & { error?: string };
      if (!response.ok || body.error) throw new Error(body.error);
      setData(body);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "Couldn't refresh. Showing the last loaded data.");
    } finally {
      setRefreshing(false);
    }
  }

  const takeFresh = useCallback((fresh: XmasBroadWorkspace) => { setData(fresh); setError(""); }, []);
  useQuietRefresh(data, "/api/xmas/broad", takeFresh);

  if (!data) {
    return (
      <div className={s.panel}>
        <EmptyState icon={<Sparkles size={22} />} title="Christmas broad send data didn't load" text={error || "Airtable didn't answer in time. Try again in a moment."} />
        <div className="flex justify-center pb-10"><button type="button" className={s.btn} onClick={() => void refresh()}><RefreshCw size={15} /> Try again</button></div>
      </div>
    );
  }

  const m = data.metrics;
  const nowMs = now || Date.parse(data.generatedAt);
  const sending = data.sends.find((x) => x.state === "sending");
  const note = sending
    ? <>Send {sending.n} of 3 is going out today ({sending.label}): texts from 10 AM ET, emails from 11:30 AM ET</>
    : data.next
      ? <>Next: send {data.next.n} of 3, {data.next.label} · {countdown(Date.parse(data.next.at), nowMs)}</>
      : <>All three sends are done</>;

  return (
    <div className={h.page}>
      <CampaignHead
        eyebrow="Seasonal · Marketing · Black Friday audience · Email and text"
        title="Christmas Broad Send"
        status={data.status}
        description="Three texts and three emails to Harmony's members and patients (the Black Friday audience), pushing Christmas bookings with that day's 12 Days gift. Unsubscribes and anyone with texts or email turned off are skipped, and nobody gets the same send twice."
        note={note}
        actions={<button type="button" className={h.ghost} onClick={() => void refresh()} disabled={refreshing}><RefreshCw size={14} className={refreshing ? "animate-spin" : ""} aria-hidden="true" /> Refresh</button>}
        cells={[
          { label: "People reached", value: m.reached, sub: `${pct(m.reached, m.eligible)} of ${n(m.eligible)} reachable`, meter: m.eligible ? (m.reached / m.eligible) * 100 : 0 },
          { label: "Texts sent", value: m.textsSent, sub: `${n(m.textEligible)} can get texts` },
          { label: "Emails sent", value: m.emailsSent, sub: `${n(m.emailEligible)} can get email` },
          { label: "Unsubscribed", value: m.unsubscribed, sub: "skipped on every send" },
        ]}
      />
      {error ? <p className={h.alert} role="alert">{error}</p> : null}

      <CampaignTabs label="Christmas broad send sections" active={tab} onChange={setTab} tabs={[
        { key: "overview", label: "Sends" },
        { key: "audience", label: "Audience", count: m.contacts },
      ]} />

      <div className={h.body}>
        {tab === "overview" && <Overview data={data} />}
        {tab === "audience" && <Audience contacts={data.contacts} />}
      </div>
    </div>
  );
}

function Bar({ label, value, total, icon }: { label: string; value: number; total: number; icon: React.ReactNode }) {
  const width = total ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <li className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="inline-flex items-center gap-2 font-semibold text-[var(--text-primary)]">{icon}{label}</span>
        <span className="tabular-nums text-[var(--text-secondary)]"><b className="text-[var(--text-primary)]">{n(value)}</b> of {n(total)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--border-subtle,rgba(0,0,0,.06))]" role="presentation">
        <div className="h-full rounded-full bg-[#8C2F39]" style={{ width: `${width}%` }} />
      </div>
    </li>
  );
}

function Overview({ data }: { data: XmasBroadWorkspace }) {
  const m = data.metrics;
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-3">
        {data.sends.map((send) => (
          <section key={send.n} className={`${s.panel} ${s.panelPad}`} aria-labelledby={`xb-send-${send.n}`}>
            <div className={s.panelHead}>
              <h2 id={`xb-send-${send.n}`} className={s.panelTitle}>Send {send.n} · {send.label}</h2>
              <Tag tone={STATE[send.state].tone}>{STATE[send.state].label}</Tag>
            </div>
            <p className={s.panelText}>Texts from 10:00 AM ET, emails from 11:30 AM ET. Catch-up runs every 15 minutes until 4 PM (texts) and 5 PM (emails).</p>
            <ul className="mt-4 space-y-4">
              <Bar label="Texts" value={send.texts} total={m.textEligible} icon={<MessageSquare size={15} aria-hidden="true" />} />
              <Bar label="Emails" value={send.emails} total={m.emailEligible} icon={<Mail size={15} aria-hidden="true" />} />
            </ul>
          </section>
        ))}
      </div>
      <section className={`${s.panel} ${s.panelPad}`} aria-labelledby="xb-skip">
        <h2 id="xb-skip" className={s.panelTitle}>Who is skipped</h2>
        <p className={s.panelText}>The same rules as the Make scenarios. Anyone Hayden unsubscribes in the Black Friday workspace drops out of the next send automatically.</p>
        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          {([["Unsubscribed", m.unsubscribed, "No texts or emails"], ["Texts turned off", m.textOff, "Email only, if allowed"], ["Email turned off", m.emailOff, "Texts only, if allowed"]] as const).map(([label, value, hint]) => (
            <div key={label}>
              <dt className="text-[11px] font-extrabold uppercase tracking-[.14em] text-[var(--text-muted)]">{label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">{n(value)}<span className="ml-2 text-xs font-medium text-[var(--text-muted)]">{hint}</span></dd>
            </div>
          ))}
        </dl>
        <p className={`${s.panelText} mt-4`}>A send counts a person once it has gone to them or was tried (a bad number or a rejected address is not retried).</p>
      </section>
    </div>
  );
}

function Audience({ contacts }: { contacts: BroadContact[] }) {
  const [query, setQuery] = useState("");
  const [reach, setReach] = useState("all");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter((c) =>
      (reach === "all" || (reach === "reached" ? isReached(c) : reach === "unsubscribed" ? c.unsubscribed : !isReached(c) && !c.unsubscribed))
      && (!q || `${c.name} ${c.email} ${c.phone}`.toLowerCase().includes(q)));
  }, [contacts, query, reach]);
  const view = paginate(filtered, page, size);
  const sends = (list: number[]) => (list.length ? list.map((x) => `#${x}`).join(" ") : "—");

  return (
    <section className={`${s.panel} overflow-hidden`} aria-label="Broad send audience">
      <div className={s.toolbar}>
        <div className={s.toolbarRow} style={{ "--filters": 1 } as CSSProperties}>
          <SearchField value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder="Search name, email or phone" />
          <FilterSelect label="Reach" value={reach} onChange={(v) => { setReach(v); setPage(1); }} options={[{ value: "all", label: "Everyone" }, { value: "reached", label: "Reached" }, { value: "waiting", label: "Not reached yet" }, { value: "unsubscribed", label: "Unsubscribed" }]} />
        </div>
        <div className={s.toolbarMeta}>
          <span>{n(filtered.length)} of {n(contacts.length)} people</span>
          {query || reach !== "all" ? <ClearFilters onClear={() => { setQuery(""); setReach("all"); setPage(1); }} /> : null}
        </div>
      </div>
      {view.total ? (
        <>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <colgroup><col style={{ width: "34%" }} /><col style={{ width: "14%" }} /><col style={{ width: "14%" }} /><col style={{ width: "14%" }} /><col /><col style={{ width: 64 }} /></colgroup>
              <thead><tr><th>Person</th><th>Segment</th><th>Texts</th><th>Emails</th><th>Can get</th><th><span className={s.srOnly}>Actions</span></th></tr></thead>
              <tbody>
                {view.rows.map((c) => {
                  const state = reachState(c);
                  return (
                    <tr key={c.id}>
                      <td><div className={s.cellMain}><Avatar name={c.name} /><div className="min-w-0"><p className={s.cellName}>{c.name}</p><p className={s.cellSub}>{c.email || c.phone || "No contact"}</p></div></div></td>
                      <td>{c.segment || "—"}</td>
                      <td className={s.num}>{sends(broadTexts(c))}</td>
                      <td className={s.num}>{sends(broadEmails(c))}</td>
                      <td><Tag tone={state.tone}>{state.label}</Tag></td>
                      <td>
                        {c.email || c.phone ? (
                          <RowMenu label={`Actions for ${c.name}`}>{(close) => <>
                            {c.phone ? <button type="button" role="menuitem" onClick={() => { copy(c.phone); close(); }}><Copy size={15} /> Copy phone</button> : null}
                            {c.email ? <button type="button" role="menuitem" onClick={() => { copy(c.email); close(); }}><Copy size={15} /> Copy email</button> : null}
                          </>}</RowMenu>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className={s.cards}>
            {view.rows.map((c) => {
              const state = reachState(c);
              return (
                <div key={c.id} className={s.card}>
                  <div className="flex items-center justify-between gap-3"><div className={s.cellMain}><Avatar name={c.name} /><div className="min-w-0"><p className={s.cellName}>{c.name}</p><p className={s.cellSub}>Texts {sends(broadTexts(c))} · Emails {sends(broadEmails(c))}</p></div></div><Tag tone={state.tone}>{state.label}</Tag></div>
                </div>
              );
            })}
          </div>
          <TablePagination {...view} pageSize={size} noun="people" onPage={setPage} onPageSize={(x) => { setSize(x); setPage(1); }} />
        </>
      ) : <EmptyState icon={<Users size={22} />} title={contacts.length ? "Nobody matches" : "No audience loaded"} text={contacts.length ? "Try a different search or clear the filters." : "The Black Friday audience table returned no rows."} />}
    </section>
  );
}
