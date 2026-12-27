import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalJson, sha256Hex } from "@swingometer/engine";

describe("sha256", () => {
  it("matches node:crypto across padding boundaries and unicode", () => {
    const samples = ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(63), "a".repeat(64), "a".repeat(119), "a".repeat(120), "é€😀 swing", "x".repeat(10000)];
    for (const s of samples) expect(sha256Hex(s)).toBe(createHash("sha256").update(s, "utf8").digest("hex"));
  });
});

describe("canonical JSON", () => {
  it("sorts keys, drops whitespace and is stable under key reordering", () => {
    const a = { b: 1, a: [3, 2, { y: 1, x: 2 }], c: "z" };
    const b = { c: "z", a: [3, 2, { x: 2, y: 1 }], b: 1 };
    expect(canonicalJson(a)).toBe('{"a":[3,2,{"x":2,"y":1}],"b":1,"c":"z"}');
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });
  it("rejects floats, -0 and non-finite numbers", () => {
    expect(() => canonicalJson({ a: 1.5 })).toThrow();
    expect(() => canonicalJson({ a: -0 })).toThrow();
    expect(() => canonicalJson({ a: NaN })).toThrow();
  });
  it("escapes minimally, with lower-case \\u00xx for control characters", () => {
    expect(canonicalJson('a"b\\c\n\u001f/é')).toBe('"a\\"b\\\\c\\u000a\\u001f/é"');
  });
});
