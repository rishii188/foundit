import { after, NextResponse } from "next/server";
import { runDaily, validDailyKey } from "@/lib/team";

export const maxDuration = 300;

/** Internal: the daily cron asks a fresh run to do one project's morning reports. Not callable by browsers. */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[id]/team/daily">) {
  const { id } = await ctx.params;
  if (!validDailyKey(id, req.headers.get("x-foundit-key"))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  after(() => runDaily(id).catch(() => {}));
  return NextResponse.json({ ok: true }, { status: 202 });
}
