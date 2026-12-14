import { NextResponse } from "next/server";
import { z } from "zod";
import { ownedProject } from "@/lib/session";
import { runWorker, saveTeam, validTimeZone } from "@/lib/team";
import { WORKER_IDS } from "@/lib/types";

export const maxDuration = 300;

const Body = z.object({ worker: z.enum(WORKER_IDS), timeZone: z.string().max(64).optional() });

/** The founder tapped "Run now" on one worker. */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[id]/team/run">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!p.plan || !["built", "published"].includes(p.status)) {
    return NextResponse.json({ error: "Your team starts work once your site is built" }, { status: 409 });
  }
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const tz = validTimeZone(body.data.timeZone);
  if (tz && tz !== p.team?.timeZone) await saveTeam(id, (t) => ({ ...t, timeZone: tz }));
  try {
    return NextResponse.json(await runWorker(id, body.data.worker, "manual"));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong" }, { status: 502 });
  }
}
