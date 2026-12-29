import { isAirtableConfigured } from "@/lib/airtable/config";
import { logAuditEvent } from "@/lib/audit/log-audit-event";
import { authErrorResponse, requireRole } from "@/lib/auth/requireRole";
import { MAX_EVENTBRITE_ROWS, parseEventbriteRows } from "@/lib/nourish/eventbrite";
import { importEventbriteGuests } from "@/lib/nourish/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** { rows: [...] } — raw rows of an Eventbrite attendee CSV. Adds guests to the event; contacts nobody. */
export async function POST(request: Request) {
  let actor;
  try { ({ profile: actor } = await requireRole(request, "editor")); }
  catch (error) { return authErrorResponse(error); }
  if (!isAirtableConfigured()) return Response.json({ error: "Airtable is not configured." }, { status: 503 });

  const body = await request.json().catch(() => null) as { rows?: unknown } | null;
  const rows = body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))) {
    return Response.json({ error: "Choose an Eventbrite CSV with at least one guest." }, { status: 400 });
  }
  if (rows.length > MAX_EVENTBRITE_ROWS) return Response.json({ error: `Import up to ${MAX_EVENTBRITE_ROWS} rows at a time.` }, { status: 400 });
  const { guests } = parseEventbriteRows(rows as Record<string, unknown>[]);
  if (!guests.length) return Response.json({ error: "No guests with an email or phone number were found in this file." }, { status: 400 });

  try {
    const result = await importEventbriteGuests(guests);
    await logAuditEvent({
      actor, request, action: "event_guests_imported", category: "campaigns",
      resource: { type: "campaign", id: "nourish-move-glow", label: "Nourish, Move & Glow" },
      summary: `Imported ${result.created} Eventbrite guests to Nourish, Move & Glow`,
      metadata: { created: result.created, already_registered: result.alreadyRegistered, not_saved: result.notSaved },
    });
    return Response.json(result);
  } catch (error) {
    console.error("[campaigns] eventbrite import failed", error);
    return Response.json({ error: "The guests were not saved. Try again in a moment." }, { status: 503 });
  }
}
