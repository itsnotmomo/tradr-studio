import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sendNtfy } from "@/lib/server/notify";

// #432.5 (4 Dec 2026): the Mac's content runs send their "N new drafts ready" push to Mohamed's phone through here,
// so it goes out from Vercel (the Mac's own ntfy allowance is shared with HQ and can run out). Text only.
// POST {title, message, path} with "Authorization: Bearer <CRON_SECRET>". path = where the tap opens (starts with "/").
export async function POST(req: Request) {
  const want = process.env.CRON_SECRET || "";
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const ok = want.length >= 16 && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { title?: unknown; message?: unknown; path?: unknown };
  const title = String(b.title ?? "").trim().slice(0, 120), message = String(b.message ?? "").trim().slice(0, 3500);
  const path = typeof b.path === "string" && /^\/[\w\-/?=&.]*$/.test(b.path) ? b.path : "/";
  if (!title || !message) return NextResponse.json({ error: "title and message" }, { status: 400 });
  try { await sendNtfy(title, message, path); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
  return NextResponse.json({ ok: true });
}
