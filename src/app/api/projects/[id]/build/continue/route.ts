import { after, NextResponse } from "next/server";
import { runBuildSlice, validContinueKey } from "@/lib/build-runner";

export const maxDuration = 300;

/** Internal: the previous build run asks a fresh run to continue. Not callable by browsers. */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[id]/build/continue">) {
  const { id } = await ctx.params;
  if (!validContinueKey(id, req.headers.get("x-foundit-key"))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const url = new URL(req.url);
  after(() => runBuildSlice(id, url.origin, { resume: url.searchParams.get("resume") === "1" }));
  return NextResponse.json({ ok: true }, { status: 202 });
}
