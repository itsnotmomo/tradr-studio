import { redirect } from "next/navigation";

// Tradr Media opens on Reels (1 Dec 2026, #377: reels are the main work now). The Planner is archived at /planner.
export default function Home() {
  redirect("/reels");
}
