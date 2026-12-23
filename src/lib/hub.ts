// Tradr Media v3 (4 Dec 2026, #432): a showroom plus scheduling. Page → channel → a gallery per content type.
// All creation and changes happen in HQ with Sara; here Mohamed looks at everything, schedules and marks things posted.
// This file is the one place that says which pages, channels and content types exist, and what they are called.
// Names are lowercase, written like the handles (Mohamed, 4 Dec 2026).

export type HubPageId = "tradr_app" | "range_fx" | "tradr_social" | "newsletter";
export type ChannelId = "instagram" | "telegram" | "email" | "x";
export type TypeId = "stories" | "posts" | "reels" | "highlights" | "group" | "bot" | "dms" | "monday" | "thursday" | "tweets" | "xprofile";
export type ItemState = "draft" | "scheduled" | "posted";

/** Tradr Markets' Instagram handle (Mohamed, 4 Dec 2026: all lowercase). */
export const TRADR_MARKETS_HANDLE = "tradrmarkets";

export type HubChannel = { id: ChannelId; label: string; types: TypeId[]; facts?: string[] };
export type HubPage = {
  id: HubPageId;
  slug: string;
  /** Shown everywhere: lowercase, like the handle. */
  name: string;
  /** Instagram handle without "@" ("" = not known yet). */
  handle: string;
  /** The Instagram page id in Tradr Media's reel scheduling (Settings → Pages), when it has one. */
  igPage: string | null;
  color: string;
  bio: string | null;
  links: { label: string; url: string }[];
  channels: HubChannel[];
};

/** Tradr on X (#610, 23 Dec 2026): tweets kept here as drafts. Nothing here posts to X; "xprofile" is the profile's look. */
export const X_HANDLE = "tradr_app";
const X: HubChannel = { id: "x", label: "X", types: ["tweets", "xprofile"], facts: [`@${X_HANDLE} on X`, "Nothing posts by itself"] };

const IG: HubChannel = { id: "instagram", label: "Instagram", types: ["stories", "posts", "reels", "highlights"] };

export const HUB_PAGES: HubPage[] = [
  {
    id: "tradr_app", slug: "tradr-app", name: "tradr__app", handle: "tradr__app", igPage: "tradr_app", color: "#16a34a",
    bio: "World's biggest social media platform for traders. Available on IOS and Web", links: [],
    channels: [IG, X],
  },
  {
    id: "range_fx", slug: "range-fx", name: "range.fx", handle: "range.fx", igPage: "range_fx", color: "#ea7a0c",
    bio: null, links: [],
    channels: [IG, {
      id: "telegram", label: "Telegram", types: ["group", "bot", "dms"],
      facts: ["Group: 5,400+ members", "Bot: 2,500+ users", "DMs: 400+ old leads"],
    }],
  },
  {
    id: "tradr_social", slug: "tradr-markets", name: "tradr markets", handle: TRADR_MARKETS_HANDLE, igPage: "tradr_social", color: "#dc2626",
    bio: null, links: [],
    channels: [IG],
  },
  {
    id: "newsletter", slug: "newsletter", name: "newsletter", handle: "", igPage: null, color: "#2563eb",
    bio: "Sent from Resend to all contacts.", links: [{ label: "tradr.me/monday-recap", url: "https://tradr.me/monday-recap" }],
    channels: [{ id: "email", label: "Email", types: ["monday", "thursday"] }],
  },
];

/** tradr markets opens on "To review" (#432, 5 Dec 2026): the news run's drafts, the old Studio layout. */
export const REVIEW_PAGE: HubPageId = "tradr_social";
export const REVIEW_HREF = "/tradr-markets/review";

export const TYPE_LABEL: Record<TypeId, string> = {
  stories: "Stories", posts: "Posts", reels: "Reels", highlights: "Highlights",
  group: "Group posts", bot: "Bot", dms: "DMs", monday: "Monday Brief", thursday: "Thursday email",
  tweets: "Tweets", xprofile: "Profile look",
};
/** One item of the type, in words ("a story"). */
export const TYPE_ONE: Record<TypeId, string> = {
  stories: "story set", posts: "post", reels: "reel", highlights: "highlight",
  group: "group post", bot: "bot message", dms: "DM", monday: "Monday Brief", thursday: "Thursday email",
  tweets: "tweet", xprofile: "profile look",
};
/** A type's name inside a sentence ("no reels yet", but "no Monday Brief yet"). */
export const typeInText = (t: TypeId) => (t === "monday" || t === "thursday" ? TYPE_LABEL[t] : TYPE_LABEL[t].toLowerCase());
export const STATE_LABEL: Record<ItemState, string> = { draft: "Draft", scheduled: "Scheduled", posted: "Posted" };

/** Posts and reels are scheduled through the Mac's poster (Instagram's own scheduler); the rest are tracked by hand. */
export const POSTER_TYPES: TypeId[] = ["posts", "reels"];
export const channelOf = (t: TypeId): ChannelId =>
  t === "tweets" || t === "xprofile" ? "x" : t === "group" || t === "bot" || t === "dms" ? "telegram" : t === "monday" || t === "thursday" ? "email" : "instagram";

export const pageBySlug = (slug: string) => HUB_PAGES.find((p) => p.slug === slug) ?? null;
export const pageById = (id: string) => HUB_PAGES.find((p) => p.id === id) ?? null;
export const typesOf = (p: HubPage) => p.channels.flatMap((c) => c.types);
export const isTypeId = (x: unknown): x is TypeId => typeof x === "string" && x in TYPE_LABEL;
export const isHubPageId = (x: unknown): x is HubPageId => typeof x === "string" && HUB_PAGES.some((p) => p.id === x);
export const hrefOf = (p: HubPage, t: TypeId) => `/${p.slug}/${t}`;

// ---------- Inspiration: other people's content, sorted into a page and a type ----------

/** Which page each collected Instagram account inspires (the Inspo archive, 772 posts). Unknown accounts: tradr__app. */
export const INSPO_ACCOUNT_PAGE: Record<string, HubPageId> = {
  tradezella: "tradr_app",
  manfxtrade: "range_fx",
  zcfxtrading: "range_fx",
  tradespad: "range_fx",
  _trading_motivation_: "range_fx",
  "_trading.motivation_": "range_fx",
  thetradingclips: "range_fx",
  coinsauce: "tradr_social",
};
/** #432.5: the friends whose carousels feed the tradr__app dark carousels (they allowed remakes). Shown under
 *  tradr__app → Posts → Inspiration as well as on their own page. */
export const DARK_POST_REFS = ["zcfxtrading", "tradezella", "tradespad"];
/** #432.8: the order of the account switcher in Inspiration (his pick: TradeSpad first); the rest follow by size. */
export const INSPO_ACCOUNT_ORDER = ["tradespad", "tradezella", "zcfxtrading"];
/** The Inspo archive's format → our content type. */
export const INSPO_FORMAT_TYPE: Record<string, TypeId> = { Reel: "reels", Carousel: "posts", Image: "posts" };

export type RequestMode = "exact" | "changes" | "own";
export const REQUEST_LABEL: Record<RequestMode, string> = {
  exact: "Make this exact", changes: "Make it with changes", own: "Make our own",
};
