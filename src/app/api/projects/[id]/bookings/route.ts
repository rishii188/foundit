import { NextResponse } from "next/server";
import { ownedProject } from "@/lib/session";
import { listBookings } from "@/lib/softr";
import { softrTokenFor } from "@/lib/softr-token";

/** The founder's bookings, read straight from their Softr table. */
export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[id]/bookings">) {
  const { id } = await ctx.params;
  const p = await ownedProject(id);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const token = softrTokenFor(p);
  if (!token || !p.softrDatabaseId || !p.bookingsTableId) return NextResponse.json([]);
  return NextResponse.json(await listBookings(token, p.softrDatabaseId, p.bookingsTableId));
}
