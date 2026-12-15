import { revalidateTag } from "next/cache";
import { isAirtableConfigured } from "@/lib/airtable/config";
import { authErrorResponse, requireRole } from "@/lib/auth/requireRole";
import { cachedXmasBroadWorkspace } from "@/lib/xmas/server";

export const dynamic = "force-dynamic";

/** Christmas Broad Send workspace: BF audience reach per send (texts and emails). ?refresh=1 forces a fresh read. */
export async function GET(request: Request) {
  try {
    await requireRole(request, "viewer");
  } catch (error) {
    return authErrorResponse(error);
  }
  if (!isAirtableConfigured()) return Response.json({ error: "Airtable is not configured." }, { status: 503 });
  try {
    if (new URL(request.url).searchParams.get("refresh") === "1") revalidateTag("campaigns", { expire: 0 });
    return Response.json(await cachedXmasBroadWorkspace(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[campaigns] broad workspace failed", error);
    return Response.json({ error: "Christmas broad send data could not be loaded." }, { status: 503 });
  }
}
