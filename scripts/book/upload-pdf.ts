// #556: put the Range book PDF on Vercel Blob and record its address for /api/book/pdf.
// The address is never shown on the page: the PDF is streamed through Tradr Media's login.
// Run: node --env-file=../tradrig/.env.local --import tsx scripts/book/upload-pdf.ts [path-to-pdf]
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { put } from "@vercel/blob";

async function main() {
const file = process.argv[2] ?? path.join(homedir(), "Documents/Tradr/range-mastermind-556/book/Range-book.pdf");
const buf = readFileSync(file);
const { url } = await put("book/the-range-method.pdf", buf, { access: "public", addRandomSuffix: true, contentType: "application/pdf" });
const out = path.join(__dirname, "../../src/lib/book/pdf.json");
writeFileSync(out, JSON.stringify({ url, bytes: buf.length, uploadedAt: new Date().toISOString() }, null, 2) + "\n");
console.log("ok", url, buf.length);
}
main().catch((e) => { console.error(e); process.exit(1); });
