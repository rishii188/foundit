import { connection, NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { authEnabled } from "@/lib/supabase/config";

/** Who is signed in (for the UI). */
export async function GET() {
  await connection(); // per-request, never prerendered
  const user = await currentUser();
  return NextResponse.json({ signedIn: Boolean(user), email: user?.email ?? null, authEnabled });
}
