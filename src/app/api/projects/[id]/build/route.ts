import { after, NextResponse } from "next/server";
import { buildSoftrApp } from "@/lib/claude";
import { decrypt } from "@/lib/crypto";
import { ownedProject } from "@/lib/session";
import { log, store } from "@/lib/store";
import { toPublic } from "@/lib/types";

// The build runs after the response; give it the longest window the host allows.
export const maxDuration = 800;

/** Start building the founder's Softr app. Poll GET /api/projects/[id] for progress. */
export async function POST(_req: Request, ctx: RouteContext<"/api/projects/[id]/build">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!p.plan || !["approved", "failed"].includes(p.status)) {
    return NextResponse.json({ error: "Approve the plan first" }, { status: 409 });
  }
  // Pilot: founders' apps live in FoundIt's workspace. A per-founder token wins if set.
  const token = p.softrTokenEnc ? decrypt(p.softrTokenEnc) : process.env.SOFTR_PLATFORM_TOKEN;
  if (!token) return NextResponse.json({ error: "Softr is not connected" }, { status: 500 });

  const plan = p.plan;
  const updated = await store.update(id, { status: "building", error: null, buildLog: [] });
  await log(id, "Starting build");

  after(async () => {
    try {
      const result = await buildSoftrApp(plan, token, (line) => log(id, line));
      await store.update(id, {
        status: result.applicationId ? "built" : "failed",
        softrAppId: result.applicationId,
        softrStudioUrl: result.studioUrl,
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
