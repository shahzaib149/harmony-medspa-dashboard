import lx from "./leads.module.css";
import { parseXmasRequest } from "@/lib/campaigns/december";

/** Shown on a lead whose Offer Code is XMAS26-D01…D12: what the patient picked on the calendar. */
export function XmasRequestPanel({ offerCode, message }: { offerCode: string; message: string }) {
  const request = parseXmasRequest(offerCode, message);
  if (!request) return null;
  const shown = (value: string) => value || <span className={lx.kvMuted}>Not given</span>;
  return (
    <section className={lx.sec} aria-labelledby="lead-xmas-request">
      <h3 id="lead-xmas-request" className={lx.secTitle}>12 Days request</h3>
      <dl className={lx.kv}>
        <dt>Day</dt>
        <dd>Day {request.day} (Dec {13 + request.day}): {request.title}</dd>
        <dt>Option</dt>
        <dd>{shown(request.option)}</dd>
        <dt>Member</dt>
        <dd>{shown(request.member)}</dd>
        <dt>Price shown</dt>
        <dd>{shown(request.priceShown)}</dd>
      </dl>
      <p className="mt-2 text-xs font-semibold" style={{ color: "var(--brand-primary-strong)" }}>
        Request, not a purchase: confirm price, availability, eligibility.
      </p>
    </section>
  );
}
