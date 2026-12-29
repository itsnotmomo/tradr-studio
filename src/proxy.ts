import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// Everything is private except the login page, the login endpoint, the private-link pair (it checks its one-time code, #631) and the
// scheduler endpoint (which checks its own bearer secret).
const PUBLIC = [/^\/login$/, /^\/api\/auth\/login$/, /^\/choose-password$/, /^\/api\/auth\/choose$/, /^\/api\/cron\//];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  // #571: Tradr HQ presses the newsletter buttons for him with its own key; the route itself checks the key (api.ts hqSigned).
  if (/^\/api\/newsletter\/[^/]+$/.test(pathname) && req.method === "POST" && req.headers.get("x-hq-key")) return NextResponse.next();
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|icon.svg|apple-icon.png|pwa-192.png|pwa-512.png|manifest.webmanifest).*)"],
};
