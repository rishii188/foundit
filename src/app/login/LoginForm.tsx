"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

/** Passwordless sign-in: the founder enters their email, then taps the link Supabase emails them (or types a code, once custom email is set up). */
export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const rawNext = params.get("next");
  const next = rawNext?.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";
  const linkFailed = params.get("error") === "link";
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email: email.trim(),
      options: {
        shouldCreateUser: true,
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    setBusy(false);
    if (error) return setErr(error.message);
    setStep("code");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabaseBrowser().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    setBusy(false);
    if (error) return setErr("That code didn't work. Check it, or send a new one.");
    router.replace(next);
    router.refresh();
  }

  const input = "w-full rounded-2xl border border-stone-300 bg-white px-4 py-4 text-lg outline-none focus:border-teal-700";
  const button = "w-full rounded-2xl bg-teal-700 px-6 py-4 text-lg font-semibold text-white disabled:opacity-60";

  return (
    <main className="flex flex-1 flex-col px-6 py-10">
      <div className="flex items-center gap-2 text-teal-700">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-teal-700 font-bold text-white">F!</span>
        <span className="text-lg font-semibold">FoundIt!</span>
      </div>
      <h1 className="mt-10 text-3xl font-bold tracking-tight">{step === "email" ? "Sign in" : "Check your email"}</h1>

      {step === "email" ? (
        <form onSubmit={sendCode} className="mt-6 space-y-4">
          <p className="text-stone-600">We&apos;ll email you a sign-in link. No password needed.</p>
          {linkFailed && <p className="text-red-700">That link expired or was opened in a different browser. Send a new one.</p>}
          <input type="email" required autoComplete="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
          <button disabled={busy} className={button}>{busy ? "Sending…" : "Email me a sign-in link"}</button>
        </form>
      ) : (
        <form onSubmit={verify} className="mt-6 space-y-4">
          <p className="text-stone-600">
            We sent a sign-in link to <strong>{email}</strong>. Open it on this device. If the email shows a code instead, enter it here.
          </p>
          <input required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,10}" placeholder="Code (optional)" value={code} onChange={(e) => setCode(e.target.value)} className={`${input} tracking-widest`} />
          <button disabled={busy} className={button}>{busy ? "Checking…" : "Sign in"}</button>
          <button type="button" onClick={() => setStep("email")} className="w-full py-2 text-stone-600 underline">Use a different email</button>
        </form>
      )}
      {err && <p className="mt-4 text-red-700">{err}</p>}
    </main>
  );
}
