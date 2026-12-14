import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { openSoftrSession, type SoftrSession } from "./softr";
import { BusinessPlan, InterviewTurn, type ChatMessage } from "./types";

export const MODEL = "claude-opus-5-5";
const SOFTR_MCP_URL = "https://mcp.softr.io/mcp";

// FOUNDIT_ANTHROPIC_API_KEY wins: Claude Code cloud sessions hide ANTHROPIC_API_KEY.
export const client = new Anthropic({ apiKey: process.env.FOUNDIT_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY });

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
 * How Claude reaches Softr during a build:
 * - "connector" (default): Anthropic's MCP connector makes the Softr calls server-side.
 * - "local": FoundIt connects to Softr's MCP server itself and hands Claude the tools as
 *   ordinary client tools. Needed where Anthropic refuses the connector (e.g. sandboxed
 *   dev environments), and it checkpoints after every tool call.
 */
const MCP_MODE = process.env.FOUNDIT_SOFTR_MCP === "local" ? "local" : "connector";

/**
 * Have Claude build the founder's app in Softr through Softr's MCP server.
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
  return MCP_MODE === "local" ? runLocalRounds(opts) : runConnectorRounds(opts);
}

async function runConnectorRounds(opts: Parameters<typeof runBuildRounds>[0]): Promise<BuildStep> {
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

/** Tools the recipe uses on most builds; the rest are deferred behind tool search to keep requests small. */
const CORE_TOOLS = new Set([
  "application_create", "application_open", "application_get", "application_list", "application_read_guide",
  "application_set_name", "application_list_files", "application_read_file", "application_edit_file",
  "application_write_files", "application_check", "application_list_patterns", "application_apply_pattern",
  "application_register_data_source", "application_create_user_connection", "application_set_login",
  "application_create_user_group", "application_configure_sign_up", "application_set_data_restriction",
  "application_screenshot", "application_preview", "database_create", "database_list", "database_create_table",
  "database_get_table", "database_create_field", "database_create_record", "database_create_records",
  "integration_list",
]);

/** Softr tools Claude must never call during a build (the prompt also forbids them). */
const BLOCKED_TOOLS = new Set(["application_publish", "application_set_domain", "application_set_subdomain", "database_delete", "application_remove_data_source"]);

async function runLocalRounds(opts: Parameters<typeof runBuildRounds>[0]): Promise<BuildStep> {
  const messages = [...opts.messages];
  let finalText = "";
  const softr: SoftrSession = await openSoftrSession(opts.softrToken);
  try {
    const softrTools = (await softr.listTools()).filter((t) => !BLOCKED_TOOLS.has(t.name));
    const tools: Anthropic.Beta.BetaToolUnion[] = [
      { type: "tool_search_tool_bm25_20251119", name: "tool_search_tool_bm25" },
      ...softrTools.map((t) => ({
        name: t.name,
        description: t.description ?? "",
        input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
        ...(CORE_TOOLS.has(t.name) ? {} : { defer_loading: true }),
      })),
    ];

    for (let round = 0; round < 400; round++) {
      if (round > 0 && Date.now() > opts.startBefore) return { kind: "paused", messages };
      const stream = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 64000,
        output_config: { effort: "high" },
        cache_control: { type: "ephemeral" },
        tools,
        messages,
      });
      const msg = await stream.finalMessage();
      for (const block of msg.content) if (block.type === "text" && block.text.trim()) finalText = block.text;

      if (msg.stop_reason === "refusal") throw new Error("Claude declined to build this app.");
      if (msg.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: msg.content });
        await opts.onCheckpoint(messages);
        continue;
      }
      if (msg.stop_reason === "max_tokens") {
        messages.push({ role: "assistant", content: msg.content });
        messages.push({ role: "user", content: "Continue where you left off." });
        await opts.onCheckpoint(messages);
        continue;
      }
      if (msg.stop_reason !== "tool_use") break;

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const block of msg.content) {
        if (block.type !== "tool_use") continue;
        await opts.onProgress(`Softr: ${block.name.replace(/_/g, " ")}`);
        if (BLOCKED_TOOLS.has(block.name)) {
          results.push({ type: "tool_result", tool_use_id: block.id, is_error: true, content: "FoundIt does not allow this tool during a build." });
          continue;
        }
        const r = await softr.call(block.name, (block.input ?? {}) as Record<string, unknown>);
        results.push({ type: "tool_result", tool_use_id: block.id, is_error: r.isError, content: r.content });
      }
      messages.push({ role: "assistant", content: msg.content });
      messages.push({ role: "user", content: results });
      await opts.onCheckpoint(messages);
    }
  } finally {
    await softr.close();
  }
  return { kind: "done", result: parseResult(finalText) };
}
