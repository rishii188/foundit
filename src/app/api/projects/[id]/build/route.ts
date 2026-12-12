import { after, NextResponse } from "next/server";
import { z } from "zod";
import { buildSoftrApp } from "@/lib/claude";
import { softrTokenFor } from "@/lib/softr-token";
import { ownedProject } from "@/lib/session";
import { log, store } from "@/lib/store";
import { toPublic } from "@/lib/types";

// The build runs after the response; give it the longest window the host allows.
export const maxDuration = 800;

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

  const plan = p.plan;
  const updated = await store.update(id, { status: "building", error: null, buildLog: [], founderName: founder.data.name, founderEmail: founder.data.email });
  await log(id, "Starting build");

  after(async () => {
    try {
      const result = await buildSoftrApp(plan, founder.data, token, (line) => log(id, line));
      await store.update(id, {
        status: result.applicationId ? "built" : "failed",
        softrAppId: result.applicationId,
        softrStudioUrl: result.studioUrl,
        softrDatabaseId: result.databaseId,
        bookingsTableId: result.bookingsTableId,
        previewUrl: result.previewUrl,
        error: result.applicationId ? null : "The build finished without an app. " + result.summary,
      });
      await log(id, result.summary || "Build finished");
    } catch (e) {
      await store.update(id, { status: "failed", error: e instanceof Error ? e.message : String(e) });
    }
  });

  return NextResponse.json(toPublic(updated), { status: 202 });
}
