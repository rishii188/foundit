import { NextResponse } from "next/server";
import { generatePlan } from "@/lib/claude";
import { ownedProject } from "@/lib/session";
import { store } from "@/lib/store";
import { BusinessPlan, toPublic } from "@/lib/types";

export const maxDuration = 300;

/** Generate (or regenerate) the plan from the interview. */
export async function POST(_req: Request, ctx: RouteContext<"/api/projects/[id]/plan">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!["interviewing", "planned"].includes(p.status)) {
    return NextResponse.json({ error: "Plan is already approved" }, { status: 409 });
  }
  const plan = await generatePlan(p.interview);
  const updated = await store.update(id, { plan, status: "planned" });
  return NextResponse.json(toPublic(updated));
}

/** Save the founder's edits to the plan. */
export async function PUT(req: Request, ctx: RouteContext<"/api/projects/[id]/plan">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (p.status !== "planned") return NextResponse.json({ error: "Plan can't be edited now" }, { status: 409 });
  const parsed = BusinessPlan.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
  const updated = await store.update(id, { plan: parsed.data });
  return NextResponse.json(toPublic(updated));
}
