import { isAirtableConfigured } from "@/lib/airtable/config";
import { authErrorResponse, requireRole } from "@/lib/auth/requireRole";
import { cachedDecemberSummary } from "@/lib/campaigns/december-server";

export const dynamic = "force-dynamic";

/** December campaign counts for the Overview card (Lyra, 12 Days, gift cards, Christmas List). Counts only. */
export async function GET(request: Request) {
  try {
    await requireRole(request, "viewer");
  } catch (error) {
    return authErrorResponse(error);
  }
  if (!isAirtableConfigured()) return Response.json({ error: "Airtable is not configured." }, { status: 503 });
  try {
    return Response.json(await cachedDecemberSummary(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[overview] december summary failed", error);
    return Response.json({ error: "December campaign data could not be loaded." }, { status: 503 });
  }
}
