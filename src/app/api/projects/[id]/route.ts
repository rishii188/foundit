import { after, NextResponse } from "next/server";
import { isStale, kickContinue } from "@/lib/build-runner";
import { ownedProject } from "@/lib/session";
import { store } from "@/lib/store";
import { toPublic } from "@/lib/types";

export async function GET(req: Request, ctx: RouteContext<"/api/projects/[id]">) {
  const { id } = await ctx.params;
  let p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // A build run died mid-way (timeout or crash): resume it from the last checkpoint.
  if (p.status === "building" && p.buildState && isStale(p.buildState.heartbeatAt)) {
    p = await store.update(id, { buildState: { ...p.buildState, heartbeatAt: new Date().toISOString() } });
    const origin = new URL(req.url).origin;
    after(() => kickContinue(origin, id, true));
  }
  return NextResponse.json(toPublic(p));
}
