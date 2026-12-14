"use client";

import { useEffect, useRef, useState } from "react";
import type { ItemStatus, PublicProject, Team, TeamChatMessage, WorkerId, WorkerReport } from "@/lib/types";

const WORKERS: Array<{ id: WorkerId; name: string; role: string; color: string }> = [
  { id: "marketing", name: "Marketing", role: "Posts, listings, outreach and reviews", color: "bg-rose-600" },
  { id: "bookings", name: "Bookings", role: "Confirmations, reminders and follow-ups", color: "bg-sky-700" },
  { id: "money", name: "Money", role: "Revenue, pricing and admin", color: "bg-amber-600" },
];
const workerName = (id?: WorkerId) => WORKERS.find((w) => w.id === id)?.name ?? "Your team";

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

/** The founder's AI team: one card per worker, their latest drafts, and a team chat. */
export default function TeamView({ project }: { project: PublicProject }) {
  const [team, setTeam] = useState<Team | null>(null);
  const [running, setRunning] = useState<Partial<Record<WorkerId, boolean>>>({});
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<Team>(`/api/projects/${project.id}/team`)
      .then((t) => {
        if (!alive) return;
        setTeam(t);
        // Morning reports need the founder's time zone.
        if (t.timeZone !== tz()) {
          api<Team>(`/api/projects/${project.id}/team`, { method: "PATCH", body: JSON.stringify({ timeZone: tz() }) }).catch(() => {});
        }
      })
      .catch((e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [project.id]);

  async function run(worker: WorkerId) {
    setRunning((r) => ({ ...r, [worker]: true }));
    setErr(null);
    try {
      const report = await api<WorkerReport>(`/api/projects/${project.id}/team/run`, {
        method: "POST",
        body: JSON.stringify({ worker, timeZone: tz() }),
      });
      setTeam((t) => (t ? { ...t, reports: [report, ...t.reports] } : t));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRunning((r) => ({ ...r, [worker]: false }));
    }
  }

  async function setItem(reportId: string, itemId: string, status: ItemStatus) {
    setTeam((t) =>
      t && {
        ...t,
        reports: t.reports.map((r) => (r.id !== reportId ? r : { ...r, items: r.items.map((i) => (i.id === itemId ? { ...i, status } : i)) })),
      },
    );
    await api(`/api/projects/${project.id}/team`, { method: "PATCH", body: JSON.stringify({ item: { reportId, itemId, status } }) }).catch(() => {});
  }

  if (!team) return <p className="text-sm text-stone-500">{err ?? "Loading your team…"}</p>;

  const live = project.status === "published";
  return (
    <div className="space-y-4 pb-6">
      <p className="text-sm text-stone-600">
        Your team writes drafts for you{live ? " every morning" : ""}. Nothing is sent or posted until you copy or share it.
      </p>
      {err && <p className="text-sm text-red-700">{err}</p>}
      {WORKERS.map((w) => (
        <WorkerCard
          key={w.id}
          worker={w}
          report={team.reports.find((r) => r.worker === w.id) ?? null}
          running={Boolean(running[w.id])}
          onRun={() => run(w.id)}
          onItem={setItem}
        />
      ))}
      <AskTeam projectId={project.id} chat={team.chat} onChat={(chat) => setTeam((t) => t && { ...t, chat })} />
    </div>
  );
}

function WorkerCard({
  worker,
  report,
  running,
  onRun,
  onItem,
}: {
  worker: (typeof WORKERS)[number];
  report: WorkerReport | null;
  running: boolean;
  onRun: () => void;
  onItem: (reportId: string, itemId: string, status: ItemStatus) => void;
}) {
  const [showDone, setShowDone] = useState(false);
  const open = report?.items.filter((i) => i.status === "new") ?? [];
  const closed = report?.items.filter((i) => i.status !== "new") ?? [];
  return (
    <section className="rounded-2xl bg-white shadow-sm ring-1 ring-stone-200">
      <div className="flex items-center gap-3 p-4">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full font-bold text-white ${worker.color}`}>{worker.name[0]}</span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{worker.name}</div>
          <div className="truncate text-sm text-stone-500">{worker.role}</div>
        </div>
        <button onClick={onRun} disabled={running} className="rounded-xl bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
          {running ? "Working…" : report ? "Run again" : "Start"}
        </button>
      </div>

      {running && <p className="px-4 pb-4 text-sm text-stone-500">{worker.name} is looking at your business. This takes about a minute.</p>}
      {!running && !report && <p className="px-4 pb-4 text-sm text-stone-500">Tap Start for your first report.</p>}

      {report && (
        <div className="space-y-3 border-t border-stone-100 p-4">
          <div>
            <div className="font-medium">{report.headline}</div>
            <div className="mt-1 text-sm text-stone-600">{report.summary}</div>
            <div className="mt-1 text-xs text-stone-400">{new Date(report.createdAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}</div>
          </div>
          {report.metrics.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {report.metrics.map((m) => (
                <div key={m.label} className="rounded-xl bg-stone-50 p-2 text-center">
                  <div className="text-lg font-semibold">{m.value}</div>
                  <div className="text-xs text-stone-500">{m.label}</div>
                </div>
              ))}
            </div>
          )}
          {open.length === 0 && <p className="text-sm text-stone-500">All done. Nice work.</p>}
          <ul className="space-y-2">
            {open.map((i) => (
              <ItemCard key={i.id} item={i} onStatus={(s) => onItem(report.id, i.id, s)} />
            ))}
          </ul>
          {closed.length > 0 && (
            <button onClick={() => setShowDone(!showDone)} className="text-sm text-teal-700">
              {showDone ? "Hide" : "Show"} {closed.length} done
            </button>
          )}
          {showDone && (
            <ul className="space-y-2 opacity-60">
              {closed.map((i) => (
                <ItemCard key={i.id} item={i} onStatus={(s) => onItem(report.id, i.id, s)} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

const KIND_LABEL: Record<string, string> = { post: "Post", message: "Message", email: "Email", task: "To do", tip: "Tip" };

function ItemCard({ item, onStatus }: { item: WorkerReport["items"][number]; onStatus: (s: ItemStatus) => void }) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const draft = ["post", "message", "email"].includes(item.kind);
  const email = item.to.match(/[^\s<>()]+@[^\s<>()]+\.[a-z]{2,}/i)?.[0];

  async function copy() {
    await navigator.clipboard.writeText(item.body).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  async function share() {
    if (navigator.share) await navigator.share({ text: item.body }).catch(() => {});
    else await copy();
  }

  return (
    <li className="rounded-xl bg-stone-50 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{item.title}</span>
        <span className="shrink-0 text-xs text-stone-500">{[KIND_LABEL[item.kind], item.channel.toLowerCase() === item.kind ? "" : item.channel].filter(Boolean).join(" · ")}</span>
      </div>
      {item.to && <div className="text-xs text-stone-500">To {item.to}</div>}
      {item.subject && <div className="mt-1 text-sm font-medium text-stone-700">Subject: {item.subject}</div>}
      <p onClick={() => setExpanded(!expanded)} className={"mt-1 whitespace-pre-wrap text-sm text-stone-700 " + (expanded ? "" : "line-clamp-4")}>
        {item.body}
      </p>
      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        {draft && (
          <button onClick={copy} className="rounded-lg bg-white px-3 py-1.5 font-medium ring-1 ring-stone-200">
            {copied ? "Copied" : "Copy"}
          </button>
        )}
        {draft && !email && (
          <button onClick={share} className="rounded-lg bg-white px-3 py-1.5 font-medium ring-1 ring-stone-200">
            Share
          </button>
        )}
        {email && (
          <a
            href={`mailto:${email}?subject=${encodeURIComponent(item.subject)}&body=${encodeURIComponent(item.body)}`}
            className="rounded-lg bg-white px-3 py-1.5 font-medium ring-1 ring-stone-200"
          >
            Open in email
          </a>
        )}
        {item.status === "new" ? (
          <>
            <button onClick={() => onStatus("done")} className="rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white">
              Done
            </button>
            <button onClick={() => onStatus("dismissed")} className="px-2 py-1.5 text-stone-500">
              Skip
            </button>
          </>
        ) : (
          <button onClick={() => onStatus("new")} className="px-2 py-1.5 text-stone-500">
            Undo
          </button>
        )}
      </div>
    </li>
  );
}

function AskTeam({ projectId, chat, onChat }: { projectId: string; chat: TeamChatMessage[]; onChat: (c: TeamChatMessage[]) => void }) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (busy || chat.length) bottom.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chat.length, busy]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const message = input.trim();
    if (!message || busy) return;
    setInput("");
    setBusy(true);
    setErr(null);
    const withQuestion = [...chat, { role: "user" as const, content: message, at: new Date().toISOString() }];
    onChat(withQuestion);
    try {
      const answer = await api<TeamChatMessage>(`/api/projects/${projectId}/team/ask`, {
        method: "POST",
        body: JSON.stringify({ message, timeZone: tz() }),
      });
      onChat([...withQuestion, answer]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <h2 className="font-semibold">Ask your team</h2>
      {chat.length === 0 && (
        <p className="text-sm text-stone-500">Try: &ldquo;Write a post for my slow Tuesday&rdquo; or &ldquo;Should I raise my prices?&rdquo;</p>
      )}
      <div className="max-h-96 space-y-2 overflow-y-auto">
        {chat.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex"}>
            <div className={"max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm " + (m.role === "user" ? "bg-teal-700 text-white" : "bg-stone-50 ring-1 ring-stone-200")}>
              {m.role === "assistant" && <div className="mb-1 text-xs font-semibold text-stone-500">{workerName(m.worker)}</div>}
              {m.content}
            </div>
          </div>
        ))}
        {busy && <div className="text-sm text-stone-500">Your team is thinking…</div>}
        <div ref={bottom} />
      </div>
      {err && <p className="text-sm text-red-700">{err}</p>}
      <form onSubmit={send} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask anything about your business…"
          className="min-w-0 flex-1 rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none focus:border-teal-600"
        />
        <button disabled={busy || !input.trim()} className="rounded-2xl bg-teal-700 px-4 font-semibold text-white disabled:opacity-50">
          Ask
        </button>
      </form>
    </section>
  );
}
