import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { BusinessPlan, InterviewTurn, type ChatMessage } from "./types";

export const MODEL = "claude-opus-5-5";
const SOFTR_MCP_URL = "https://mcp.softr.io/mcp";

// FOUNDIT_ANTHROPIC_API_KEY wins: Claude Code cloud sessions hide ANTHROPIC_API_KEY.
const client = new Anthropic({ apiKey: process.env.FOUNDIT_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY });

const INTERVIEW_SYSTEM = `You are FoundIt, a friendly startup co-founder helping a first-time solo founder launch a service booking business (tutoring, coaching, cleaning, personal training, beauty, consulting and similar).
Interview them one short question at a time, in plain language, to learn:
1. What service(s) they offer and their experience
2. Who their customers are
3. Where they work (city/area, at home, or online)
4. Rough prices and session lengths
5. When they are available
6. A business name, or whether they want suggestions
Acknowledge answers briefly and warmly. Never ask more than one question per message. If an answer is vague, help them with an example.
Set done=true only once you know all six (it is fine to fill small gaps with sensible defaults you mention). When done, tell them you are writing their plan.`;

/** One turn of the founder interview. */
export async function interviewTurn(history: ChatMessage[]): Promise<InterviewTurn> {
  const messages: Anthropic.MessageParam[] =
    history.length === 0
      ? [{ role: "user", content: "(The founder just opened FoundIt. Greet them in one sentence and ask your first question.)" }]
      : history.map((m) => ({ role: m.role, content: m.content }));

  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    system: INTERVIEW_SYSTEM,
    output_config: { effort: "low", format: zodOutputFormat(InterviewTurn) },
    messages,
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) {
    return { reply: "Sorry, I couldn't process that. Could you say it another way?", done: false };
  }
  return res.parsed_output;
}

const PLAN_SYSTEM = `You are FoundIt, an experienced small-business advisor. From the interview, write a realistic one-page launch plan for a service booking business.
Keep prices and claims grounded in what the founder said. Website copy should be warm, specific and free of hype. First steps must be concrete actions a solo founder can do this month, ordered by impact (e.g. tell 20 people you know, set up a Google Business Profile, ask first customers for reviews).`;

/** Turn the interview into a structured business plan. */
export async function generatePlan(history: ChatMessage[]): Promise<BusinessPlan> {
  const transcript = history.map((m) => `${m.role === "user" ? "Founder" : "FoundIt"}: ${m.content}`).join("\n");
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    system: PLAN_SYSTEM,
    output_config: { effort: "medium", format: zodOutputFormat(BusinessPlan) },
    messages: [{ role: "user", content: `Interview transcript:\n\n${transcript}\n\nWrite the plan.` }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("Claude declined to write this plan.");
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return BusinessPlan.parse(JSON.parse(text));
}

export interface BuildResult {
  applicationId: string | null;
  databaseId: string | null;
  bookingsTableId: string | null;
  studioUrl: string | null;
  previewUrl: string | null;
  summary: string;
}

function buildPrompt(plan: BusinessPlan, owner: { name: string; email: string }) {
  return `Build a Softr app for this service booking business. You are working in FoundIt's Softr workspace.

OWNER (the founder, first Users row, Role Owner): ${owner.name} <${owner.email}>

PLAN (JSON):
${JSON.stringify(plan, null, 2)}

Follow Softr's "new-app" playbook (application_read_guide topic "new-app", then the app's "new-app-pages" and "new-app-code" topics) WITHOUT subagents. This recipe has been proven end to end; follow it:
1. application_create (workspace default) named exactly "${plan.businessName}", then in one step: application_open, database_create, integration_list (keep the SOFTR_TABLES id).
2. Tables: Users (Name, Email, Role SELECT [Owner, Customer], Phone, Record ID RECORD_ID); Services (Name, Description LONG_TEXT, Duration (minutes) NUMBER, Price CURRENCY $, Active CHECKBOX); Bookings (Booking text, Customer LINKED_RECORD->Users inverse "Bookings", Service LINKED_RECORD->Services inverse "Bookings", Start DATETIME with time, Status SELECT [Requested #fcac00, Confirmed #386af5, Completed #20956f, Cancelled #e5484d], Notes LONG_TEXT).
3. Register all three tables as data sources. Create the owner Users row (Role Owner, name and email given below).
4. application_create_user_connection (email + name fields), application_set_login true, user groups "Owner" (Role IS_ONE_OF Owner) and "Customer" (Role IS_NONE_OF Owner, so self sign-ups count as customers), application_configure_sign_up OPEN_TO_PUBLIC.
5. Data restriction on Bookings for the Customer group: VIEW, ALLOW_ONLY, MATCHING, Customer HAS_ANY_OF USER:::<Users Record ID field id>.
6. application_check, then patterns: viewer-helper {owner: sees all, customer: own}; record-table for Bookings at /_app/bookings/ (with drawer, dialog, board; filters Service, Status; quickFilters upcoming/past/today on Start; ownedBy Customer; access both groups; create both groups; edit/delete Owner; scope {customer: "Customer"}); record-list for Services at /_app/services/ (drawer, formDialog; access both; create/edit/delete Owner).
7. Look: edit src/styles.css primary/ring/sidebar-primary/sidebar-ring/chart-1/accent/sidebar-accent to a hue that fits the business (oklch(0.52 0.09 H) light, oklch(0.72 0.1 H) dark, accent oklch(0.95 0.03 H)), radius 1rem; set APP_NAME in src/lib/app.ts; app-shell pattern with nav Home, Bookings, Services (access both groups).
8. Seed Services with the plan's services (Active true). Do not create fake bookings or fake customers.
9. dashboard pattern at /_app/ with scope {"Bookings": {"customer": "Customer"}}: stats Requested and Confirmed, list of upcoming sessions, donut by status.
10. application_check until clean; application_screenshot "/" as the owner (mobile) to confirm it renders.

Hard rules:
- Do NOT publish the app, set a domain, change billing, or touch any other app in the workspace.
- Do NOT delete anything you did not create in this session.

When finished, end your final message with exactly one line in this format and nothing after it:
RESULT {"applicationId": "...", "databaseId": "...", "bookingsTableId": "...", "studioUrl": "...", "previewUrl": "...", "summary": "one or two sentences"}`;
}

function parseResult(text: string): BuildResult {
  const line = text.split("\n").reverse().find((l) => l.trim().startsWith("RESULT "));
  if (!line) return { applicationId: null, databaseId: null, bookingsTableId: null, studioUrl: null, previewUrl: null, summary: text.slice(-500) };
  try {
    const r = JSON.parse(line.trim().slice("RESULT ".length));
    return {
      applicationId: r.applicationId ?? null,
      databaseId: r.databaseId ?? null,
      bookingsTableId: r.bookingsTableId ?? null,
      studioUrl: r.studioUrl ?? null,
      previewUrl: r.previewUrl ?? null,
      summary: r.summary ?? "",
    };
  } catch {
    return { applicationId: null, databaseId: null, bookingsTableId: null, studioUrl: null, previewUrl: null, summary: line };
  }
}

export type BuildMessages = Anthropic.Beta.BetaMessageParam[];

export function initialBuildMessages(plan: BusinessPlan, owner: { name: string; email: string }): BuildMessages {
  return [{ role: "user", content: buildPrompt(plan, owner) }];
}

/** Sent when an earlier run was cut off mid-step, so Claude checks Softr before redoing anything. */
export const RESUME_NOTE =
  "Your previous step may have been interrupted before its results were saved. Before continuing, check what already exists in Softr (application_list, database_list, application_list_files) and continue the recipe from there without creating duplicates.";

export type BuildStep =
  | { kind: "done"; result: BuildResult }
  | { kind: "paused"; messages: BuildMessages };

/**
 * Have Claude build the founder's app in Softr through Softr's MCP server,
 * using Anthropic's MCP connector (Anthropic makes the MCP calls server-side).
 *
 * Runs rounds until the build finishes or startBefore passes (hosts cap a
 * function's run time, e.g. 300s on Vercel Hobby). After each round the
 * conversation is handed to onCheckpoint so another invocation can resume it.
 */
export async function runBuildRounds(opts: {
  messages: BuildMessages;
  softrToken: string;
  startBefore: number;
  onProgress: (line: string) => Promise<void>;
  onCheckpoint: (messages: BuildMessages) => Promise<void>;
}): Promise<BuildStep> {
  const messages = [...opts.messages];
  let finalText = "";

  for (let round = 0; round < 25; round++) {
    if (round > 0 && Date.now() > opts.startBefore) return { kind: "paused", messages };
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ["mcp-client-2025-11-20", "server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high" },
      mcp_servers: [{ type: "url", url: SOFTR_MCP_URL, name: "softr", authorization_token: opts.softrToken }],
      tools: [{ type: "mcp_toolset", mcp_server_name: "softr" }],
      messages,
    });
    const msg = await stream.finalMessage();

    for (const block of msg.content) {
      if (block.type === "mcp_tool_use") await opts.onProgress(`Softr: ${block.name.replace(/_/g, " ")}`);
      if (block.type === "text" && block.text.trim()) finalText = block.text;
    }

    if (msg.stop_reason === "pause_turn") {
      // Server-side loop hit its limit: append unchanged and resume.
      messages.push({ role: "assistant", content: msg.content });
      await opts.onCheckpoint(messages);
      continue;
    }
    if (msg.stop_reason === "refusal") throw new Error("Claude declined to build this app.");
    if (msg.stop_reason === "max_tokens") {
      messages.push({ role: "assistant", content: msg.content });
      messages.push({ role: "user", content: "Continue where you left off." });
      await opts.onCheckpoint(messages);
      continue;
    }
    break;
  }
  return { kind: "done", result: parseResult(finalText) };
}
