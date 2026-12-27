import { hashString } from "./sha256";

/** Canonical JSON (spec 6.1): sorted keys (UTF-16 order), no whitespace, integers only, minimal escaping. */
export function canonicalJson(value: unknown): string {
  const parts: string[] = [];
  write(value, parts);
  return parts.join("");
}

function writeString(s: string, out: string[]): void {
  let r = '"';
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    if (ch === 0x22) r += '\\"';
    else if (ch === 0x5c) r += "\\\\";
    else if (ch < 0x20) r += "\\u" + ch.toString(16).padStart(4, "0");
    else r += s[i];
  }
  out.push(r + '"');
}

function write(v: unknown, out: string[]): void {
  if (v === null) { out.push("null"); return; }
  switch (typeof v) {
    case "boolean": out.push(v ? "true" : "false"); return;
    case "string": writeString(v, out); return;
    case "number":
      if (!Number.isSafeInteger(v) || Object.is(v, -0)) throw new Error(`canonicalJson: non-integer or -0 number ${v}`);
      out.push(String(v)); return;
    case "object": {
      if (Array.isArray(v)) {
        out.push("[");
        for (let i = 0; i < v.length; i++) { if (i) out.push(","); write(v[i], out); }
        out.push("]"); return;
      }
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
      out.push("{");
      for (let i = 0; i < keys.length; i++) {
        if (i) out.push(",");
        writeString(keys[i], out); out.push(":"); write(o[keys[i]], out);
      }
      out.push("}"); return;
    }
    default: throw new Error(`canonicalJson: unsupported type ${typeof v}`);
  }
}

/** Hash of a value's canonical JSON. */
export const hashValue = (v: unknown): string => hashString(canonicalJson(v));
