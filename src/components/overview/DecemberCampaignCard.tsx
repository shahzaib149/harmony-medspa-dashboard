"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import ov from "@/components/overview/overview.module.css";
import { LYRA_FILTER, XMAS_FILTER, xmasDayCode } from "@/lib/campaigns/december";
import type { DecemberSummary } from "@/lib/campaigns/december-summary";

const integer = new Intl.NumberFormat("en-US");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: DecemberSummary };

/** December campaigns at a glance: counts only, no patient details. */
export default function DecemberCampaignCard() {
  const [state, setState] = useState<State>({ status: "loading" });

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/december/summary", { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(15_000) });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) throw new Error(body?.error || "December campaign data could not be loaded.");
      setState({ status: "ready", data: body as DecemberSummary });
    } catch (error) {
      setState({ status: "error", message: error instanceof Error ? error.message : "December campaign data could not be loaded." });
    }
  }, []);

  useEffect(() => {
    // The fetch settles asynchronously, so state is never set synchronously in the effect.
    void load();
  }, [load]);

  return (
    <section className={`${ov.card} ${ov.panel} ${ov.reveal}`} style={{ "--i": 3 } as CSSProperties} aria-labelledby="december-title">
      <div className={ov.panelHead}>
        <div>
          <h2 id="december-title" className={ov.panelTitle}>December <em>campaigns</em></h2>
          <p className={ov.panelSub}>Lyra event, 12 Days of Christmas and gift cards</p>
        </div>
        <Link href={`/leads?view=all&offerCode=${XMAS_FILTER}`} className={ov.link}>12 Days leads <ArrowRight size={14} /></Link>
      </div>

      {state.status === "loading" && <p className={ov.panelSub} role="status">Loading December counts…</p>}
      {state.status === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-[var(--danger-text)]">
          {state.message}
          <button type="button" onClick={() => { setState({ status: "loading" }); void load(); }} className="min-h-9 rounded-lg border border-[var(--border-subtle)] px-3 text-xs font-bold text-[var(--text-primary)]">Retry</button>
        </div>
      )}
      {state.status === "ready" && <DecemberBody data={state.data} />}
    </section>
  );
}

function Stat({ label, value, href }: { label: string; value: string; href?: string }) {
  const inner = (
    <>
      <dt className="text-[11px] font-semibold text-[var(--text-muted)]">{label}</dt>
      <dd className="text-xl font-bold text-[var(--text-primary)]">{value}</dd>
    </>
  );
  return href ? (
    <Link href={href} className="block rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-2.5 hover:border-[var(--brand-primary)]">{inner}</Link>
  ) : (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-2.5">{inner}</div>
  );
}

function DecemberBody({ data }: { data: DecemberSummary }) {
  const list = data.christmasList;
  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Lyra signups" value={integer.format(data.lyraSignups)} href={`/leads?view=all&offerCode=${LYRA_FILTER}`} />
        <Stat label="12 Days requests today" value={integer.format(data.xmas.today)} />
        <Stat label="12 Days requests total" value={integer.format(data.xmas.total)} href={`/leads?view=all&offerCode=${XMAS_FILTER}`} />
        <Stat label="Christmas List" value={list ? integer.format(list.total) : "Unavailable"} />
      </dl>

      {list && (
        <p className="text-xs text-[var(--text-muted)]">
          Christmas List: {integer.format(list.emailOptIns)} email opt-ins · {integer.format(list.smsOptIns)} text opt-ins · {integer.format(list.unsubscribed)} unsubscribed
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-left text-xs">
          <caption className="sr-only">12 Days requests by day</caption>
          <thead className="text-[var(--text-muted)]">
            <tr>
              <th scope="col" className="py-1.5 pr-2 font-semibold">Day</th>
              <th scope="col" className="py-1.5 pr-2 font-semibold">Offer</th>
              <th scope="col" className="py-1.5 pr-2 text-right font-semibold">Requests</th>
              <th scope="col" className="py-1.5 pr-2 text-right font-semibold">Contacted</th>
              <th scope="col" className="py-1.5 text-right font-semibold">Booked</th>
            </tr>
          </thead>
          <tbody>
            {data.xmas.days.map((row) => (
              <tr key={row.day} className="border-t border-[var(--border-subtle)] text-[var(--text-primary)]">
                <td className="py-1.5 pr-2 font-semibold whitespace-nowrap">
                  <Link href={`/leads?view=all&offerCode=${xmasDayCode(row.day)}`} className="hover:underline">D{String(row.day).padStart(2, "0")} · Dec {13 + row.day}</Link>
                </td>
                <td className="py-1.5 pr-2">{row.title}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{integer.format(row.requests)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{integer.format(row.contacted)}</td>
                <td className="py-1.5 text-right tabular-nums">{integer.format(row.booked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Stat label="Gift card requests (Dec 1–31)" value={integer.format(data.giftCards.requests)} href="/leads?view=gift-cards" />
        <Stat label="Bonus on requests" value={money.format(data.giftCards.bonusRequested)} />
        <Stat label="Bonus issued (Issued or Completed)" value={money.format(data.giftCards.bonusIssued)} />
      </dl>
    </div>
  );
}
