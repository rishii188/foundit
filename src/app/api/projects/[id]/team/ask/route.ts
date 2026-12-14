import { NextResponse } from "next/server";
import { z } from "zod";
import { ownedProject } from "@/lib/session";
import { askTeam, saveTeam, validTimeZone } from "@/lib/team";

export const maxDuration = 120;

const Body = z.object({ message: z.string().trim().min(1).max(2000), timeZone: z.string().max(64).optional() });

/** "Ask your team": the founder's question goes to the right worker. */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[id]/team/ask">) {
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
    return NextResponse.json(await askTeam(id, body.data.message));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong" }, { status: 502 });
  }
}
