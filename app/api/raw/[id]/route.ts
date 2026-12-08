import { rawById } from "@/lib/live";
import { isRawId, rawJsonResponse } from "@/lib/rawStore";

export const dynamic = "force-dynamic";
// Runtime cache is regional. Stay in iad1 with the pages that store the bodies (lib/rawStore.ts).
export const preferredRegion = "iad1";

/** The exact CMC response behind a receipt. Stored by id, so any instance in the region can serve it. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isRawId(id)) return rawJsonResponse(null);
  return rawJsonResponse(await rawById(id));
}
