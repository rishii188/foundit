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
