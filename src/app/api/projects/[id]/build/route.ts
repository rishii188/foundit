import { after, NextResponse } from "next/server";
import { z } from "zod";
import { runBuildSlice } from "@/lib/build-runner";
import { softrTokenFor } from "@/lib/softr-token";
import { ownedProject } from "@/lib/session";
import { log, store } from "@/lib/store";
import { toPublic } from "@/lib/types";

// The build runs after the response in 300s slices (Vercel Hobby's limit); see build-runner.
export const maxDuration = 300;

/** Start building the founder's Softr app. Poll GET /api/projects/[id] for progress. */
const Body = z.object({ name: z.string().trim().min(1).max(100), email: z.string().trim().email().max(200) });

export async function POST(req: Request, ctx: RouteContext<"/api/projects/[id]/build">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!p.plan || !["approved", "failed"].includes(p.status)) {
    return NextResponse.json({ error: "Approve the plan first" }, { status: 409 });
  }
  const token = softrTokenFor(p);
  if (!token) return NextResponse.json({ error: "Softr is not connected" }, { status: 500 });

  const founder = Body.safeParse(await req.json().catch(() => null));
  if (!founder.success) return NextResponse.json({ error: "Enter your name and email" }, { status: 400 });

  const updated = await store.update(id, {
    status: "building",
    error: null,
    buildLog: [],
    buildState: null,
    founderName: founder.data.name,
    founderEmail: founder.data.email,
  });
  await log(id, "Starting build");
  const origin = new URL(req.url).origin;
  after(() => runBuildSlice(id, origin, { fresh: true }));

  return NextResponse.json(toPublic(updated), { status: 202 });
}
