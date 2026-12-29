"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";

// #631: opened from a private link, /choose-password#<code>. The code sits after the #, so it is never in a server's logs,
// and opening the page doesn't use it up: only saving a password does.
export default function ChoosePassword() {
  const [next, setNext] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/auth/choose", { body: { code: location.hash.slice(1), next } });
      location.replace("/");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh flex items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-[360px] p-6 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={44} height={44} className="rounded-[11px] border" style={{ borderColor: "var(--line)" }} />
          <div>
            <div className="serif text-[26px] leading-tight">Tradr Media</div>
            <div className="text-[12px] muted">Choose your password.</div>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="next">New password (12+ characters)</label>
          <input id="next" className="field" type={show ? "text" : "password"} autoComplete="new-password" autoCapitalize="none" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} />
          <label className="flex items-center gap-2 mt-2 text-[13px] muted">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password
          </label>
        </div>
        {error && <div role="alert" className="text-[13px]" style={{ color: "var(--danger)" }}>{error}</div>}
        <button className="btn primary" disabled={busy || next.length < 12}>{busy ? "Saving…" : "Save and sign in"}</button>
      </form>
    </main>
  );
}
