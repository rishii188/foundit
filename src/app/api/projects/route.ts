import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/session";
import { store } from "@/lib/store";
import { toPublic } from "@/lib/types";

export async function GET() {
  const uid = await currentUserId();
  const projects = await store.listByOwner(uid);
  return NextResponse.json(projects.map(toPublic));
}

export async function POST() {
  const uid = await currentUserId();
  const p = await store.create(uid);
  return NextResponse.json(toPublic(p), { status: 201 });
}
