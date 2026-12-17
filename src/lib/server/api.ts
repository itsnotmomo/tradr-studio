import "server-only";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { requireSession } from "./auth";
import { ConflictError, NotFoundError, UserError } from "./store";

type Handler<C> = (req: Request, ctx: C) => Promise<Response | unknown>;

/**
 * #571: Tradr HQ's runner on the Mac presses the newsletter buttons for him (Approve / Unschedule from the newsletter's
 * chat in HQ). It signs with its own key, HQ_NEWSLETTER_KEY (32+ characters), in "x-hq-key". Only routes that opt in.
 */
export function hqSigned(req: Request): boolean {
  const want = process.env.HQ_NEWSLETTER_KEY || "";
  const got = req.headers.get("x-hq-key") || "";
  return want.length >= 32 && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** Auth check + consistent JSON errors for every private API route. `hq`: HQ's signed calls are let in too (#571). */
export function route<C = unknown>(fn: Handler<C>, opts: { hq?: boolean } = {}) {
  return async (req: Request, ctx: C) => {
    if (!(opts.hq && hqSigned(req)) && !(await requireSession())) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    try {
      const out = await fn(req, ctx);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof NotFoundError) return NextResponse.json({ error: "Not found. It may have been deleted." }, { status: 404 });
      if (e instanceof ConflictError) return NextResponse.json({ error: "Something else changed this at the same moment. Try again." }, { status: 409 });
      console.error(e);
      return NextResponse.json({ error: (e as Error).message || "Something went wrong" }, { status: 500 });
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new UserError("Invalid request body");
  }
}
