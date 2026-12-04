import { redirect } from "next/navigation";

// Tradr Media v3 (#432) opens on tradr__app. The old Reels screen is at /tradr-app/reels.
export default function Home() {
  redirect("/tradr-app");
}
