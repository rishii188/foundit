import { NextResponse } from "next/server";
import { z } from "zod";
import { interviewTurn } from "@/lib/claude";
import { ownedProject } from "@/lib/session";
import { store } from "@/lib/store";
import { toPublic } from "@/lib/types";

const Body = z.object({ message: z.string().trim().max(2000).optional() });

/** Send the founder's answer (or nothing, to start) and get FoundIt's next question. */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[id]/interview">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (p.status !== "interviewing") return NextResponse.json({ error: "Interview is finished" }, { status: 409 });

  const body = Body.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ error: "Invalid message" }, { status: 400 });

  const history = [...p.interview];
  if (body.data.message) history.push({ role: "user", content: body.data.message });
  if (history.length > 40) return NextResponse.json({ error: "Interview too long" }, { status: 400 });

  const turn = await interviewTurn(history);
  history.push({ role: "assistant", content: turn.reply });
  const updated = await store.update(id, { interview: history });
  return NextResponse.json({ project: toPublic(updated), done: turn.done });
}
