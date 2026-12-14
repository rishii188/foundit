import { z } from "zod";

/** One message in the founder interview chat. */
export const ChatMessage = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(4000),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

/** Claude's reply during the interview. */
export const InterviewTurn = z.object({
  reply: z.string().describe("What FoundIt says next to the founder. Friendly, short, one question at a time."),
  done: z.boolean().describe("True once there is enough information to write the plan."),
});
export type InterviewTurn = z.infer<typeof InterviewTurn>;

export const Service = z.object({
  name: z.string(),
  description: z.string(),
  durationMinutes: z.number(),
  priceUsd: z.number(),
});

/** The one-page business plan for a service booking business. */
export const BusinessPlan = z.object({
  businessName: z.string(),
  tagline: z.string(),
  summary: z.string().describe("Two or three sentences on what the business does and for whom."),
  targetCustomer: z.string(),
  location: z.string().describe("City/area served, or 'Online'."),
  services: z.array(Service).describe("2 to 5 bookable services."),
  availability: z.string().describe("When customers can book, e.g. 'Mon-Fri 9am-5pm'."),
  website: z.object({
    heroHeadline: z.string(),
    heroSubheadline: z.string(),
    aboutText: z.string(),
    callToAction: z.string(),
  }),
  firstSteps: z.array(z.string()).describe("The founder's first 10 concrete steps to get customers."),
});
export type BusinessPlan = z.infer<typeof BusinessPlan>;

// ---------------- AI workers ----------------
export const WORKER_IDS = ["marketing", "bookings", "money"] as const;
export type WorkerId = (typeof WORKER_IDS)[number];

/** One thing a worker drafted for the founder to use. */
export const WorkerItem = z.object({
  kind: z.enum(["post", "message", "email", "task", "tip"]).describe(
    "post: social or listing text to publish; message: text/DM to one customer; email: email to a customer or contact; task: something the founder should do; tip: an insight or suggestion.",
  ),
  title: z.string().describe("Short label, e.g. 'Instagram post' or 'Reminder for Sam'."),
  body: z.string().describe("The ready-to-use text, or the task/tip explained in one to three sentences."),
  channel: z.string().describe("Where it goes, e.g. Instagram, Facebook, Google Business Profile, Nextdoor, Text message, Email, or '' if none."),
  to: z.string().describe("Recipient name and email if it is for one person, else ''."),
  subject: z.string().describe("Email subject line for kind=email, else ''."),
});
export type WorkerItem = z.infer<typeof WorkerItem>;

/** What Claude returns when a worker runs. */
export const WorkerDraft = z.object({
  headline: z.string().describe("One sentence the founder sees first, e.g. '3 sessions today, 1 needs confirming'."),
  summary: z.string().describe("Two to four plain sentences: what you looked at and what matters most."),
  items: z.array(WorkerItem).describe("Between 1 and 6 ready-to-use drafts, tasks or tips, most important first."),
});
export type WorkerDraft = z.infer<typeof WorkerDraft>;

export type ItemStatus = "new" | "done" | "dismissed";

export interface WorkerReport {
  id: string;
  worker: WorkerId;
  createdAt: string;
  trigger: "daily" | "manual";
  headline: string;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  items: Array<WorkerItem & { id: string; status: ItemStatus }>;
}

/** Claude's reply in the founder's "Ask your team" chat. */
export const TeamReply = z.object({
  worker: z.enum(WORKER_IDS).describe("Which worker is answering: marketing, bookings (customers and schedule) or money (revenue, pricing, admin)."),
  reply: z.string().describe("The answer, in plain friendly language. Include any draft text ready to copy."),
});
export type TeamReply = z.infer<typeof TeamReply>;

export interface TeamChatMessage {
  role: "user" | "assistant";
  content: string;
  worker?: WorkerId;
  at: string;
}

export interface Team {
  reports: WorkerReport[];
  chat: TeamChatMessage[];
  /** The founder's IANA time zone, from their phone. */
  timeZone: string | null;
  /** Date (YYYY-MM-DD in timeZone) of the last daily run, so the cron runs once a day. */
  lastDailyRun: string | null;
}

export type ProjectStatus =
  | "interviewing"
  | "planned"
  | "approved"
  | "building"
  | "built"
  | "published"
  | "failed";

export interface BuildLogEntry {
  at: string;
  message: string;
}

export interface Project {
  id: string;
  ownerId: string;
  founderName: string | null;
  founderEmail: string | null;
  createdAt: string;
  updatedAt: string;
  status: ProjectStatus;
  interview: ChatMessage[];
  plan: BusinessPlan | null;
  /** Encrypted Softr personal access token (never sent to the browser). */
  softrTokenEnc: string | null;
  softrAppId: string | null;
  softrStudioUrl: string | null;
  softrDatabaseId: string | null;
  bookingsTableId: string | null;
  previewUrl: string | null;
  liveUrl: string | null;
  buildLog: BuildLogEntry[];
  error: string | null;
  /** The founder's AI workers (absent on projects created before workers existed). */
  team?: Team | null;
  /** Saved Claude conversation so a long build can resume in a new function run (server only). */
  buildState?: { messages: unknown[]; heartbeatAt: string; runs: number; runId: string } | null;
}

/** What the browser is allowed to see. */
export type PublicProject = Omit<Project, "softrTokenEnc" | "buildState"> & { softrConnected: boolean };

export function toPublic(p: Project): PublicProject {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { softrTokenEnc, buildState, ...rest } = p;
  return { ...rest, softrConnected: Boolean(softrTokenEnc) };
}
