import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";

// More (1 Dec 2026, #377): the screens put aside while reels come first. Their code and data are untouched.
const ITEMS: { href: string; label: string; sub: string; icon: IconName }[] = [
  { href: "/instagram", label: "News posts", sub: "Instagram carousels (paused)", icon: "instagram" },
  { href: "/x", label: "X", sub: "@tradr_app (not in use)", icon: "xlogo" },
  { href: "/style", label: "Style", sub: "Style guide, references, end slide", icon: "style" },
];

export default function MorePage() {
  return (
    <div className="mx-auto w-full max-w-[640px] px-4 md:px-8 pt-6 md:pt-10 pb-24">
      <h1 className="serif text-[30px] md:text-[34px] leading-none">More</h1>
      <p className="text-[13px] muted mt-1.5">Put aside for now. Everything is still here.</p>
      <div className="more-list">
        {ITEMS.map((i) => (
          <Link key={i.href} href={i.href} className="more-item">
            <span className="more-ic"><Icon name={i.icon} size={19} /></span>
            <span className="flex-1 min-w-0"><span className="block font-semibold text-[15px]">{i.label}</span><span className="block text-[12.5px] muted">{i.sub}</span></span>
            <Icon name="right" size={16} />
          </Link>
        ))}
      </div>
    </div>
  );
}
