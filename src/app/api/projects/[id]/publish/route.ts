import { NextResponse } from "next/server";
import { ownedProject } from "@/lib/session";
import { callSoftrTool } from "@/lib/softr";
import { softrTokenFor } from "@/lib/softr-token";
import { log, store } from "@/lib/store";
import { toPublic } from "@/lib/types";

export const maxDuration = 300;

type AppInfo = { url?: string; publishedUrl?: string; domain?: string; subdomain?: string; status?: string };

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
  let info: AppInfo = {};
  for (let i = 0; i < 36; i++) {
    info = await callSoftrTool<AppInfo>(token, "application_publish_status", { applicationId: p.softrAppId });
    if (typeof info === "object" && /live/i.test(String(info.status ?? ""))) break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  const liveUrl =
    info.publishedUrl ?? info.url ?? (info.domain ? `https://${info.domain}` : info.subdomain ? `https://${info.subdomain}.softr.app` : null);
  await log(id, "Published");
  const updated = await store.update(id, { status: "published", liveUrl });
  return NextResponse.json(toPublic(updated));
}
