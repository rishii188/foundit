import { NextResponse } from "next/server";
import { store } from "@/lib/store";
import { dailyKey } from "@/lib/team";

/**
 * Vercel Cron (see vercel.json): once a day, every live business gets its morning reports.
 * Each project runs in its own function call so one slow business can't time out the rest.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const origin = new URL(req.url).origin;
  const projects = await store.listPublished();
  await Promise.allSettled(
    projects.map((p) =>
      fetch(`${origin}/api/projects/${p.id}/team/daily`, { method: "POST", headers: { "x-foundit-key": dailyKey(p.id) } }),
    ),
  );
  return NextResponse.json({ started: projects.length });
}
