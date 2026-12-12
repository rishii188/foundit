import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { BusinessPlan, InterviewTurn, type ChatMessage } from "./types";

export const MODEL = "claude-opus-5-5";
const SOFTR_MCP_URL = "https://mcp.softr.io/mcp";

// Reads ANTHROPIC_API_KEY from the environment.
const client = new Anthropic();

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

function buildPrompt(plan: BusinessPlan) {
  return `Build a Softr app for this service booking business. You are working in FoundIt's Softr workspace.

PLAN (JSON):
${JSON.stringify(plan, null, 2)}

Do this, in order:
1. Read the Softr guide playbook "new-app" first and follow it.
2. Create a new app (not a classic app) named exactly "${plan.businessName}". Name it in its first calls.
3. Create a database for it with tables: Services (name, description, duration minutes, price), Bookings (customer name, customer email, service -> Services, date and time, notes, status: Requested/Confirmed/Cancelled), and seed Services with the plan's services.
4. Pages: a public home page using the plan's hero headline, subheadline, about text and call to action; a public services list; a booking request form that creates a Bookings record (status Requested); a signed-in "My bookings" page where customers see only their own bookings; and an owner-only admin page listing all bookings where the owner can confirm or cancel.
5. Turn on customer sign-up and sign-in with email. Make sure customers can only read their own bookings and only the owner group can edit bookings and services.
6. Check the app builds without errors, and fix anything that fails.
7. Get a preview link with application_preview.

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

/**
 * Have Claude build the founder's app in Softr through Softr's MCP server,
 * using Anthropic's MCP connector (Anthropic makes the MCP calls server-side).
 * onProgress receives short human-readable progress lines.
 */
export async function buildSoftrApp(
  plan: BusinessPlan,
  softrToken: string,
  onProgress: (line: string) => Promise<void>,
): Promise<BuildResult> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: buildPrompt(plan) }];
  let finalText = "";

  for (let round = 0; round < 25; round++) {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ["mcp-client-2025-11-20", "server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high" },
      mcp_servers: [{ type: "url", url: SOFTR_MCP_URL, name: "softr", authorization_token: softrToken }],
      tools: [{ type: "mcp_toolset", mcp_server_name: "softr" }],
      messages,
    });
    const msg = await stream.finalMessage();

    for (const block of msg.content) {
      if (block.type === "mcp_tool_use") await onProgress(`Softr: ${block.name.replace(/_/g, " ")}`);
      if (block.type === "text" && block.text.trim()) finalText = block.text;
    }

    if (msg.stop_reason === "pause_turn") {
      // Server-side loop hit its limit: append unchanged and resume.
      messages.push({ role: "assistant", content: msg.content });
      continue;
    }
    if (msg.stop_reason === "refusal") throw new Error("Claude declined to build this app.");
    if (msg.stop_reason === "max_tokens") {
      messages.push({ role: "assistant", content: msg.content });
      messages.push({ role: "user", content: "Continue where you left off." });
      continue;
    }
    break;
  }
  return parseResult(finalText);
}
