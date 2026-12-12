import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { store } from "./store";

const COOKIE = "foundit_uid";

/**
 * TEMPORARY identity: an anonymous id in an httpOnly cookie.
 * Replaced by Supabase Auth (email code / Google) in the auth step.
 */
export async function currentUserId(): Promise<string> {
  const jar = await cookies();
  let id = jar.get(COOKIE)?.value;
  if (!id) {
    id = randomUUID();
    jar.set(COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365, path: "/" });
  }
  return id;
}

/** Load a project and check the caller owns it. */
export async function ownedProject(id: string) {
  const uid = await currentUserId();
  const p = await store.get(id);
  if (!p || p.ownerId !== uid) return null;
  return p;
}
