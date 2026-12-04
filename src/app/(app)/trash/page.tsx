"use client";

// Trash (#432): everything moved to the Trash, plus reels and posts rejected before v3. Restore puts it back in its
// gallery; "Delete forever" (Trash only, after a confirm) is the only real delete, as in v2.
import { useState } from "react";
import { Spinner } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/toast";
import { api } from "@/lib/client/api";
import { Confirm } from "@/components/media/reels";
import { useActs, useHub, useNow, homeOf } from "@/components/hub/data";
import { pageById, TYPE_ONE } from "@/lib/hub";
import { isReel, type NewsDraft } from "@/lib/news";
import { relDay } from "@/components/hub/fmt";
import { romeDay } from "@/lib/reels";

type Row = { key: string; title: string; cover: string | null; what: string; when: number; restore: () => Promise<unknown>; forget?: () => Promise<unknown> };

export default function TrashPage() {
  const { data, mutate } = useHub();
  const now = useNow(data?.now);
  const { actNews, actItem } = useActs();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<Row | null>(null);
  const cover = (d: NewsDraft) => d.slides[0]?.poster ?? (d.slides[0]?.kind === "image" ? d.slides[0].url : null);
  const rows: Row[] = !data ? [] : [
    ...data.drafts.filter((d) => d.trashedAt || d.status === "rejected").map((d) => ({
      key: `n:${d.id}`, title: d.title, cover: cover(d), when: d.trashedAt ?? d.updatedAt,
      what: `${isReel(d) ? "Reel" : "Post"} · ${pageById(homeOf(d, now))?.name} · ${d.trashedAt ? "in the Trash" : "rejected"}`,
      restore: () => actNews(d, "restore"),
      forget: d.trashedAt ? async () => { await api(`/api/news/${d.id}`, { method: "DELETE" }); await mutate(); } : undefined,
    })),
    ...data.items.filter((it) => it.trashedAt).map((it) => ({
      key: `i:${it.id}`, title: it.title, cover: it.cover?.url ?? (it.media[0]?.kind === "image" ? it.media[0].url : it.media[0]?.poster ?? null), when: it.trashedAt!,
      what: `${TYPE_ONE[it.type]} · ${pageById(it.page)?.name} · in the Trash`, restore: () => actItem(it, "restore"),
    })),
  ].sort((a, b) => b.when - a.when);

  const run = async (key: string, fn: () => Promise<unknown>, msg: string) => {
    setBusy(key);
    try { await fn(); toast(msg, { ms: 1600 }); } catch (e) { toast((e as Error).message, { tone: "error" }); } finally { setBusy(null); }
  };

  return (
    <div className="hb">
      <h1 className="hb-name" style={{ fontSize: 30 }}>Trash</h1>
      <p className="hb-sub">Restore puts it back in its gallery.</p>
      {!data ? <div className="hb-loading"><Spinner size={20} /></div> : !rows.length ? <div className="hb-empty">The Trash is empty.</div> : (
        <ul className="hb-trashlist">
          {rows.map((r) => (
            <li key={r.key}>
              {r.cover ? <img src={r.cover} alt="" /> : <span className="hb-slot-ph" />}
              <div className="min-w-0 flex-1"><div className="hb-tl-t">{r.title}</div><div className="hb-tl-w">{r.what} · {relDay(romeDay(r.when), now)}</div></div>
              <button className="btn" disabled={busy === r.key} onClick={() => run(r.key, r.restore, "Restored.")}>{busy === r.key ? <Spinner /> : <><Icon name="undo" size={15} />Restore</>}</button>
              {r.forget && <button className="icon-btn" aria-label="Delete forever" title="Delete forever" onClick={() => setAsk(r)}><Icon name="trash" size={17} /></button>}
            </li>
          ))}
        </ul>
      )}
      {ask && <Confirm title="Delete forever?" body={`“${ask.title}” is removed for good. This can't be undone.`} action="Delete forever"
        onNo={() => setAsk(null)} onYes={() => { const r = ask; setAsk(null); void run(r.key, r.forget!, "Deleted."); }} />}
    </div>
  );
}
