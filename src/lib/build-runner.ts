import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { initialBuildMessages, RESUME_NOTE, runBuildRounds, type BuildMessages } from "./claude";
import { softrTokenFor } from "./softr-token";
import { log, store } from "./store";

/**
 * Long Softr builds outlive one serverless run (Vercel Hobby caps a function at 300s).
 * Each run does as many Claude rounds as fit, saves the conversation, then asks a fresh
 * run to continue. If a run dies mid-round, the next status poll notices the stale
 * heartbeat and resumes from the last checkpoint.
 */

/** Must match maxDuration on the build routes. */
export const RUN_SECONDS = 300;
/** Don't start a new Claude round after this many seconds of a run. */
const START_BUDGET_SECONDS = Number(process.env.BUILD_START_BUDGET_SECONDS ?? 150);
/** A building project with no heartbeat for this long is resumed. */
export const STALE_SECONDS = RUN_SECONDS + 60;
const MAX_RUNS = 12;

export function secret() {
  const s = process.env.FOUNDIT_SECRET_KEY;
  if (!s || s.length < 32) throw new Error("FOUNDIT_SECRET_KEY must be set to at least 32 characters");
  return s;
}
export function continueKey(id: string) {
  return createHmac("sha256", secret()).update(`continue:${id}`).digest("base64url");
}
export function validContinueKey(id: string, key: string | null) {
  if (!key) return false;
  const a = Buffer.from(continueKey(id));
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Ask a fresh function run to pick the build up. */
export async function kickContinue(origin: string, id: string, resume: boolean) {
  await fetch(`${origin}/api/projects/${id}/build/continue${resume ? "?resume=1" : ""}`, {
    method: "POST",
    headers: { "x-foundit-key": continueKey(id) },
  }).catch(() => {}); // a stale-heartbeat check will retry
}

/** Run one slice of the build. Call inside after(). */
export async function runBuildSlice(id: string, origin: string, opts: { fresh?: boolean; resume?: boolean } = {}) {
  const started = Date.now();
  const p = await store.get(id);
  if (!p || p.status !== "building" || !p.plan || !p.founderName || !p.founderEmail) return;
  const token = softrTokenFor(p);
  if (!token) {
    await store.update(id, { status: "failed", error: "Softr is not connected", buildState: null });
    return;
  }

  const prev = p.buildState;
  const runs = (prev?.runs ?? 0) + 1;
  if (runs > MAX_RUNS) {
    await store.update(id, { status: "failed", error: "The build took too long. Try again.", buildState: null });
    return;
  }
  let messages: BuildMessages =
    opts.fresh || !prev ? initialBuildMessages(p.plan, { name: p.founderName, email: p.founderEmail }) : (prev.messages as BuildMessages);
  if (opts.resume && !opts.fresh) messages = [...messages, { role: "user", content: RESUME_NOTE }];

  // Claim the build: a run whose runId is replaced stops at its next checkpoint.
  const runId = randomUUID();
  const save = async (m: BuildMessages) => {
    const cur = await store.get(id);
    if (!cur || cur.status !== "building" || (cur.buildState && cur.buildState.runId !== runId)) throw new Superseded();
    await store.update(id, { buildState: { messages: m, heartbeatAt: new Date().toISOString(), runs, runId } });
  };
  await store.update(id, { buildState: { messages, heartbeatAt: new Date().toISOString(), runs, runId } });

  try {
    const step = await runBuildRounds({
      messages,
      softrToken: token,
      startBefore: started + START_BUDGET_SECONDS * 1000,
      onProgress: (line) => log(id, line),
      onCheckpoint: save,
    });
    if (step.kind === "paused") {
      await save(step.messages);
      await kickContinue(origin, id, false);
      return;
    }
    const r = step.result;
    await store.update(id, {
      status: r.applicationId ? "built" : "failed",
      softrAppId: r.applicationId,
      softrStudioUrl: r.studioUrl,
      softrDatabaseId: r.databaseId,
      bookingsTableId: r.bookingsTableId,
      previewUrl: r.previewUrl,
      error: r.applicationId ? null : "The build finished without an app. " + r.summary,
      buildState: null,
    });
    await log(id, r.summary || "Build finished");
  } catch (e) {
    if (e instanceof Superseded) return;
    await store.update(id, { status: "failed", error: e instanceof Error ? e.message : String(e), buildState: null });
  }
}

class Superseded extends Error {}

/** True if a building project's last run seems to have died. */
export function isStale(heartbeatAt: string | undefined) {
  return !heartbeatAt || Date.now() - Date.parse(heartbeatAt) > STALE_SECONDS * 1000;
}
