// #556: the Range book PDF as a download. Behind the login (proxy.ts); the storage address never reaches the page.
import pdf from "@/lib/book/pdf.json";

export async function GET() {
  const r = await fetch(pdf.url);
  if (!r.ok || !r.body) return new Response("The PDF could not be loaded.", { status: 502 });
  return new Response(r.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="The-Range-Method.pdf"',
      ...(r.headers.get("content-length") ? { "Content-Length": r.headers.get("content-length")! } : {}),
      "Cache-Control": "private, no-store",
    },
  });
}
