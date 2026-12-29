import { body, route } from "@/lib/server/api";
import { bumpSessionVersion, hasPassword, issueSession, setFirstPassword, setPassword, verifyPassword } from "@/lib/server/auth";
import { UserError } from "@/lib/server/store";

/** Is there a password? Settings asks for the current one only when there is. */
export const GET = route(async () => ({ set: await hasPassword() }));

export const POST = route(async (req) => {
  const { current, next } = await body<{ current: string; next: string }>(req);
  if (String(next || "").length < 12) throw new UserError("Use at least 12 characters.");
  if (await hasPassword()) {
    if (!(await verifyPassword(String(current || "")))) throw new UserError("Your current password isn't right.");
    await setPassword(next);
  } else if (!(await setFirstPassword(next))) {
    throw new UserError("A password was just set. Reload the page.");
  }
  await bumpSessionVersion(); // other devices sign in again with the new password
  await issueSession();
  return { ok: true };
});
