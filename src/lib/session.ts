import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { store } from "./store";
import { authEnabled } from "./supabase/config";
import { supabaseServer } from "./supabase/server";

const DEV_COOKIE = "foundit_uid";

export interface CurrentUser {
  id: string;
  email: string | null;
}

/**
 * The signed-in founder (Supabase Auth, email code), or null if signed out.
 * Without Supabase settings (local dev only) everyone gets an anonymous cookie id.
 */
export async function currentUser(): Promise<CurrentUser | null> {
  if (authEnabled) {
    const supabase = await supabaseServer();
    const { data } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (!claims?.sub) return null;
    return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
  }
  if (process.env.NODE_ENV === "production") return null; // never run signed-out in production
  const jar = await cookies();
  let id = jar.get(DEV_COOKIE)?.value;
  if (!id) {
    id = randomUUID();
    jar.set(DEV_COOKIE, id, { httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365, path: "/" });
  }
  return { id, email: null };
}

/** Load a project and check the caller owns it. */
export async function ownedProject(id: string) {
  const user = await currentUser();
  if (!user) return null;
  const p = await store.get(id);
  if (!p || p.ownerId !== user.id) return null;
  return p;
}
