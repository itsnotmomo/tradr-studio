// A private link for Mohamed to choose the first password (#631): works once, for 60 minutes, only while none is stored.
// Usage: npx tsx --env-file=.env.local --conditions=react-server scripts/password-link.ts [base] [seconds]
import { newPasswordCode } from "@/lib/server/auth";

async function main() {
  const base = process.argv[2] || "https://tradr-studio.vercel.app";
  const code = await newPasswordCode(Number(process.argv[3]) || undefined);
  if (!code) throw new Error("A password is already set.");
  console.log(`${base}/choose-password#${code}`);
}

main().then(() => process.exit(0), (e) => {
  console.error((e as Error).message);
  process.exit(1);
});
