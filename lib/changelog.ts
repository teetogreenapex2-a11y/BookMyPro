// The "What's new" list. Newest first. To announce something, add an entry
// at the TOP with a new unique id - the banner and the dot on More light up
// for everyone who hasn't seen it yet.
// audience: "all" | "staff" (owners and instructors) | "player"

export type ChangeEntry = { id: string; date: string; title: string; text: string; audience: "all" | "staff" | "player" };

export const CHANGELOG: ChangeEntry[] = [
  {
    id: "2026-12-03-barcode",
    date: "Dec 3, 2026",
    title: "Barcode scanning in the shop",
    text: "In Shop, open the new Scan tab. Scan an item with your phone camera or a handheld scanner to ring up a counter sale or to add stock when a delivery arrives. The first time you scan a new barcode, pick which item it belongs to.",
    audience: "staff",
  },
  {
    id: "2026-12-02-draw-tools",
    date: "Dec 2, 2026",
    title: "More ways to draw on swing videos",
    text: "On the Compare screen you can now add arrows and typed notes, drop a straight up-and-down or side-to-side guide line with one tap, and erase a single mark instead of clearing everything.",
    audience: "all",
  },
  {
    id: "2026-11-26-discounts",
    date: "Nov 26, 2026",
    title: "Discount codes for lessons and fittings",
    text: "Offer a percent or dollar amount off. Open Discounts in More, make a code, and share it. Customers enter it when they book and see their new price before they pay. You can limit a code to lessons or fittings, one instructor, or an end date, and turn it off any time.",
    audience: "staff",
  },
  {
    id: "2026-11-23-compare-pro",
    date: "Nov 23, 2026",
    title: "Smarter swing compare",
    text: "Compare now lets you tap Mark impact on each swing so both play in sync at impact, step both videos one frame at a time, switch to an Overlay that ghosts one swing over the other, and draw lines, angles and circles right on the video. You can filter by club, see notes pinned to a moment, and save the comparison as one video with the voice-over. Instructors can also save a frame to Swing Sketch. Progress now has a monthly recap and one-tap Then vs now buttons.",
    audience: "all",
  },
  {
    id: "2026-11-23-instructor-profile",
    date: "Nov 23, 2026",
    title: "Full instructor profile pages",
    text: "Tap View full profile under an instructor's bio to see a bigger photo, their full bio, their rating and what students say, with a button to book with them. Instructors can edit their bio and photo in Settings.",
    audience: "all",
  },
  {
    id: "2026-11-16-topbar",
    date: "Nov 16, 2026",
    title: "A menu bar on the website",
    text: "On a computer, the website now has a menu bar across the top with your main pages and a More menu for everything else - the same layout as the app.",
    audience: "all",
  },
  {
    id: "2026-11-15-progress",
    date: "Nov 15, 2026",
    title: "Your swing progress",
    text: "Each student now has a Progress card: how their swing tempo has changed across their videos, plus one-tap First vs latest and Previous vs latest comparisons. It only ever compares a student with their own swings. Instructors can tap Measure tempo on any video to add it.",
    audience: "all",
  },
  {
    id: "2026-11-15-compare-voice",
    date: "Nov 15, 2026",
    title: "Compare swings and voice-overs",
    text: "Videos now have a Compare button that puts two swings side by side with shared play, slow motion and frame-by-frame controls. Instructors can also record a spoken voice-over on a student's video, and the student hears it right with their review.",
    audience: "all",
  },
  {
    id: "2026-11-13-venmo",
    date: "Nov 13, 2026",
    title: "Pay with Venmo",
    text: "You can now pay by Venmo for lessons, packages, group classes, fittings, gift cards, shop orders and video reviews. Pick Pay with Venmo, send the payment, and your pro confirms it - then you get your receipt. Pros: new Venmo payments to confirm show up under More > Venmo payments.",
    audience: "all",
  },
  {
    id: "2026-11-11-email",
    date: "Nov 11, 2026",
    title: "Email one customer, and nicer emails",
    text: "Every customer card now has an Email button to send a real email to just that person. Emails now show your business name as the sender, replies come back to you, paragraphs are spaced out and links are tappable.",
    audience: "staff",
  },
  {
    id: "2026-11-10-pay-alerts",
    date: "Nov 10, 2026",
    title: "Payment alerts and receipts",
    text: "You now get an email and a notification whenever a card payment comes in, and customers get a receipt right away. Lesson, class, fitting, shop and raffle payments are all confirmed automatically, even if a customer closes the page early.",
    audience: "staff",
  },
  {
    id: "2026-11-10-receipts",
    date: "Nov 10, 2026",
    title: "Payment confirmation",
    text: "After you pay, you now see a clear \"Payment received\" message and get a receipt by email, so you never have to wonder whether it went through.",
    audience: "player",
  },
  {
    id: "2026-11-03-personal",
    date: "Nov 3, 2026",
    title: "BookMyPro Personal",
    text: "Use BookMyPro on your own to keep your swing videos, see your tempo and key positions, and keep a club journal. Try it free for 7 days, no card needed. You can also send a swing to any instructor on BookMyPro for review.",
    audience: "player",
  },
  {
    id: "2026-11-03-view-switch",
    date: "Nov 3, 2026",
    title: "Switch between Instructor view and Player view",
    text: "If you're an instructor and also a student, tap More and choose Player view (or Instructor view) to flip between the two with the same email.",
    audience: "staff",
  },
  {
    id: "2026-11-02-customers",
    date: "Nov 2, 2026",
    title: "Better customer filters",
    text: "On the Customers page you can now filter by where someone came from: Signed up, Imported, Added by hand, or From BookMyPro. Android video downloads also work now.",
    audience: "staff",
  },
];

export function audienceFor(role: string | null | undefined): "staff" | "player" {
  return role === "owner" || role === "instructor" ? "staff" : "player";
}

export function entriesFor(role: string | null | undefined): ChangeEntry[] {
  const a = audienceFor(role);
  return CHANGELOG.filter((e) => e.audience === "all" || e.audience === a);
}

export function latestIdFor(role: string | null | undefined): string | null {
  return entriesFor(role)[0]?.id ?? null;
}

export const SEEN_KEY = "bmp-whatsnew-seen";

export function readSeen(): string | null {
  try { return localStorage.getItem(SEEN_KEY); } catch { return null; }
}
export function markSeen(id: string | null) {
  try { if (id) localStorage.setItem(SEEN_KEY, id); } catch {}
}
// Unseen = the newest entry for this person isn't the one they last opened.
export function hasUnseen(role: string | null | undefined): boolean {
  const latest = latestIdFor(role);
  if (!latest) return false;
  return readSeen() !== latest;
}
