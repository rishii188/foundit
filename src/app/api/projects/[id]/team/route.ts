import { NextResponse } from "next/server";
import { z } from "zod";
import { ownedProject } from "@/lib/session";
import { emptyTeam, saveTeam, validTimeZone } from "@/lib/team";

/** The founder's AI team: latest reports and the team chat. */
export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[id]/team">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(p.team ?? emptyTeam());
}

const Patch = z.object({
  timeZone: z.string().max(64).optional(),
  item: z.object({ reportId: z.string(), itemId: z.string(), status: z.enum(["new", "done", "dismissed"]) }).optional(),
});

/** Mark a draft done or dismissed, or save the founder's time zone. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/projects/[id]/team">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = Patch.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { timeZone, item } = body.data;
  const team = await saveTeam(id, (t) => ({
    ...t,
    timeZone: validTimeZone(timeZone) ?? t.timeZone,
    reports: item
      ? t.reports.map((r) =>
          r.id !== item.reportId ? r : { ...r, items: r.items.map((i) => (i.id === item.itemId ? { ...i, status: item.status } : i)) },
        )
      : t.reports,
  }));
  return NextResponse.json(team);
}
