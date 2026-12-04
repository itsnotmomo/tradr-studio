// Inspiration requests (#432): what Mohamed pressed in Tradr Media ("Make this exact", "Make it with changes",
// "Make our own"). Sara reads them here and makes the piece in HQ; then marks the request done.
//
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/requests.ts           open requests
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/requests.ts all       every request
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/requests.ts json      open requests as JSON
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/requests.ts done <id> mark one done (reopen <id> undoes it)
import { listRequests, mutateRequest } from "../../src/lib/server/store";
import { REQUEST_LABEL, TYPE_LABEL, pageById } from "../../src/lib/hub";

(async () => {
  const [cmd, id] = process.argv.slice(2);
  if (cmd === "done" || cmd === "reopen") {
    if (!id) throw new Error("usage: requests.ts done <id>");
    const all = await listRequests();
    const r = all.find((x) => x.id === id || x.id.startsWith(id));
    if (!r) throw new Error(`No request ${id}`);
    await mutateRequest(r.id, (x) => { x.status = cmd === "done" ? "done" : "open"; });
    console.log(`${cmd === "done" ? "Done" : "Reopened"}: ${r.id}`);
    return;
  }
  const list = (await listRequests()).filter((r) => cmd === "all" || r.status === "open").sort((a, b) => a.createdAt - b.createdAt);
  if (cmd === "json") { console.log(JSON.stringify(list, null, 1)); return; }
  if (!list.length) { console.log("No open requests."); return; }
  for (const r of list) {
    console.log([
      `${r.id.slice(0, 8)} · ${new Date(r.createdAt).toISOString().slice(0, 16).replace("T", " ")} UTC · ${r.status}`,
      `  ${REQUEST_LABEL[r.mode]}${r.note ? `: "${r.note}"` : ""}`,
      `  for ${pageById(r.page)?.name} → ${TYPE_LABEL[r.type]}`,
      `  from @${r.ref.username} (${r.ref.format}) ${r.ref.url ?? ""}`,
      `  ${r.ref.description.slice(0, 200)}`,
      `  image: ${r.ref.image ?? "-"}`,
    ].join("\n"));
  }
})().then(() => process.exit(0), (e) => { console.error(e.message ?? e); process.exit(1); });
