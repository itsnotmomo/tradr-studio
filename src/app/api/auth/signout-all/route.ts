import { route } from "@/lib/server/api";
import { bumpSessionVersion, hasPassword, logout } from "@/lib/server/auth";
import { UserError } from "@/lib/server/store";

export const POST = route(async () => {
  if (!(await hasPassword())) throw new UserError("Set a password first, or you can't sign back in.");
  await bumpSessionVersion();
  await logout();
  return { ok: true };
});
