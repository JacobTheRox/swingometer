import { packFor } from "../packs";
import { execute } from "./compute";

self.onmessage = async (e: MessageEvent) => {
  const { id, hash, j } = e.data;
  try { self.postMessage({ id, result: await execute(await packFor(hash), j) }); }
  catch (err: any) { self.postMessage({ id, error: String(err?.message ?? err) }); }
};
