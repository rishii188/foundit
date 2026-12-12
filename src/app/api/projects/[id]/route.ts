import { NextResponse } from "next/server";
import { ownedProject } from "@/lib/session";
import { toPublic } from "@/lib/types";

export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[id]">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(toPublic(p));
}
