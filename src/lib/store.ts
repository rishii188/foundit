import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "./types";

/**
 * Persistence for FoundIt's own data. Uses Supabase when configured,
 * otherwise a local JSON file (development only).
 */
export interface Store {
  create(ownerId: string): Promise<Project>;
  get(id: string): Promise<Project | null>;
  listByOwner(ownerId: string): Promise<Project[]>;
  update(id: string, patch: Partial<Project>): Promise<Project>;
}

function blank(ownerId: string): Project {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    ownerId,
    founderName: null,
    founderEmail: null,
    createdAt: now,
    updatedAt: now,
    status: "interviewing",
    interview: [],
    plan: null,
    softrTokenEnc: null,
    softrAppId: null,
    softrStudioUrl: null,
    softrDatabaseId: null,
    bookingsTableId: null,
    previewUrl: null,
    liveUrl: null,
    buildLog: [],
    error: null,
  };
}

// ---------- Local file store (dev) ----------
const DATA_FILE = path.join(process.cwd(), ".data", "projects.json");

async function readAll(): Promise<Record<string, Project>> {
  try {
    return JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
  } catch {
    return {};
  }
}
async function writeAll(all: Record<string, Project>) {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(all, null, 2));
}

const fileStore: Store = {
  async create(ownerId) {
    const all = await readAll();
    const p = blank(ownerId);
    all[p.id] = p;
    await writeAll(all);
    return p;
  },
  async get(id) {
    return (await readAll())[id] ?? null;
  },
  async listByOwner(ownerId) {
    return Object.values(await readAll())
      .filter((p) => p.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async update(id, patch) {
    const all = await readAll();
    if (!all[id]) throw new Error(`Project ${id} not found`);
    all[id] = { ...all[id], ...patch, updatedAt: new Date().toISOString() };
    await writeAll(all);
    return all[id];
  },
};

// ---------- Supabase store ----------
// Table "projects": id uuid pk, owner_id uuid, updated_at timestamptz, data jsonb.
let sb: SupabaseClient | null = null;
function supabase(): SupabaseClient {
  if (!sb) {
    sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false },
    });
  }
  return sb;
}

const supabaseStore: Store = {
  async create(ownerId) {
    const p = blank(ownerId);
    const { error } = await supabase()
      .from("projects")
      .insert({ id: p.id, owner_id: ownerId, updated_at: p.updatedAt, data: p });
    if (error) throw error;
    return p;
  },
  async get(id) {
    const { data, error } = await supabase().from("projects").select("data").eq("id", id).maybeSingle();
    if (error) throw error;
    return (data?.data as Project) ?? null;
  },
  async listByOwner(ownerId) {
    const { data, error } = await supabase()
      .from("projects")
      .select("data")
      .eq("owner_id", ownerId)
      .order("updated_at", { ascending: false });
    if (error) throw error;
    return (data ?? []).map((r) => r.data as Project);
  },
  async update(id, patch) {
    const current = await this.get(id);
    if (!current) throw new Error(`Project ${id} not found`);
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    const { error } = await supabase()
      .from("projects")
      .update({ updated_at: next.updatedAt, data: next })
      .eq("id", id);
    if (error) throw error;
    return next;
  },
};

export const store: Store =
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? supabaseStore : fileStore;

/** Append a line to a project's build log. */
export async function log(id: string, message: string) {
  const p = await store.get(id);
  if (!p) return;
  await store.update(id, { buildLog: [...p.buildLog, { at: new Date().toISOString(), message }] });
}
