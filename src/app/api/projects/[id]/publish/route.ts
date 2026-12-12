import { NextResponse } from "next/server";
import { ownedProject } from "@/lib/session";
import { callSoftrTool } from "@/lib/softr";
import { softrTokenFor } from "@/lib/softr-token";
import { log, store } from "@/lib/store";
import { toPublic } from "@/lib/types";

export const maxDuration = 300;

// Shape of Softr's application_publish_status (checked 2026-12-12):
// { state: "IDLE" | ..., error, liveUrl, hostnames: string[], next }
type PublishStatus = { state?: string; error?: unknown; liveUrl?: string | null; hostnames?: string[] };

/** The founder tapped Launch: publish their Softr app and record its live URL. */
export async function POST(_req: Request, ctx: RouteContext<"/api/projects/[id]/publish">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!p.softrAppId || !["built", "published"].includes(p.status)) {
    return NextResponse.json({ error: "Build the site first" }, { status: 409 });
  }
  const token = softrTokenFor(p);
  if (!token) return NextResponse.json({ error: "Softr is not connected" }, { status: 500 });

  await callSoftrTool(token, "application_publish", { applicationId: p.softrAppId });
  // Wait for it to go live (up to ~3 minutes).
  let info: PublishStatus = {};
  for (let i = 0; i < 36; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    info = await callSoftrTool<PublishStatus>(token, "application_publish_status", { applicationId: p.softrAppId });
    if (typeof info !== "object" || info === null) info = {};
    if (info.error || /fail|error/i.test(info.state ?? "")) {
      await log(id, "Publishing failed");
      return NextResponse.json({ error: "Softr couldn't publish the site. Try again in a minute." }, { status: 502 });
    }
    if (info.liveUrl) break;
  }
  const host = info.hostnames?.[0];
  const liveUrl = info.liveUrl ?? (host ? `https://${host}` : null);
  if (!liveUrl) return NextResponse.json({ error: "Publishing is taking longer than usual. Check back in a few minutes." }, { status: 504 });
  await log(id, "Published");
  const updated = await store.update(id, { status: "published", liveUrl });
  return NextResponse.json(toPublic(updated));
}
