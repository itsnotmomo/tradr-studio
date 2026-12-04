"use client";

// Inspiration (#432): other people's content for this page and type (the Inspo archive, sorted by account and format).
// Three buttons on each: "Make this exact" · "Make it with changes" (a short note) · "Make our own". A press saves a
// request Sara reads in HQ (scripts/media/requests.ts, or GET /api/requests); the item then shows "Requested".
// Nothing is made here.
import { useMemo, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/client/api";
import { Spinner, n } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/toast";
import { SheetBox } from "@/components/media/reels";
import { REQUEST_LABEL, TYPE_LABEL, typeInText, type HubPage, type RequestMode, type TypeId } from "@/lib/hub";
import type { MediaRequest } from "@/lib/items";
import { useActs } from "./data";

type Insp = { id: string; url: string | null; username: string | null; description: string; format: string | null; likes: number | null; comments: number | null; postedAt: string | null; images: { url: string; w?: number; h?: number }[] };

const STEP = 12;

export function Inspiration({ page, type, requests }: { page: HubPage; type: TypeId; requests: MediaRequest[] }) {
  const [account, setAccount] = useState<string | null>(null);
  const { data, isLoading } = useSWR<{ items: Insp[]; accounts: { username: string; count: number }[]; account: string | null }>(
    `/api/hub/inspo?page=${page.id}&type=${type}${account ? `&account=${encodeURIComponent(account)}` : ""}`, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
  const [shown, setShown] = useState(STEP);
  const pick = (a: string) => { setAccount(a); setShown(STEP); };
  const current = data?.account ?? account;
  const [open, setOpen] = useState<Insp | null>(null);
  const asked = useMemo(() => {
    const m = new Map<string, MediaRequest>();
    for (const r of requests) if (r.page === page.id && r.type === type && !m.has(r.ref.id)) m.set(r.ref.id, r);
    return m;
  }, [requests, page.id, type]);
  const items = data?.items ?? [];
  const tall = type === "reels" || type === "stories";

  return (
    <section className="hb-insp" aria-label="Inspiration">
      <h2 className="hb-h2">Inspiration · {TYPE_LABEL[type]}</h2>
      <p className="hb-sub">Other people&apos;s {typeInText(type)}. Pick one and Sara&apos;s team makes it in HQ.</p>
      {(data?.accounts?.length ?? 0) > 0 && (
        <div className="hb-accts" role="tablist" aria-label="Account">
          {data!.accounts.map((a) => (
            <button key={a.username} role="tab" aria-selected={a.username === current} className="hb-acct" data-on={a.username === current || undefined} onClick={() => pick(a.username)}>
              @{a.username} <span>{a.count}</span>
            </button>
          ))}
        </div>
      )}
      {current && items.length > 0 && <p className="hb-sub small">@{current} · most liked first</p>}
      {isLoading ? <div className="hb-loading"><Spinner /></div> : !items.length ? (
        <div className="hb-empty small">Nothing collected yet for {typeInText(type)} on {page.name}. Send Sara screenshots or links in HQ and they&apos;ll show here.</div>
      ) : (
        <>
          <div className={`hb-igrid${tall ? " tall" : ""}`}>
            {items.slice(0, shown).map((it) => {
              const r = asked.get(it.id);
              return (
                <button key={it.id} className="hb-itile" onClick={() => setOpen(it)}>
                  <img src={it.images[0].url} alt="" loading="lazy" />
                  {it.images.length > 1 && <span className="hb-count">{it.images.length}</span>}
                  {r && <span className="hb-req">Requested</span>}
                  <span className="hb-itile-f"><b>@{it.username}</b>{it.likes != null && <span>♥ {n(it.likes)}</span>}</span>
                </button>
              );
            })}
          </div>
          {shown < items.length && <button className="btn hb-more" onClick={() => setShown((s) => s + STEP * 2)}>Show more · {items.length - shown} left</button>}
        </>
      )}
      {open && <InspSheet it={open} page={page} type={type} req={asked.get(open.id) ?? null} onClose={() => setOpen(null)} />}
    </section>
  );
}

function InspSheet({ it, page, type, req, onClose }: { it: Insp; page: HubPage; type: TypeId; req: MediaRequest | null; onClose: () => void }) {
  const { request } = useActs();
  const toast = useToast();
  const [noteFor, setNoteFor] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<RequestMode | null>(null);
  const send = async (mode: RequestMode) => {
    setBusy(mode);
    try {
      const r = await request({ mode, note: mode === "changes" ? note : "", page: page.id, type, inspoId: it.id });
      if (r) { toast(`Requested: ${REQUEST_LABEL[mode]}. Sara sees it in HQ.`, { ms: 2400 }); onClose(); }
    } finally { setBusy(null); }
  };
  return (
    <SheetBox title={`@${it.username ?? "unknown"}`} onClose={onClose}>
      <div className="hb-isheet-media">
        {it.images.map((im, k) => <img key={im.url + k} src={im.url} alt={`${k + 1}`} />)}
      </div>
      {req && <p className="hb-isheet-req">Requested {new Date(req.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}: {REQUEST_LABEL[req.mode]}{req.note ? ` (“${req.note}”)` : ""}{req.status === "done" ? " · done" : ""}</p>}
      <div className="hb-ibtns">
        <button className="btn primary" disabled={!!busy} onClick={() => send("exact")}>{busy === "exact" ? <Spinner /> : REQUEST_LABEL.exact}</button>
        <button className="btn" disabled={!!busy} aria-pressed={noteFor} onClick={() => setNoteFor((x) => !x)}>{REQUEST_LABEL.changes}</button>
        <button className="btn" disabled={!!busy} onClick={() => send("own")}>{busy === "own" ? <Spinner /> : REQUEST_LABEL.own}</button>
      </div>
      {noteFor && (
        <div className="hb-inote">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What should be different? A few words." autoFocus />
          <button className="btn primary" disabled={!note.trim() || !!busy} onClick={() => send("changes")}>{busy === "changes" ? <Spinner /> : "Send"}</button>
        </div>
      )}
      {it.description && <p className="hb-isheet-d">{it.description}</p>}
      <p className="hb-isheet-m">
        {it.format}{it.likes != null ? ` · ♥ ${n(it.likes)}` : ""}{it.comments != null ? ` · 💬 ${n(it.comments)}` : ""}
        {it.url && <> · <a href={it.url} target="_blank" rel="noreferrer" className="rg-link">Open on Instagram <Icon name="ext" size={12} /></a></>}
      </p>
    </SheetBox>
  );
}
