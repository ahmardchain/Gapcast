import { rawById } from "@/lib/live";

export const dynamic = "force-dynamic";

/** The exact CMC response behind a receipt (as long as it is still in this server's cache). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const hit = rawById(id);
  if (!hit)
    return Response.json(
      { error: "This response is no longer in this server's cache (it keeps the latest response per request for a short time). Reload the page to make a fresh call and get a new receipt." },
      { status: 404 },
    );
  return new Response(JSON.stringify({ receipt: hit.call.receipt, response_sha256: hit.call.sha256, response: hit.body }, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
