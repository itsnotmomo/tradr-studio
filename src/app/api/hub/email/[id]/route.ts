import { route } from "@/lib/server/api";
import { getItem, NotFoundError } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string }> };

// An email's HTML, shown in a sandboxed frame (#432). Blob serves .html as a download, so it is passed through here.
export const GET = route<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const it = await getItem(id);
  if (!it?.htmlUrl || !/\.public\.blob\.vercel-storage\.com\//.test(it.htmlUrl)) throw new NotFoundError("no email");
  const r = await fetch(it.htmlUrl);
  if (!r.ok) throw new NotFoundError("no email");
  return new Response(await r.text(), {
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "sandbox; script-src 'none'", "cache-control": "private, max-age=3600" },
  });
});
