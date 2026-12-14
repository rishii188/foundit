import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { secret } from "./build-runner";
import { client, MODEL } from "./claude";
import { listBookings, type Booking } from "./softr";
import { softrTokenFor } from "./softr-token";
import { store } from "./store";
import {
  TeamReply,
  WorkerDraft,
  type BusinessPlan,
  type Project,
  type Team,
  type TeamChatMessage,
  type WorkerId,
  type WorkerReport,
} from "./types";

/**
 * FoundIt's AI workers: a small team that runs a founder's service booking business
 * with them. Workers only read the founder's Softr data and write drafts; nothing is
 * sent to customers or posted anywhere without the founder doing it themselves.
 */

export const WORKERS: Record<WorkerId, { name: string; role: string }> = {
  marketing: { name: "Marketing", role: "Gets you customers: posts, listings, outreach and reviews." },
  bookings: { name: "Bookings", role: "Runs your schedule: confirmations, reminders and follow-ups." },
  money: { name: "Money", role: "Watches revenue and pricing, and keeps your admin on track." },
};

const KEEP_REPORTS_PER_WORKER = 10;
const KEEP_CHAT = 40;

export function emptyTeam(): Team {
  return { reports: [], chat: [], timeZone: null, lastDailyRun: null };
}

export function validTimeZone(tz: unknown): string | null {
  if (typeof tz !== "string" || !tz) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** YYYY-MM-DD for a moment in a time zone. */
export function localDate(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function localDateTime(d: Date, timeZone: string) {
  return d.toLocaleString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// ---------------- Numbers (computed here, never by Claude) ----------------

export interface MoneyNumbers {
  completedRevenue: number;
  upcomingRevenue: number;
  last30DaysRevenue: number;
  next7DaysRevenue: number;
  counts: Record<string, number>;
  bookingsNext7Days: number;
  averagePrice: number;
}

function priceFor(plan: BusinessPlan, service: string): number {
  const s = service.trim().toLowerCase();
  if (!s) return 0;
  const exact = plan.services.find((x) => x.name.trim().toLowerCase() === s);
  const loose = exact ?? plan.services.find((x) => s.includes(x.name.trim().toLowerCase()) || x.name.trim().toLowerCase().includes(s));
  return loose?.priceUsd ?? 0;
}

export function moneyNumbers(plan: BusinessPlan, bookings: Booking[], now: Date): MoneyNumbers {
  const day = 24 * 60 * 60 * 1000;
  const counts: Record<string, number> = {};
  let completedRevenue = 0;
  let upcomingRevenue = 0;
  let last30DaysRevenue = 0;
  let next7DaysRevenue = 0;
  let bookingsNext7Days = 0;
  for (const b of bookings) {
    const status = b.status || "Requested";
    counts[status] = (counts[status] ?? 0) + 1;
    if (/cancel/i.test(status)) continue;
    const price = priceFor(plan, b.service);
    const t = Date.parse(b.when);
    const known = !Number.isNaN(t);
    if (/complete/i.test(status)) {
      completedRevenue += price;
      if (known && t >= now.getTime() - 30 * day) last30DaysRevenue += price;
    } else if (known && t >= now.getTime()) {
      upcomingRevenue += price;
      if (t < now.getTime() + 7 * day) {
        next7DaysRevenue += price;
        bookingsNext7Days++;
      }
    }
  }
  const prices = plan.services.map((s) => s.priceUsd).filter((p) => p > 0);
  const averagePrice = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
  return { completedRevenue, upcomingRevenue, last30DaysRevenue, next7DaysRevenue, counts, bookingsNext7Days, averagePrice };
}

const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

function metricsFor(worker: WorkerId, m: MoneyNumbers): WorkerReport["metrics"] {
  if (worker === "money") {
    return [
      { label: "Earned (completed)", value: usd(m.completedRevenue) },
      { label: "Booked, next 7 days", value: usd(m.next7DaysRevenue) },
      { label: "All upcoming", value: usd(m.upcomingRevenue) },
    ];
  }
  if (worker === "bookings") {
    return [
      { label: "Next 7 days", value: String(m.bookingsNext7Days) },
      { label: "Need confirming", value: String(m.counts["Requested"] ?? 0) },
      { label: "Completed", value: String(m.counts["Completed"] ?? 0) },
    ];
  }
  return [];
}

// ---------------- Context for Claude ----------------

function businessContext(p: Project, bookings: Booking[], now: Date, timeZone: string) {
  const plan = p.plan!;
  const day = 24 * 60 * 60 * 1000;
  // Recent and upcoming bookings only, so the prompt stays small.
  const relevant = bookings
    .filter((b) => {
      const t = Date.parse(b.when);
      return Number.isNaN(t) || (t > now.getTime() - 30 * day && t < now.getTime() + 30 * day);
    })
    .slice(0, 80)
    .map((b) => {
      const t = Date.parse(b.when);
      return {
        customer: b.customerName || "(no name)",
        email: b.customerEmail || undefined,
        service: b.service,
        when: Number.isNaN(t) ? b.when : localDateTime(new Date(t), timeZone),
        status: b.status || "Requested",
        notes: b.notes || undefined,
      };
    });
  const m = moneyNumbers(plan, bookings, now);
  return `NOW: ${localDateTime(now, timeZone)} (${timeZone})
FOUNDER: ${p.founderName ?? "the founder"}
LIVE SITE: ${p.liveUrl ?? "not live yet"}

BUSINESS PLAN (JSON):
${JSON.stringify(
  {
    businessName: plan.businessName,
    tagline: plan.tagline,
    summary: plan.summary,
    targetCustomer: plan.targetCustomer,
    location: plan.location,
    availability: plan.availability,
    services: plan.services,
    firstSteps: plan.firstSteps,
  },
  null,
  2,
)}

BOOKINGS, last 30 days and next 30 days (${relevant.length} of ${bookings.length} total):
${relevant.length ? JSON.stringify(relevant, null, 2) : "(none yet)"}

NUMBERS (computed by FoundIt from bookings x service prices; use these, do not recompute):
${JSON.stringify(m, null, 2)}`;
}

function recentWork(team: Team, worker: WorkerId) {
  const mine = team.reports.filter((r) => r.worker === worker).slice(0, 3);
  if (!mine.length) return "(This is your first report.)";
  return mine
    .map((r) => {
      const items = r.items.map((i) => `  - [${i.status}] ${i.title}`).join("\n");
      return `${r.createdAt.slice(0, 10)}: ${r.headline}\n${items}`;
    })
    .join("\n");
}

const TEAM_RULES = `You are part of FoundIt's AI team, working for a first-time solo founder who runs everything from their phone.
Rules:
- Write in plain, warm, everyday language. No jargon, no hype, no emojis unless the channel expects them (one or two at most).
- Never invent customers, bookings, reviews, numbers, awards or credentials. Use only the plan and data you are given.
- Everything you write is a draft. FoundIt does not send or post anything; the founder copies or shares it. Never say something was sent.
- Messages and emails to customers come from the founder in first person and are signed with the founder's first name.
- Include the live site link where it helps a customer book. If the site is not live yet, leave links out.
- Don't repeat drafts from your recent reports; build on what the founder marked done.`;

const WORKER_BRIEFS: Record<WorkerId, string> = {
  marketing: `You are the Marketing worker. Your job: get this business more customers this week.
Produce a short, ready-to-use pack:
- Two or three social posts for different channels that fit the target customer (e.g. Instagram, Facebook, a local group such as Nextdoor). Each specific to this business, with a clear way to book.
- One Google Business Profile post or listing update.
- One outreach draft: a review or referral request to recent completed customers if there are any, otherwise a note to a local partner (a business or community group that serves the same customers).
- If the schedule has empty days in the next week, aim one post at filling them.`,
  bookings: `You are the Bookings worker. Your job: make sure every customer is looked after and the schedule is full.
Look at today and the coming days:
- For each Requested booking, draft a short confirmation message to that customer (and a task telling the founder to set it to Confirmed in their site).
- For each booking in the next 48 hours, draft a friendly reminder.
- For bookings completed in the last 3 days, draft a thank-you that asks for a review.
- Point out empty days or gaps against the founder's availability, as a tip.
If there are no bookings yet, give the founder concrete tasks to get their first ones (who to message today, and a draft to send them).
Keep it to the 6 most useful items.`,
  money: `You are the Money worker. Your job: keep the founder's finances simple and healthy.
Using NUMBERS (never recompute them):
- A plain snapshot of what was earned and what is booked ahead, as the headline and summary.
- One pricing or package idea grounded in their services and demand (e.g. a bundle, an intro offer, a price check against their area), framed as a suggestion.
- One admin task for a solo service business (e.g. set aside a share of income for tax, track expenses, separate bank account, invoices or receipts), concrete and short. Not legal or tax advice; suggest checking with a local accountant where it matters.
- Progress on the launch checklist: pick the next one or two first steps from the plan that the founder hasn't marked done and turn them into tasks.`,
};

async function loadBookings(p: Project): Promise<Booking[]> {
  const token = softrTokenFor(p);
  if (!token || !p.softrDatabaseId || !p.bookingsTableId) return [];
  try {
    return await listBookings(token, p.softrDatabaseId, p.bookingsTableId);
  } catch {
    return []; // a Softr hiccup shouldn't stop the workers
  }
}

/** Have one worker write a report (not saved). */
async function makeReport(p: Project, bookings: Booking[], worker: WorkerId, trigger: WorkerReport["trigger"]): Promise<WorkerReport> {
  const team = p.team ?? emptyTeam();
  const timeZone = team.timeZone ?? "UTC";
  const now = new Date();
  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system: `${TEAM_RULES}\n\n${WORKER_BRIEFS[worker]}`,
    output_config: { effort: "medium", format: zodOutputFormat(WorkerDraft) },
    messages: [
      {
        role: "user",
        content: `${businessContext(p, bookings, now, timeZone)}\n\nYOUR RECENT REPORTS:\n${recentWork(team, worker)}\n\nWrite today's report.`,
      },
    ],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error(`The ${WORKERS[worker].name} worker couldn't write a report this time.`);
  const draft = res.parsed_output;
  return {
    id: randomUUID(),
    worker,
    createdAt: now.toISOString(),
    trigger,
    headline: draft.headline,
    summary: draft.summary,
    metrics: metricsFor(worker, moneyNumbers(p.plan!, bookings, now)),
    items: draft.items.slice(0, 8).map((i) => ({ ...i, id: randomUUID(), status: "new" as const })),
  };
}

/** Run one worker for a project and save its report. */
export async function runWorker(projectId: string, worker: WorkerId, trigger: WorkerReport["trigger"]): Promise<WorkerReport> {
  const p = await store.get(projectId);
  if (!p?.plan) throw new Error("This business has no plan yet");
  const report = await makeReport(p, await loadBookings(p), worker, trigger);
  await saveTeam(projectId, (t) => ({ ...t, reports: trimReports([report, ...t.reports]) }));
  return report;
}

function trimReports(reports: WorkerReport[]) {
  const seen: Record<string, number> = {};
  return reports.filter((r) => (seen[r.worker] = (seen[r.worker] ?? 0) + 1) <= KEEP_REPORTS_PER_WORKER);
}

/** Read-modify-write the project's team (re-reads so concurrent worker runs don't drop each other's reports). */
export async function saveTeam(projectId: string, change: (t: Team) => Team): Promise<Team> {
  const cur = await store.get(projectId);
  if (!cur) throw new Error("Project not found");
  const next = change(cur.team ?? emptyTeam());
  await store.update(projectId, { team: next });
  return next;
}

/** "Ask your team": the right worker answers a founder's question. */
export async function askTeam(projectId: string, question: string): Promise<TeamChatMessage> {
  const p = await store.get(projectId);
  if (!p?.plan) throw new Error("This business has no plan yet");
  const team = p.team ?? emptyTeam();
  const timeZone = team.timeZone ?? "UTC";
  const now = new Date();
  const bookings = await loadBookings(p);
  const latest = (Object.keys(WORKERS) as WorkerId[])
    .map((w) => team.reports.find((r) => r.worker === w))
    .filter(Boolean)
    .map((r) => `${WORKERS[r!.worker].name} (${r!.createdAt.slice(0, 10)}): ${r!.headline}`)
    .join("\n");

  const history = team.chat.slice(-20).map((m) => ({ role: m.role, content: m.role === "assistant" && m.worker ? `[${m.worker}] ${m.content}` : m.content }));
  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system: `${TEAM_RULES}

The founder is asking their whole team a question in a chat. Pick the worker best placed to answer (marketing; bookings for customers and the schedule; money for revenue, pricing and admin) and answer as that worker: short, practical, specific to this business. If they ask for a draft, write it ready to copy. If they ask you to send, post or change something, write the draft and tell them the one step to do it themselves.

${businessContext(p, bookings, now, timeZone)}

LATEST REPORTS:
${latest || "(none yet)"}`,
    output_config: { effort: "low", format: zodOutputFormat(TeamReply) },
    messages: [...history, { role: "user", content: question }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("Your team couldn't answer that one. Try asking another way.");
  const answer: TeamChatMessage = { role: "assistant", content: res.parsed_output.reply, worker: res.parsed_output.worker, at: new Date().toISOString() };
  await saveTeam(projectId, (t) => ({
    ...t,
    chat: [...t.chat, { role: "user" as const, content: question, at: now.toISOString() }, answer].slice(-KEEP_CHAT),
  }));
  return answer;
}

/** The daily run: every worker for one project, once per local day. Returns false if it already ran today. */
export async function runDaily(projectId: string, now = new Date()): Promise<boolean> {
  const p = await store.get(projectId);
  if (!p || p.status !== "published" || !p.plan) return false;
  const team = p.team ?? emptyTeam();
  const today = localDate(now, team.timeZone ?? "UTC");
  if (team.lastDailyRun === today) return false;
  await saveTeam(projectId, (t) => ({ ...t, lastDailyRun: today }));
  // Workers run in parallel and are saved together, so one slow worker doesn't block the others' save.
  const bookings = await loadBookings(p);
  const results = await Promise.allSettled((Object.keys(WORKERS) as WorkerId[]).map((w) => makeReport(p, bookings, w, "daily")));
  const reports = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (reports.length) await saveTeam(projectId, (t) => ({ ...t, reports: trimReports([...reports, ...t.reports]) }));
  return true;
}

/** Key for the cron's per-project calls (HMAC, like the build's continue key). */
export function dailyKey(id: string) {
  return createHmac("sha256", secret()).update(`team-daily:${id}`).digest("base64url");
}
export function validDailyKey(id: string, key: string | null) {
  if (!key) return false;
  const a = Buffer.from(dailyKey(id));
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}
