import { decrypt } from "./crypto";
import type { Project } from "./types";

/** Pilot: founders' apps live in FoundIt's workspace. A per-founder token wins if set. */
export function softrTokenFor(p: Project): string | null {
  return p.softrTokenEnc ? decrypt(p.softrTokenEnc) : (process.env.SOFTR_PLATFORM_TOKEN ?? null);
}
