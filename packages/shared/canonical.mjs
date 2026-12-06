// Canonical JSON + keccak256 evidence hash (SPEC §8.3).
// Keys sorted recursively, numbers rounded to 6 decimals, no whitespace.
// The watchdog and any verifier must produce byte-identical output.
import { keccak256, toBytes } from "viem";

export function canonicalize(v) {
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("non-finite number in evidence");
    return JSON.stringify(Number(v.toFixed(6)));
  }
  if (Array.isArray(v)) return `[${v.map(canonicalize).join(",")}]`;
  if (typeof v === "object") {
    const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(v[k])}`).join(",")}}`;
  }
  throw new Error(`cannot canonicalize ${typeof v}`);
}

export const evidenceHash = (bundle) => keccak256(toBytes(canonicalize(bundle)));
