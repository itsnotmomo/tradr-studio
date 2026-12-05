"use client";

// Settings → Pages (1 Dec 2026, #380): the Instagram pages Tradr Media schedules to. Name, handle, colour, default
// times, order; add a page. Pages are never removed (their reels would lose their place). Whether the poster is
// connected is read-only here: the poster on the Mac sets it (scripts/news/connect-page.sh).
import { useState } from "react";
import useSWR, { mutate as mutateGlobal } from "swr";
import { Spinner } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api, fetcher } from "@/lib/client/api";
import type { NewsDesk, ReelPage } from "@/lib/news";
import { LEGACY_PAGE, PAGE_COLORS, cleanHandle, pageReady, pagesOf, pageTimes } from "@/lib/pages";
import { DAILY_SLOTS, slotWord } from "@/lib/daily";
import { pageById } from "@/lib/hub";

type Draft = { id?: string; name: string; handle: string; color: string; times: [string, string]; ready?: ReelPage["ready"] };
const KEY = "/api/news/desk";

export function PagesSettings() {
  const { data, mutate } = useSWR<NewsDesk>(KEY, fetcher, { revalidateOnFocus: false });
  if (!data) return <section className="card p-4"><Spinner /></section>;
  // Re-keyed on what is saved, so the form restarts from the saved pages after Save.
  return <Editor key={JSON.stringify(data.pages ?? null) + JSON.stringify(data.reelSlots ?? null)} data={data} mutate={mutate} />;
}

function Editor({ data, mutate }: { data: NewsDesk; mutate: (d: NewsDesk, o: { revalidate: boolean }) => Promise<unknown> }) {
  const toast = useToast();
  const [rows, setRows] = useState<Draft[]>(() => pagesOf(data).map((p) => ({ ...p, times: pageTimes(data, p) })));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const set = (i: number, patch: Partial<Draft>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) => setRows((r) => { const j = i + by; if (j < 0 || j >= r.length) return r; const n = [...r]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const add = () => setRows((r) => (r.length >= 8 ? r : [...r, { name: "New page", handle: "", color: PAGE_COLORS[r.length % PAGE_COLORS.length], times: ["15:00", "21:00"] }]));

  const save = async () => {
    setBusy(true);
    try {
      const legacy = rows.find((r) => r.id === LEGACY_PAGE);
      const slots = pageTimes(data, pagesOf(data).find((p) => p.id === LEGACY_PAGE)!);
      // @tradr__app's times are the old default times (its scheduled reels follow them, as before).
      if (legacy && (legacy.times[0] !== slots[0] || legacy.times[1] !== slots[1])) await api(KEY, { body: { action: "reelSlots", times: legacy.times } });
      const next = await api<NewsDesk>(KEY, { body: { action: "pages", pages: rows.map((r) => ({ id: r.id, name: r.name, handle: r.handle, color: r.color, times: r.times })) } });
      await mutate(next, { revalidate: false });
      void mutateGlobal("/api/news");
      toast("Pages saved.", { ms: 2000 });
    } catch (e) { toast((e as Error).message, { tone: "error" }); } finally { setBusy(false); }
  };

  return (
    <section id="pages" className="card p-4 flex flex-col gap-3 scroll-mt-4">
      <h2 className="font-bold text-[15px]">Pages <span className="muted font-medium text-[13px]">· posts and reels</span></h2>
      <p className="text-[13px] muted">All posts and reels live in one library. Each page has its own schedule. Daily slots (Rome) are your plan of 5 Dec: Schedule offers them first; you still choose, nothing schedules by itself.</p>
      <div className="pg-set">
        {rows.map((r, i) => {
          const saved = data.pages?.find((p) => p.id === r.id) ?? pagesOf(data).find((p) => p.id === r.id);
          const isLegacy = r.id === LEGACY_PAGE;
          const connected = saved ? pageReady(saved) : false;
          const handleChanged = !!saved && cleanHandle(saved.handle) !== cleanHandle(r.handle);
          return (
            <div key={r.id ?? `new-${i}`} className="pg-set-card" style={{ "--pc": r.color } as React.CSSProperties}>
              <div className="pg-set-top">
                <input type="text" value={r.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Page name" style={{ flex: 1, fontWeight: 650 }} maxLength={30} />
                <button className="icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
                <button className="icon-btn" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Move down">↓</button>
              </div>
              <div className="pg-set-grid">
                <label><span className="pg-set-lab">Instagram handle</span>
                  <input type="text" value={r.handle ? `@${r.handle.replace(/^@+/, "")}` : ""} placeholder="@handle" autoCapitalize="none" autoCorrect="off" onChange={(e) => set(i, { handle: e.target.value.replace(/^@+/, "") })} aria-label="Instagram handle" style={{ width: "100%" }} />
                </label>
                {r.id && DAILY_SLOTS[r.id] ? (
                  <div><span className="pg-set-lab">Daily slots (Rome)</span>
                    <div className="text-[13px]">{(["posts", "reels"] as const).map((k) => `${DAILY_SLOTS[r.id!][k].join(" + ")} ${slotWord(r.id!, k)}${DAILY_SLOTS[r.id!][k].length > 1 ? "s" : ""}`).join(" · ")}</div>
                  </div>
                ) : (
                  <div><span className="pg-set-lab">Default times (Rome)</span>
                    <div className="flex gap-2">
                      <input type="time" value={r.times[0]} onChange={(e) => set(i, { times: [e.target.value, r.times[1]] })} aria-label="First time" />
                      <input type="time" value={r.times[1]} onChange={(e) => set(i, { times: [r.times[0], e.target.value] })} aria-label="Second time" />
                    </div>
                  </div>
                )}
              </div>
              <div><span className="pg-set-lab">Colour</span>
                <div className="pg-sw">{PAGE_COLORS.map((c) => <button key={c} style={{ "--c": c } as React.CSSProperties} aria-pressed={r.color === c} aria-label={`Colour ${c}`} onClick={() => set(i, { color: c })} />)}</div>
              </div>
              {isLegacy ? (
                <div className="pg-conn" data-ok>Connected: the poster on the Mac posts to this page, exactly as before.</div>
              ) : !r.id ? (
                <div className="pg-conn">Save the page first, then connect it.</div>
              ) : (
                <div className="pg-conn" data-ok={connected || undefined}>
                  {!r.handle ? "No Instagram handle yet. Add it, save, then connect the page."
                    : connected && !handleChanged ? `Connected: the poster is signed in as @${saved?.ready?.handle}.`
                    : "Not connected yet. Posts and reels scheduled here show “Post by hand” (Download, Copy caption) with a reminder at their time."}
                  {r.handle && !(connected && !handleChanged) && r.id && (
                    <>
                      {" "}<button className="rg-link" onClick={() => setOpen(open === r.id ? null : r.id!)}>How to connect</button>
                      {open === r.id && (
                        <ol className="pg-steps">
                          <li>On the Mac, open Finder → Documents → Tradr and double-click <b>Connect {pageById(r.id!)?.name ?? r.name}.command</b>.</li>
                          <li>A Chrome window opens on Instagram. Sign in as <b>@{cleanHandle(r.handle)}</b> only (type any code Instagram sends you).</li>
                          <li>Close that Chrome window. The Terminal window checks the account and says Done: close it too.</li>
                          <li>Come back here and refresh: this card says Connected.</li>
                        </ol>
                      )}
                    </>
                  )}
                </div>
              )}
              {handleChanged && !isLegacy && <p className="text-[12px] muted">The handle changed: after saving, the page is unconnected until you connect it again.</p>}
            </div>
          );
        })}
      </div>
      <div className="flex gap-2">
        <button className="btn" onClick={add} disabled={rows.length >= 8}>Add a page</button>
        <button className="btn primary" onClick={save} disabled={busy}>{busy ? <Spinner /> : "Save pages"}</button>
      </div>
    </section>
  );
}
