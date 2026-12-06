// A clip reel's cover on Instagram's web composer (#432, Mohamed 6 Dec 2026). Used by poster.ts on the Edit step of a
// tradr markets reel: "Cover photo → Select from computer", then it checks Instagram shows the photo. Never skipped
// silently: if the cover can't be set, it throws and the hand-over stops (the reel goes back to "Post by hand").
// Kept in its own file so it is tested against a local copy of that step (igcover.test.ts), never in a real account.
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Page } from "playwright-core";

export type CoverToSet = { url: string; person: string };

/** Downloads the cover to a temp file. */
export async function coverFile(id: string, cover: CoverToSet, dir = path.join(os.tmpdir(), "tradr-poster", id)) {
  const r = await fetch(cover.url);
  if (!r.ok) throw new Error(`Couldn't download the cover (${r.status}).`);
  const file = path.join(dir, "cover.jpg");
  await mkdir(dir, { recursive: true });
  await writeFile(file, Buffer.from(await r.arrayBuffer()));
  return file;
}

/** On the Edit step: uploads the cover photo as the reel's cover and checks it took. Throws if it didn't. */
export async function setCover(page: Page, file: string, { waitMs = 30000, settleMs = 2500 } = {}) {
  const dlg = page.locator('[role="dialog"]').filter({ hasText: /Cover photo/i }).last();
  await dlg.waitFor({ timeout: waitMs }).catch(() => { throw new Error("Instagram's Edit step has no Cover photo section: cover not set."); });
  // The cover's file input is the one that takes only images (the composer's first input took the video).
  const inputs = dlg.locator('input[type="file"]');
  const n = await inputs.count();
  let idx = -1;
  for (let k = 0; k < n; k++) {
    const accept = (await inputs.nth(k).getAttribute("accept")) ?? "";
    if (/image/.test(accept) && !/video/.test(accept)) { idx = k; break; }
  }
  if (idx >= 0) await inputs.nth(idx).setInputFiles(file);
  else {
    const sel = dlg.getByText(/Select from computer/i).first();
    if (!(await sel.isVisible().catch(() => false))) throw new Error("Couldn't find Instagram's 'Select from computer' for the cover.");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10000 }), sel.click()]);
    await chooser.setFiles(file);
  }
  await page.waitForTimeout(settleMs);
  // Instagram shows the picked photo as the cover preview (a blob: image in the Cover photo section).
  const shown = await dlg.evaluate((el) => [...el.querySelectorAll("img")].some((im) => (im as HTMLImageElement).src.startsWith("blob:") && (im as HTMLImageElement).naturalWidth > 0));
  if (!shown) throw new Error("Instagram didn't show the cover after the upload: cover not set.");
}
