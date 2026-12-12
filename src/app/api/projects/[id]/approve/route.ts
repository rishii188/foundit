import { NextResponse } from "next/server";
import { ownedProject } from "@/lib/session";
import { store } from "@/lib/store";
import { toPublic } from "@/lib/types";

export async function POST(_req: Request, ctx: RouteContext<"/api/projects/[id]/approve">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (p.status !== "planned" || !p.plan) return NextResponse.json({ error: "Nothing to approve" }, { status: 409 });
  const updated = await store.update(id, { status: "approved" });
  return NextResponse.json(toPublic(updated));
}
