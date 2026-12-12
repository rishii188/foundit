import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

/**
 * Direct, deterministic calls to Softr's MCP server (no Claude in the loop).
 * Used for cheap, routine actions: publish, read bookings.
 */
const SOFTR_MCP_URL = "https://mcp.softr.io/mcp";

export async function callSoftrTool<T = unknown>(token: string, name: string, args: Record<string, unknown>): Promise<T> {
  const client = new Client({ name: "foundit", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL(SOFTR_MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  try {
    const res = await client.callTool({ name, arguments: args });
    const content = (res.content ?? []) as Array<{ type: string; text?: string }>;
    const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
    if (res.isError) throw new Error(`Softr ${name} failed: ${text.slice(0, 500)}`);
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  } finally {
    await client.close();
  }
}

export interface Booking {
  id: string;
  customerName: string;
  customerEmail: string;
  service: string;
  when: string;
  status: string;
  notes: string;
}

type Field = { id: string; name: string };
type RecordRow = { id: string; fields: Record<string, unknown> };

function str(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(str).filter(Boolean).join(", ");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return str(o.label ?? o.name ?? o.title ?? o.value ?? o.id ?? "");
  }
  return String(v);
}

/** Read the founder's Bookings table and map it by field name. */
export async function listBookings(token: string, databaseId: string, tableId: string): Promise<Booking[]> {
  const table = await callSoftrTool<{ fields?: Field[]; table?: { fields?: Field[] } }>(token, "database_get_table", { databaseId, tableId });
  const fields = table.fields ?? table.table?.fields ?? [];
  const byName = (re: RegExp) => fields.find((f) => re.test(f.name))?.id;
  const ids = {
    name: byName(/customer.*name|^name$/i),
    email: byName(/email/i),
    service: byName(/service/i),
    when: byName(/date|time|when/i),
    status: byName(/status/i),
    notes: byName(/note/i),
  };
  const res = await callSoftrTool<{ records?: RecordRow[] } | RecordRow[]>(token, "database_list_records", { databaseId, tableId });
  const rows = Array.isArray(res) ? res : (res.records ?? []);
  return rows.map((r) => ({
    id: r.id,
    customerName: ids.name ? str(r.fields[ids.name]) : "",
    customerEmail: ids.email ? str(r.fields[ids.email]) : "",
    service: ids.service ? str(r.fields[ids.service]) : "",
    when: ids.when ? str(r.fields[ids.when]) : "",
    status: ids.status ? str(r.fields[ids.status]) : "",
    notes: ids.notes ? str(r.fields[ids.notes]) : "",
  }));
}
