import { NextResponse } from "next/server";
import { setPasswordByLink } from "@/lib/server/auth";

/** #631: the first password, from a private one-time link. */
export async function POST(req: Request) {
  const { code, next } = (await req.json().catch(() => ({}))) as { code?: string; next?: string };
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const r = await setPasswordByLink(String(code || ""), String(next || ""), ip);
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
