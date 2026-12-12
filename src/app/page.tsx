"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { PublicProject } from "@/lib/types";

const STATUS_LABEL: Record<string, string> = {
  interviewing: "Telling FoundIt about it",
  planned: "Plan ready to review",
  approved: "Ready to build",
  building: "Building…",
  built: "Built, ready to launch",
  published: "Live",
  failed: "Needs attention",
};

export default function Home() {
  const router = useRouter();
  const [projects, setProjects] = useState<PublicProject[]>([]);
  const [starting, setStarting] = useState(false);
  const [me, setMe] = useState<{ signedIn: boolean; email: string | null; authEnabled: boolean } | null>(null);

  useEffect(() => {
    fetch("/api/me").then((r) => r.json()).then(setMe).catch(() => {});
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : []))
      .then(setProjects)
      .catch(() => {});
  }, []);

  async function start() {
    setStarting(true);
    const res = await fetch("/api/projects", { method: "POST" });
    if (res.status === 401) return router.push("/login");
    const p: PublicProject = await res.json();
    router.push(`/p/${p.id}`);
  }

  return (
    <main className="flex flex-1 flex-col px-6 py-10">
      <div className="flex items-center gap-2 text-teal-700">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-teal-700 font-bold text-white">F!</span>
        <span className="text-lg font-semibold">FoundIt!</span>
        {me?.authEnabled && (
          <div className="ml-auto text-sm">
            {me.signedIn ? (
              <form action="/auth/signout" method="post">
                <button className="text-stone-500 underline">Sign out</button>
              </form>
            ) : (
              <Link href="/login" className="font-semibold text-teal-700">Sign in</Link>
            )}
          </div>
        )}
      </div>

      <h1 className="mt-10 text-4xl font-bold leading-tight tracking-tight">
        Your service business, live this week.
      </h1>
      <p className="mt-4 text-lg text-stone-600">
        Tutoring, coaching, cleaning, training. Tell FoundIt about your idea and it writes your plan and builds your booking
        website, customer logins and database. No code.
      </p>

      <button
        onClick={start}
        disabled={starting}
        className="mt-8 rounded-2xl bg-teal-700 px-6 py-4 text-lg font-semibold text-white shadow-sm active:scale-[0.99] disabled:opacity-60"
      >
        {starting ? "Starting…" : "Start my business"}
      </button>

      <ol className="mt-10 space-y-3 text-stone-700">
        {["Answer 6 quick questions", "Review your one-page plan", "FoundIt builds your booking site", "Tap launch and share your link"].map(
          (s, i) => (
            <li key={s} className="flex items-center gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-teal-100 text-sm font-semibold text-teal-800">
                {i + 1}
              </span>
              {s}
            </li>
          ),
        )}
      </ol>

      {projects.length > 0 && (
        <section className="mt-12">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-500">Your businesses</h2>
          <ul className="mt-3 space-y-2">
            {projects.map((p) => (
              <li key={p.id}>
                <Link href={`/p/${p.id}`} className="block rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
                  <div className="font-semibold">{p.plan?.businessName ?? "New business"}</div>
                  <div className="text-sm text-stone-500">{STATUS_LABEL[p.status]}</div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
