import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { newsletterJob } from "@/lib/server/newsletter";

export const maxDuration = 120;

// The newsletter job on demand (#432.3/.4; the every-minute tick runs it around the send times by itself).
// GET with "Authorization: Bearer <CRON_SECRET>". Only reads Resend, marks sent emails Posted, and pushes once for a
// draft whose send time passed. It never sends or schedules anything.
export async function GET(req: Request) {
  const want = process.env.CRON_SECRET || "";
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const ok = want.length >= 16 && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try { return NextResponse.json({ ok: true, done: await newsletterJob() }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}
