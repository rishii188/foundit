"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

/** The emailed sign-in link lands here with the session in the URL fragment. */
export default function Confirm() {
  const router = useRouter();
  const params = useSearchParams();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const raw = params.get("next");
    const next = raw?.startsWith("/") && !raw.startsWith("//") ? raw : "/";
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    // Drop the tokens from the address bar and history right away.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    (async () => {
      if (!access_token || !refresh_token) return setFailed(true);
      const { error } = await supabaseBrowser().auth.setSession({ access_token, refresh_token });
      if (error) return setFailed(true);
      router.replace(next);
      router.refresh();
    })();
  }, [params, router]);

  return (
    <main className="flex flex-1 flex-col px-6 py-10">
      {failed ? (
        <>
          <h1 className="text-2xl font-bold">That link didn&apos;t work</h1>
          <p className="mt-3 text-stone-600">Sign-in links work once and expire after an hour. Send yourself a fresh one.</p>
          <a href="/login" className="mt-6 rounded-2xl bg-teal-700 px-6 py-4 text-center text-lg font-semibold text-white">Back to sign in</a>
        </>
      ) : (
        <p className="text-stone-600">Signing you in…</p>
      )}
    </main>
  );
}
