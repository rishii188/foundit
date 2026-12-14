"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { BusinessPlan, PublicProject } from "@/lib/types";
import TeamView from "./TeamView";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export default function ProjectView() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<PublicProject | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setProject(await api<PublicProject>(`/api/projects/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    let alive = true;
    api<PublicProject>(`/api/projects/${id}`)
      .then((p) => alive && setProject(p))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [id]);

  // Poll while building.
  useEffect(() => {
    if (project?.status !== "building") return;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [project?.status, reload]);

  if (error) return <Shell><p className="text-red-700">{error}</p></Shell>;
  if (!project) return <Shell><p className="text-stone-500">Loading…</p></Shell>;

  const title = project.plan?.businessName ?? "Your new business";
  return (
    <Shell title={title}>
      {project.status === "interviewing" && <Interview project={project} onChange={setProject} />}
      {project.status === "planned" && project.plan && <PlanReview project={project} onChange={setProject} />}
      {["approved", "building", "failed"].includes(project.status) && <Build project={project} onChange={setProject} />}
      {["built", "published"].includes(project.status) && <Dashboard project={project} onChange={setProject} />}
    </Shell>
  );
}

function Shell({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-stone-200 bg-stone-50/90 px-4 py-3 backdrop-blur">
        <Link href="/" className="grid h-8 w-8 place-items-center rounded-lg bg-teal-700 text-sm font-bold text-white">F!</Link>
        <span className="truncate font-semibold">{title ?? "FoundIt!"}</span>
      </header>
      <div className="flex flex-1 flex-col px-4 py-4">{children}</div>
    </main>
  );
}

// ---------------- Interview ----------------
function Interview({ project, onChange }: { project: PublicProject; onChange: (p: PublicProject) => void }) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const send = useCallback(
    async (message?: string) => {
      setBusy(true);
      setErr(null);
      try {
        const r = await api<{ project: PublicProject; done: boolean }>(`/api/projects/${project.id}/interview`, {
          method: "POST",
          body: JSON.stringify(message ? { message } : {}),
        });
        onChange(r.project);
        setDone(r.done);
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [project.id, onChange],
  );

  useEffect(() => {
    if (!started.current && project.interview.length === 0) {
      started.current = true;
      send();
    }
  }, [project.interview.length, send]);

  useEffect(() => bottom.current?.scrollIntoView({ behavior: "smooth" }), [project.interview.length, busy]);

  async function writePlan() {
    setBusy(true);
    setErr(null);
    try {
      onChange(await api<PublicProject>(`/api/projects/${project.id}/plan`, { method: "POST" }));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex-1 space-y-3 pb-4">
        {project.interview.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex"}>
            <div
              className={
                "max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 " +
                (m.role === "user" ? "bg-teal-700 text-white" : "bg-white shadow-sm ring-1 ring-stone-200")
              }
            >
              {m.content}
            </div>
          </div>
        ))}
        {busy && <div className="text-sm text-stone-500">FoundIt is thinking…</div>}
        {err && <div className="text-sm text-red-700">{err}</div>}
        <div ref={bottom} />
      </div>

      {done ? (
        <button onClick={writePlan} disabled={busy} className="rounded-2xl bg-teal-700 px-6 py-4 font-semibold text-white disabled:opacity-60">
          {busy ? "Writing your plan… (about a minute)" : "Write my plan"}
        </button>
      ) : (
        <form
          className="sticky bottom-0 flex gap-2 bg-stone-50 pb-[env(safe-area-inset-bottom)] pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            const msg = input.trim();
            if (!msg || busy) return;
            setInput("");
            onChange({ ...project, interview: [...project.interview, { role: "user", content: msg }] });
            send(msg);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your answer…"
            className="flex-1 rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none focus:border-teal-600"
          />
          <button disabled={busy || !input.trim()} className="rounded-2xl bg-teal-700 px-5 font-semibold text-white disabled:opacity-50">
            Send
          </button>
        </form>
      )}
    </div>
  );
}

// ---------------- Plan review ----------------
function PlanReview({ project, onChange }: { project: PublicProject; onChange: (p: PublicProject) => void }) {
  const [plan, setPlan] = useState<BusinessPlan>(project.plan!);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof BusinessPlan>(k: K, v: BusinessPlan[K]) => setPlan({ ...plan, [k]: v });

  async function approve() {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/projects/${project.id}/plan`, { method: "PUT", body: JSON.stringify(plan) });
      onChange(await api<PublicProject>(`/api/projects/${project.id}/approve`, { method: "POST" }));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 pb-28">
      <p className="text-stone-600">Here&apos;s your plan. Tap any text to change it, then approve.</p>
      <Card title="Business">
        <Field label="Name" value={plan.businessName} onChange={(v) => set("businessName", v)} />
        <Field label="Tagline" value={plan.tagline} onChange={(v) => set("tagline", v)} />
        <Field label="What you do" value={plan.summary} onChange={(v) => set("summary", v)} multiline />
        <Field label="Who it's for" value={plan.targetCustomer} onChange={(v) => set("targetCustomer", v)} multiline />
        <Field label="Where" value={plan.location} onChange={(v) => set("location", v)} />
        <Field label="When customers can book" value={plan.availability} onChange={(v) => set("availability", v)} />
      </Card>

      <Card title="Services">
        {plan.services.map((s, i) => (
          <div key={i} className="space-y-2 rounded-xl bg-stone-50 p-3">
            <Field label="Service" value={s.name} onChange={(v) => set("services", plan.services.map((x, j) => (j === i ? { ...x, name: v } : x)))} />
            <Field label="Description" value={s.description} multiline onChange={(v) => set("services", plan.services.map((x, j) => (j === i ? { ...x, description: v } : x)))} />
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Minutes" value={s.durationMinutes} onChange={(v) => set("services", plan.services.map((x, j) => (j === i ? { ...x, durationMinutes: v } : x)))} />
              <NumberField label="Price ($)" value={s.priceUsd} onChange={(v) => set("services", plan.services.map((x, j) => (j === i ? { ...x, priceUsd: v } : x)))} />
            </div>
          </div>
        ))}
      </Card>

      <Card title="Website words">
        <Field label="Headline" value={plan.website.heroHeadline} onChange={(v) => set("website", { ...plan.website, heroHeadline: v })} />
        <Field label="Subheadline" value={plan.website.heroSubheadline} multiline onChange={(v) => set("website", { ...plan.website, heroSubheadline: v })} />
        <Field label="About" value={plan.website.aboutText} multiline onChange={(v) => set("website", { ...plan.website, aboutText: v })} />
        <Field label="Button" value={plan.website.callToAction} onChange={(v) => set("website", { ...plan.website, callToAction: v })} />
      </Card>

      <Card title="Your first 10 steps">
        <ol className="list-decimal space-y-1 pl-5 text-stone-700">
          {plan.firstSteps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      </Card>

      {err && <p className="text-sm text-red-700">{err}</p>}
      <div className="fixed inset-x-0 bottom-0 mx-auto max-w-md border-t border-stone-200 bg-stone-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button onClick={approve} disabled={busy} className="w-full rounded-2xl bg-teal-700 px-6 py-4 font-semibold text-white disabled:opacity-60">
          {busy ? "Saving…" : "Approve plan"}
        </button>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, value, onChange, multiline }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean }) {
  const cls = "mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 outline-none focus:border-teal-600";
  return (
    <label className="block text-sm text-stone-500">
      {label}
      {multiline ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={3} className={cls + " text-base text-stone-900"} />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} className={cls + " text-base text-stone-900"} />
      )}
    </label>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-sm text-stone-500">
      {label}
      <input
        type="number"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-base text-stone-900 outline-none focus:border-teal-600"
      />
    </label>
  );
}

// ---------------- Build ----------------
function Build({ project, onChange }: { project: PublicProject; onChange: (p: PublicProject) => void }) {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(project.founderName ?? "");
  const [email, setEmail] = useState(project.founderEmail ?? "");
  // Default the owner email to the founder's FoundIt sign-in email.
  useEffect(() => {
    if (email) return;
    fetch("/api/me").then((r) => r.json()).then((me: { email: string | null }) => me.email && setEmail((e) => e || me.email!)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [err, setErr] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setErr(null);
    try {
      onChange(await api<PublicProject>(`/api/projects/${project.id}/build`, { method: "POST", body: JSON.stringify({ name, email }) }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (project.status === "building") {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
          <div className="flex items-center gap-3">
            <span className="h-3 w-3 animate-pulse rounded-full bg-teal-600" />
            <span className="font-semibold">Building your booking site</span>
          </div>
          <p className="mt-2 text-sm text-stone-600">This takes 10 to 20 minutes. You can close the app; we&apos;ll keep going.</p>
        </div>
        <ul className="space-y-1 text-sm text-stone-600">
          {project.buildLog.slice(-12).map((l, i) => <li key={i}>• {l.message}</li>)}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {project.status === "failed" && (
        <div className="rounded-2xl bg-red-50 p-4 text-sm text-red-800 ring-1 ring-red-200">
          The last build didn&apos;t finish: {project.error}
        </div>
      )}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
        <h2 className="font-semibold">Ready to build {project.plan?.businessName}</h2>
        <p className="mt-2 text-stone-600">
          FoundIt will create your website, services list, booking form, customer logins and a bookings dashboard. Nothing goes live
          until you tap Launch.
        </p>
      </div>
      <Card title="Your owner login">
        <p className="text-sm text-stone-600">You&apos;ll sign in to your site with this email to manage bookings.</p>
        <Field label="Your name" value={name} onChange={setName} />
        <label className="block text-sm text-stone-500">
          Email
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-base text-stone-900 outline-none focus:border-teal-600"
          />
        </label>
      </Card>
      {err && <p className="text-sm text-red-700">{err}</p>}
      <button onClick={start} disabled={busy || !name.trim() || !email.trim()} className="rounded-2xl bg-teal-700 px-6 py-4 font-semibold text-white disabled:opacity-60">
        {project.status === "failed" ? "Try again" : "Build my site"}
      </button>
    </div>
  );
}

// ---------------- Dashboard ----------------
type Booking = { id: string; customerName: string; customerEmail: string; service: string; when: string; status: string; notes: string };

function Dashboard({ project, onChange }: { project: PublicProject; onChange: (p: PublicProject) => void }) {
  const plan = project.plan!;
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [launching, setLaunching] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"team" | "business">("team");

  useEffect(() => {
    let alive = true;
    api<Booking[]>(`/api/projects/${project.id}/bookings`)
      .then((b) => alive && setBookings(b))
      .catch(() => alive && setBookings([]));
    return () => {
      alive = false;
    };
  }, [project.id]);

  async function launch() {
    setLaunching(true);
    setErr(null);
    try {
      onChange(await api<PublicProject>(`/api/projects/${project.id}/publish`, { method: "POST" }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLaunching(false);
    }
  }

  const live = project.status === "published";
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-teal-700 p-5 text-white">
        <div className="text-sm opacity-80">{live ? "Live" : "Built, not live yet"}</div>
        <div className="mt-1 text-xl font-semibold">{plan.businessName}</div>
        <div className="mt-4 flex flex-wrap gap-2">
          {live && project.liveUrl && (
            <>
              <a href={project.liveUrl} className="rounded-xl bg-white px-4 py-2 font-semibold text-teal-800">Open site</a>
              <button
                onClick={() => navigator.share?.({ title: plan.businessName, url: project.liveUrl! }) ?? navigator.clipboard.writeText(project.liveUrl!)}
                className="rounded-xl bg-teal-600 px-4 py-2 font-semibold"
              >
                Share link
              </button>
            </>
          )}
          {!live && project.previewUrl && (
            <a href={project.previewUrl} className="rounded-xl bg-white px-4 py-2 font-semibold text-teal-800">Preview</a>
          )}
          {!live && (
            <button onClick={launch} disabled={launching} className="rounded-xl bg-amber-400 px-4 py-2 font-semibold text-stone-900 disabled:opacity-60">
              {launching ? "Launching…" : "Launch my site"}
            </button>
          )}
        </div>
        {err && <p className="mt-3 text-sm text-red-100">{err}</p>}
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-stone-200 p-1 text-sm font-semibold">
        {(["team", "business"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={"rounded-xl py-2 " + (tab === t ? "bg-white shadow-sm" : "text-stone-600")}>
            {t === "team" ? "Your AI team" : "Bookings"}
          </button>
        ))}
      </div>

      {tab === "team" && <TeamView project={project} />}

      {tab === "business" && (
      <>
      <Card title="Bookings">
        {bookings === null && <p className="text-sm text-stone-500">Loading…</p>}
        {bookings?.length === 0 && <p className="text-sm text-stone-500">No bookings yet. Share your link to get your first one.</p>}
        <ul className="divide-y divide-stone-100">
          {bookings?.map((b) => (
            <li key={b.id} className="py-3">
              <div className="flex justify-between gap-2">
                <span className="font-medium">{b.customerName || b.customerEmail || "Customer"}</span>
                <span className="text-sm text-stone-500">{b.status}</span>
              </div>
              <div className="text-sm text-stone-600">{[b.service, formatWhen(b.when)].filter(Boolean).join(" · ")}</div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="This week">
        <ol className="list-decimal space-y-1 pl-5 text-stone-700">
          {plan.firstSteps.slice(0, 5).map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      </Card>
      </>
      )}
    </div>
  );
}

/** "Mon, Dec 15, 4:00 PM" in the founder's own time zone. */
function formatWhen(iso: string) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
