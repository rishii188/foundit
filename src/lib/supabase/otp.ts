import { createClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config";

/**
 * Sends the sign-in email using Supabase's implicit flow, so the link works on any
 * device (PKCE links only work in the browser that asked for them, and founders often
 * request on a laptop and tap the email on their phone). /auth/confirm finishes it.
 */
export function sendSignInLink(email: string, redirectTo: string) {
  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: redirectTo } });
}
