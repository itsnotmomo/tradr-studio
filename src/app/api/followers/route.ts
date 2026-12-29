import { route } from "@/lib/server/api";
import { fieldsOf } from "@/lib/server/db";
import { LK } from "@/lib/langs";

export const GET = route(async () => {
  const rows = await Promise.all(LK.map((k) => fieldsOf(`followers:${k}`)));
  return Object.fromEntries(LK.map((k, i) => [k, Object.fromEntries(Object.entries(rows[i]).map(([d, n]) => [d, Number(n)]))]));
});
