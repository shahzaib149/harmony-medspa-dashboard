"use client";

import { useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, UploadCloud } from "lucide-react";
import PatientDialog from "@/components/reactivation/PatientDialog";
import s from "@/components/reactivation/reactivation.module.css";
import { MAX_EVENTBRITE_ROWS, parseEventbriteRows, splitNewGuests } from "@/lib/nourish/eventbrite";
import type { EventbriteImportResult } from "@/lib/nourish/server";

type Row = Record<string, string>;
const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

/** Upload an Eventbrite attendee CSV, check it, then add the guests to the event. */
export default function EventbriteImport({ registered, open, onClose, onImported }: {
  registered: { email: string; phone: string }[];
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<EventbriteImportResult | null>(null);
  const inFlight = useRef(false);
  const parsed = useMemo(() => parseEventbriteRows(rows), [rows]);
  const { fresh, existing } = useMemo(() => splitNewGuests(parsed.guests, registered), [parsed, registered]);

  function reset() { setRows([]); setFileName(""); setError(""); setResult(null); }
  function close() { if (busy) return; reset(); onClose(); }

  function read(file?: File) {
    reset();
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) { setError("Choose a .csv file. In Eventbrite, export the attendee report as CSV."); return; }
    if (file.size > 2_000_000) { setError("This file is over 2 MB. Export only this event's attendees and try again."); return; }
    Papa.parse<Row>(file, {
      header: true, skipEmptyLines: "greedy", transformHeader: (header) => header.trim(),
      complete: ({ data }) => {
        if (!data.length) { setError("This file has no guests in it."); return; }
        if (data.length > MAX_EVENTBRITE_ROWS) { setError(`This file has ${plural(data.length, "row")}. The limit is ${MAX_EVENTBRITE_ROWS}.`); return; }
        setFileName(file.name);
        setRows(data);
      },
      error: () => setError("This file couldn't be read. Export it from Eventbrite again."),
    });
  }

  async function save() {
    if (inFlight.current || !fresh.length) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/nourish/import", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows }) });
      const body = await response.json().catch(() => ({})) as EventbriteImportResult & { error?: string };
      if (!response.ok || body.error) throw new Error(body.error || "The guests were not saved. Try again in a moment.");
      setResult(body);
      onImported();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The guests were not saved. Try again in a moment.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const footer = result
    ? <button type="button" className={`${s.button} ${s.primary}`} onClick={close}>Done</button>
    : <>
      <button type="button" className={s.button} disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className={`${s.button} ${s.primary}`} disabled={busy || !fresh.length} onClick={() => void save()}>
        {busy ? <><Loader2 size={15} className="animate-spin" /> Adding guests…</> : fresh.length ? `Add ${plural(fresh.length, "guest")}` : "Add guests"}
      </button>
    </>;

  return (
    <PatientDialog open={open} onClose={close} title="Import Eventbrite guests" eyebrow="Nourish, Move & Glow" busy={busy} footer={footer}>
      {result ? (
        <div className={s.notice} role="status">
          <CheckCircle2 size={20} />
          <strong className="mt-2 block">{plural(result.created, "guest")} added</strong>
          <p className={s.muted}>{result.alreadyRegistered ? `${plural(result.alreadyRegistered, "guest")} already registered and left as they were. ` : ""}{result.notSaved ? `${plural(result.notSaved, "guest")} not saved. Upload the same file again to add them.` : "No messages were sent."}</p>
        </div>
      ) : rows.length ? (
        <>
          <div className={s.fileCard}><span className={s.uploadIcon}><FileSpreadsheet size={20} /></span><div><strong title={fileName}>{fileName}</strong><span>{plural(rows.length, "row")}</span></div><button type="button" className={s.button} disabled={busy} onClick={reset}>Replace</button></div>
          <div className={s.csvStats}>
            <div><strong>{fresh.length}</strong><span>New guests</span></div>
            <div><strong>{existing.length}</strong><span>Already registered</span></div>
            <div className={parsed.problems.length ? s.statWarn : ""}><strong>{parsed.problems.length + parsed.cancelled}</strong><span>Skipped</span></div>
          </div>
          {parsed.cancelled ? <p className={s.muted}>{plural(parsed.cancelled, "cancelled or refunded ticket")} skipped.</p> : null}
          {parsed.problems.length ? <div className={s.issueList}><p><AlertTriangle size={14} />These rows can&apos;t be added.</p><ul>{parsed.problems.slice(0, 20).map((p) => <li key={p.row}><strong>Row {p.row}</strong><span>{p.reason}</span></li>)}</ul></div> : null}
          {fresh.length ? <ul className={s.exclusions}>{fresh.slice(0, 8).map((g) => <li key={g.email || g.phone}><strong>{g.name}</strong> · {g.email || g.phone} · {plural(g.seats, "seat")}</li>)}{fresh.length > 8 ? <li>and {fresh.length - 8} more</li> : null}</ul> : <p className={s.muted}>Everyone in this file is already registered.</p>}
        </>
      ) : (
        <>
          <input id="eventbrite-csv" className={s.srOnly} type="file" accept=".csv,text/csv" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
          <label htmlFor="eventbrite-csv" className={`${s.upload} ${dragging ? s.uploadActive : ""}`} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(e) => { e.preventDefault(); setDragging(false); read(e.dataTransfer.files?.[0]); }}>
            <span className={s.uploadIcon}><UploadCloud size={22} /></span>
            <strong>Drop the Eventbrite attendee CSV here</strong>
            <span>or <u>browse your computer</u></span>
          </label>
          <p className={s.muted}>In Eventbrite, open the event, go to Reports, then Attendees, and export as CSV. You can upload a newer export any time; people already registered are skipped.</p>
        </>
      )}
      {!result ? <p className={s.muted}>Importing sends no emails or texts. Eventbrite guests are marked without marketing consent.</p> : null}
      {error ? <div className={`${s.notice} ${s.warning}`} role="alert">{error}</div> : null}
    </PatientDialog>
  );
}
