import { NextResponse } from "next/server";
import { hasPassword, logout } from "@/lib/server/auth";

export async function POST() {
  // #631: with no password stored nothing could let him back in, so he stays signed in.
  if (!(await hasPassword())) return NextResponse.json({ error: "Set a password in Settings first, or you can't sign back in." }, { status: 409 });
  await logout();
  return NextResponse.json({ ok: true });
}
