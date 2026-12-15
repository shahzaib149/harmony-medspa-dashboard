import { revalidateTag } from "next/cache";
import { isAirtableConfigured } from "@/lib/airtable/config";
import { authErrorResponse, requireRole } from "@/lib/auth/requireRole";
import { cachedXmasListWorkspace } from "@/lib/xmas/server";

export const dynamic = "force-dynamic";

/** 12 Days Christmas List workspace: subscribers, daily sends and gift requests. ?refresh=1 forces a fresh read. */
export async function GET(request: Request) {
  try {
    await requireRole(request, "viewer");
  } catch (error) {
    return authErrorResponse(error);
  }
  if (!isAirtableConfigured()) return Response.json({ error: "Airtable is not configured." }, { status: 503 });
  try {
    if (new URL(request.url).searchParams.get("refresh") === "1") revalidateTag("campaigns", { expire: 0 });
    return Response.json(await cachedXmasListWorkspace(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[campaigns] list workspace failed", error);
    return Response.json({ error: "Christmas list data could not be loaded." }, { status: 503 });
  }
}
