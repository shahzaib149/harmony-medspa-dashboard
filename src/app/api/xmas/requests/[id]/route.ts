import { isAirtableConfigured } from "@/lib/airtable/config";
import { logAuditEvent } from "@/lib/audit/log-audit-event";
import { authErrorResponse, requireRole } from "@/lib/auth/requireRole";
import { XmasRequestError, parsePurchase, setPurchase, subscribeRequester } from "@/lib/xmas/requests-server";

export const dynamic = "force-dynamic";

/**
 * Staff actions on one 12 Days gift request.
 * { action: "purchase", purchased: true, amount } marks it bought; { action: "purchase", purchased: false } undoes it.
 * { action: "subscribe" } adds the requester to the Christmas List (only with consent from the request form).
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  let actor;
  try { ({ profile: actor } = await requireRole(request, "editor")); }
  catch (error) { return authErrorResponse(error); }
  if (!isAirtableConfigured()) return Response.json({ error: "Airtable is not configured." }, { status: 503 });

  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { action?: unknown } | null;
  const by = actor?.full_name || actor?.email || "staff";
  try {
    if (body?.action === "purchase") {
      const input = parsePurchase(body);
      if (!input) return Response.json({ error: "Enter the amount paid, in dollars." }, { status: 400 });
      const result = await setPurchase(id, input);
      await logAuditEvent({
        actor, request, action: input.purchased ? "xmas_request_purchased" : "xmas_request_purchase_cleared", category: "campaigns",
        resource: { type: "lead", id, label: result.name },
        summary: input.purchased ? `Marked ${result.name}'s 12 Days gift (${result.offerCode}) purchased, $${input.amount.toFixed(2)}` : `Cleared the 12 Days purchase on ${result.name}`,
        metadata: { offer_code: result.offerCode, ...(input.purchased ? { amount: input.amount } : {}) },
      });
      return Response.json({ ok: true });
    }
    if (body?.action === "subscribe") {
      const result = await subscribeRequester(id, by);
      await logAuditEvent({
        actor, request, action: "xmas_request_subscribed", category: "campaigns",
        resource: { type: "lead", id, label: result.name },
        summary: `Added ${result.name} to the 12 Days Christmas list from their gift request`,
        metadata: { christmas_list_id: result.listId, created: result.created },
      });
      return Response.json({ ok: true, created: result.created });
    }
    return Response.json({ error: "Unknown action." }, { status: 400 });
  } catch (error) {
    if (error instanceof XmasRequestError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[campaigns] xmas request action failed", error);
    return Response.json({ error: "That didn't save. Try again in a moment." }, { status: 503 });
  }
}
