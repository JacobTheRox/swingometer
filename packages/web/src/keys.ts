const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** A 26-character account key (130 bits), generated in the browser; the server only ever sees its hash. */
export function generateAccountKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(26));
  return Array.from(b, (x) => CROCKFORD[x & 31]).join("");
}
export const groupKey = (k: string, size = 5): string => (k.match(new RegExp(`.{1,${size}}`, "g")) ?? []).join("-");
export const normaliseKey = (s: string): string => s.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
