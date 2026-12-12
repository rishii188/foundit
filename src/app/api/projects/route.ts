import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { store } from "@/lib/store";
import { toPublic } from "@/lib/types";

const signedOut = () => NextResponse.json({ error: "Sign in first" }, { status: 401 });

export async function GET() {
  const user = await currentUser();
  if (!user) return signedOut();
  const projects = await store.listByOwner(user.id);
  return NextResponse.json(projects.map(toPublic));
}

export async function POST() {
  const user = await currentUser();
  if (!user) return signedOut();
  const p = await store.create(user.id);
  return NextResponse.json(toPublic(p), { status: 201 });
}
