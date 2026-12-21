import { Resend } from "resend";
import { BUSINESS_TIMEZONE } from "./time";

// Built lazily (not at module load) so importing this file never crashes
// just because RESEND_API_KEY isn't set yet — notifications are optional,
// and a missing key should mean "skip silently," not "crash every booking."
let resend: Resend | null = null;
function getClient(): Resend | null {
  if (!process.env.RESEND_API_KEY) return null;
  if (!resend) resend = new Resend(process.env.RESEND_API_KEY);
  return resend;
}

const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "notifications@example.com";
// Deliberately a different address than transactional mail above. A cold
// announcement to an imported customer list is far more likely to get spam
// complaints than a sign-in link ever would - keeping it on its own address
// means a bad complaint rate there can't drag down the sender reputation
// that magic-link sign-in emails depend on.
const MARKETING_FROM_EMAIL = process.env.RESEND_MARKETING_FROM_EMAIL || "hello@bookmypro.app";
const MARKETING_MAILING_ADDRESS = "1301 Mountain Mill Dr, Raleigh, NC 27614";

async function sendEmail(to: string | string[], subject: string, html: string) {
  return sendEmailFrom(FROM_EMAIL, to, subject, html);
}

async function sendEmailFrom(from: string, to: string | string[], subject: string, html: string, replyTo?: string) {
  const client = getClient();
  if (!client) {
    console.warn("RESEND_API_KEY is not set — skipping notification email.");
    return;
  }
  try {
    await client.emails.send({ from, to, subject, html, ...(replyTo ? { replyTo } : {}) });
  } catch (err) {
    // Never let a notification failure break the booking flow itself.
    console.error("Failed to send notification email:", err);
  }
}

type BookingAlertDetails = {
  businessName: string;
  serviceLabel: string; // e.g. "Lesson" or "Driver fitting"
  startTime: Date;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  priceCents: number;
  isPending: boolean; // true = needs approval, false = instantly confirmed
  reviewUrl?: string; // link to the instructor dashboard, only relevant when pending
  timezone?: string; // the business's own configured timezone (Business.timezone); falls back to BUSINESS_TIMEZONE for old callers
};

// Sends the instructor a booking alert — called for both instant-confirmed
// bookings and pending requests (the wording just changes slightly), from
// every place a booking can be created: app/api/{slug}/bookings,
// app/api/stripe/webhook, app/api/square/webhook.
export async function sendBookingNotification(to: string | string[] | null | undefined, details: BookingAlertDetails) {
  const recipients = Array.isArray(to) ? to.filter(Boolean) : to ? [to] : [];
  if (recipients.length === 0) return; // no notification email configured — nothing to do

  const when = details.startTime.toLocaleString(undefined, {
    weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: details.timezone || BUSINESS_TIMEZONE,
  });
  const price = details.priceCents > 0 ? `$${(details.priceCents / 100).toFixed(0)}` : null;

  const subject = details.isPending
    ? `New request: ${details.serviceLabel} — ${when}`
    : `New booking: ${details.serviceLabel} — ${when}`;

  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">${details.isPending ? "New booking request" : "New booking confirmed"}</h2>
      <p style="color: #5C6459; margin-top: 0;">${details.businessName}</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        <tr><td style="padding: 4px 0; color: #8A8571;">Service</td><td style="padding: 4px 0; font-weight: 600;">${details.serviceLabel}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">When</td><td style="padding: 4px 0; font-weight: 600;">${when}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Player</td><td style="padding: 4px 0; font-weight: 600;">${details.contactName || "—"}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Phone</td><td style="padding: 4px 0;">${details.contactPhone || "—"}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Email</td><td style="padding: 4px 0;">${details.contactEmail || "—"}</td></tr>
        ${price ? `<tr><td style="padding: 4px 0; color: #8A8571;">Price</td><td style="padding: 4px 0; font-weight: 600;">${price}</td></tr>` : ""}
      </table>
      ${details.isPending
        ? `<p>This is held for the player but needs your confirmation.</p>
           ${details.reviewUrl ? `<a href="${details.reviewUrl}" style="display:inline-block;background:#1B3A2F;color:#F6F4EE;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Review request</a>` : ""}`
        : `<p>This is already on your calendar — no action needed.</p>`
      }
    </div>
  `;

  await sendEmail(recipients, subject, html);
}

// Sent to the business owner when someone requests to join as an
// instructor - a real person, not automatically granted access, since
// unlike a player booking a lesson, becoming an instructor at someone
// else's business is a real trust decision that needs a human okay.
export async function sendInstructorRequestNotification(to: string | null | undefined, details: { businessName: string; applicantName: string; applicantEmail: string; applicantPhone: string; message: string; reviewUrl: string }) {
  if (!to) return;

  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">New instructor request</h2>
      <p style="color: #5C6459; margin-top: 0;">${details.businessName}</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        <tr><td style="padding: 4px 0; color: #8A8571;">Name</td><td style="padding: 4px 0; font-weight: 600;">${details.applicantName}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Email</td><td style="padding: 4px 0;">${details.applicantEmail}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Phone</td><td style="padding: 4px 0;">${details.applicantPhone || "—"}</td></tr>
      </table>
      ${details.message ? `<p style="color: #5C6459;">"${details.message}"</p>` : ""}
      <p>They won't have any instructor access until you approve them.</p>
      <a href="${details.reviewUrl}" style="display:inline-block;background:#1B3A2F;color:#F6F4EE;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Review request</a>
    </div>
  `;

  await sendEmail(to, `New instructor request: ${details.applicantName}`, html);
}

// Sent when a player requests a playing lesson (see PlayingLessonRequest
// in schema.prisma) - unlike a regular booking, this doesn't confirm
// anything on its own; the instructor still needs to follow up and
// arrange the actual time before booking it manually.
export async function sendPlayingLessonRequestNotification(to: string | string[] | null | undefined, details: { businessName: string; playerName: string; holes: number; priceCents: number; preferredDate: Date | null; notes: string | null; contactPhone: string | null; contactEmail: string | null }) {
  const recipients = Array.isArray(to) ? to.filter(Boolean) : to ? [to] : [];
  if (recipients.length === 0) return;

  const priceDisplay = `$${(details.priceCents / 100).toFixed(2)}`;
  const preferredDisplay = details.preferredDate
    ? details.preferredDate.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })
    : "No preference given";

  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">New playing lesson request</h2>
      <p style="color: #5C6459; margin-top: 0;">${details.businessName}</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        <tr><td style="padding: 4px 0; color: #8A8571;">Player</td><td style="padding: 4px 0; font-weight: 600;">${details.playerName}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Holes</td><td style="padding: 4px 0;">${details.holes}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Price</td><td style="padding: 4px 0;">${priceDisplay}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Preferred date</td><td style="padding: 4px 0;">${preferredDisplay}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Phone</td><td style="padding: 4px 0;">${details.contactPhone || "—"}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Email</td><td style="padding: 4px 0;">${details.contactEmail || "—"}</td></tr>
      </table>
      ${details.notes ? `<p style="color: #5C6459;">"${details.notes}"</p>` : ""}
      <p>This is a request, not a confirmed booking - reach out to arrange a time, then book it yourself once it's set.</p>
    </div>
  `;

  await sendEmail(recipients, `New playing lesson request: ${details.playerName}`, html);
}

// Sent when someone finishes onboarding their own new business through
// /onboarding - it doesn't go live for real bookings until the platform
// admin reviews and approves it.
export async function sendNewBusinessNotification(to: string | null | undefined, details: { businessName: string; ownerName: string; ownerEmail: string; reviewUrl: string }) {
  if (!to) return;

  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">New business awaiting approval</h2>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        <tr><td style="padding: 4px 0; color: #8A8571;">Business</td><td style="padding: 4px 0; font-weight: 600;">${details.businessName}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Owner</td><td style="padding: 4px 0; font-weight: 600;">${details.ownerName}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Email</td><td style="padding: 4px 0;">${details.ownerEmail}</td></tr>
      </table>
      <p>It won't accept real bookings until you approve it.</p>
      <a href="${details.reviewUrl}" style="display:inline-block;background:#1B3A2F;color:#F6F4EE;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Review business</a>
    </div>
  `;

  await sendEmail(to, `New business awaiting approval: ${details.businessName}`, html);
}
export async function sendVideoReviewedNotification(to: string, details: { businessName: string; title: string | null }) {
  const subject = `Your swing video has feedback — ${details.businessName}`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">Your instructor left feedback</h2>
      <p style="color: #5C6459; margin-top: 0;">${details.businessName}</p>
      <p>${details.title ? `Your video "${details.title}"` : "The video you submitted"} now has comments from your instructor. Log in to take a look.</p>
    </div>
  `;
  await sendEmail(to, subject, html);
}

export async function sendReviewRequestEmail(to: string, details: { businessName: string; instructorName: string; reviewUrl: string }) {
  const subject = `How was your lesson with ${details.instructorName}?`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">How was your lesson?</h2>
      <p style="color: #5C6459; margin-top: 0;">${details.businessName}</p>
      <p>Got a minute to rate your lesson with ${details.instructorName}? It helps other players find the right instructor.</p>
      <a href="${details.reviewUrl}" style="display: inline-block; background: #1B3A2F; color: #F6F4EE; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: 700; margin-top: 8px;">
        Leave a review
      </a>
    </div>
  `;
  await sendEmail(to, subject, html);
}
// Sent to whoever the gift card is for — the purchaser, if no recipient
// email was given, or the actual recipient if this was bought as a gift.
export async function sendGiftCardEmail(to: string, details: { businessName: string; code: string; amountCents: number; recipientName: string | null; message: string | null }) {
  const dollars = (details.amountCents / 100).toFixed(2);
  const subject = `Your ${details.businessName} gift card — $${dollars}`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">${details.recipientName ? `A gift for you, ${details.recipientName}` : "Your gift card"}</h2>
      <p style="color: #5C6459; margin-top: 0;">${details.businessName}</p>
      ${details.message ? `<p style="font-style: italic; padding: 12px; background: #F6F4EE; border-radius: 8px;">"${details.message}"</p>` : ""}
      <p>Value: <strong>$${dollars}</strong></p>
      <p>Code: <strong style="font-family: monospace; font-size: 16px;">${details.code}</strong></p>
      <p style="color: #5C6459; font-size: 13px;">Use this code at checkout for lessons, fittings, or the shop.</p>
    </div>
  `;
  await sendEmail(to, subject, html);
}

// Sent to the buyer when they schedule a gift card for a later date.
export async function sendGiftCardScheduledEmail(to: string, details: { businessName: string; amountCents: number; recipientName: string | null; recipientEmail: string; sendOn: string }) {
  const dollars = (details.amountCents / 100).toFixed(2);
  const [y, m, d] = details.sendOn.split("-").map(Number);
  const pretty = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">Your gift card is scheduled</h2>
      <p style="color: #5C6459; margin-top: 0;">${details.businessName}</p>
      <p>We'll email the $${dollars} gift card to <strong>${details.recipientName || details.recipientEmail}</strong> (${details.recipientEmail}) on <strong>${pretty}</strong>.</p>
      <p style="color: #5C6459; font-size: 13px;">You can see the card in your Gift Cards section any time.</p>
    </div>
  `;
  await sendEmail(to, `Gift card scheduled for ${pretty}`, html);
}


// genuinely runs out - nothing happens to the business automatically,
// this is just the real, human decision point: review it and either
// give it more time or delete it entirely.
export async function sendTrialExpiredNotification(to: string | null | undefined, details: { businessName: string; ownerName: string | null; ownerEmail: string | null; reviewUrl: string }) {
  if (!to) return;

  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">A trial just ended</h2>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        <tr><td style="padding: 4px 0; color: #8A8571;">Business</td><td style="padding: 4px 0; font-weight: 600;">${details.businessName}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Owner</td><td style="padding: 4px 0; font-weight: 600;">${details.ownerName || "—"}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Email</td><td style="padding: 4px 0;">${details.ownerEmail || "—"}</td></tr>
      </table>
      <p>Nothing happens automatically - review it and either give it more time or delete it entirely.</p>
      <a href="${details.reviewUrl}" style="display:inline-block;background:#1B3A2F;color:#F6F4EE;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Review trial</a>
    </div>
  `;

  await sendEmail(to, `Trial ended: ${details.businessName}`, html);
}

// Sent when a business's own BookMyPro subscription payment fails -
// deliberately doesn't do anything to their access automatically (same
// as the trial-expiry notification above), this just starts a real,
// human follow-up rather than any automated lockout.
export async function sendPlatformPaymentFailedNotification(to: string | null | undefined, details: { businessName: string; ownerName: string | null; ownerEmail: string | null }) {
  if (!to) return;

  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">A subscription payment failed</h2>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        <tr><td style="padding: 4px 0; color: #8A8571;">Business</td><td style="padding: 4px 0; font-weight: 600;">${details.businessName}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Owner</td><td style="padding: 4px 0; font-weight: 600;">${details.ownerName || "—"}</td></tr>
        <tr><td style="padding: 4px 0; color: #8A8571;">Email</td><td style="padding: 4px 0;">${details.ownerEmail || "—"}</td></tr>
      </table>
      <p>Nothing happens automatically to their access - Stripe will keep retrying the charge on its own schedule, but worth reaching out directly if it keeps failing.</p>
    </div>
  `;

  await sendEmail(to, `Payment failed: ${details.businessName}`, html);
}

// Sends the actual magic link for passwordless sign-in - this is the
// custom sendVerificationRequest NextAuth's Email provider calls instead
// of its own default (which expects raw SMTP credentials we don't have,
// since everything else in this app already goes through Resend).
export async function sendMagicLinkEmail(to: string, url: string, businessName?: string) {
  const subject = businessName ? `Sign in to ${businessName}` : "Sign in to BookMyPro";
  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">Sign in</h2>
      <p style="color: #5C6459; margin-top: 0;">Click below to sign in - this link works once and expires shortly for security.</p>
      <a href="${url}" style="display:inline-block;background:#1B3A2F;color:#F6F4EE;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:8px;">Sign in</a>
      <p style="color: #8A8571; font-size: 12px; margin-top: 20px;">If you didn't request this, you can safely ignore this email.</p>
    </div>
  `;
  await sendEmail(to, subject, html);
}

// The daily "here's your day" email sent each morning by
// lib/dailySchedule.ts - only ever called when there's at least one
// booking to show (see that file for why).
export async function sendDailyScheduleEmail(
  to: string,
  details: {
    businessName: string;
    instructorName: string | null;
    items: { time: string; label: string; contactName: string | null }[];
    scheduleUrl: string;
  }
) {
  const rows = details.items
    .map(
      (item) => `
        <tr>
          <td style="padding: 8px 0; color: #8A8571; white-space: nowrap; vertical-align: top;">${item.time}</td>
          <td style="padding: 8px 0 8px 12px;">
            <div style="font-weight: 600;">${item.label}</div>
            ${item.contactName ? `<div style="color: #5C6459; font-size: 13px;">${item.contactName}</div>` : ""}
          </td>
        </tr>`
    )
    .join("");

  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">Today's schedule</h2>
      <p style="color: #5C6459; margin-top: 0;">
        ${details.instructorName ? `Morning, ${details.instructorName.split(" ")[0]} — ` : ""}${details.items.length} ${details.items.length === 1 ? "booking" : "bookings"} at ${details.businessName} today.
      </p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
        ${rows}
      </table>
      <a href="${details.scheduleUrl}" style="display:inline-block;background:#1B3A2F;color:#F6F4EE;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">View full schedule</a>
    </div>
  `;

  await sendEmail(to, `Today's schedule: ${details.items.length} ${details.items.length === 1 ? "booking" : "bookings"}`, html);
}

// --- Marketing email blasts (owner-initiated, e.g. announcing BookMyPro to
// an imported customer list) ---
//
// Signed unsubscribe links, not a stored-token table: an HMAC of the
// recipient's own user id, using a secret this app already has configured
// (NextAuth requires NEXTAUTH_SECRET to exist for sessions to work at all),
// so there's nothing new to provision and no per-recipient row to create
// or expire. Anyone with a link can only unsubscribe the one id it was
// signed for - they can't forge a link for someone else's id without the
// secret.
import { createHmac, timingSafeEqual } from "crypto";

function unsubscribeSecret(): string {
  return process.env.UNSUBSCRIBE_SECRET || process.env.NEXTAUTH_SECRET || "";
}

export function makeUnsubscribeToken(userId: string): string {
  return createHmac("sha256", unsubscribeSecret()).update(userId).digest("hex");
}

export function verifyUnsubscribeToken(userId: string, token: string): boolean {
  const expected = makeUnsubscribeToken(userId);
  const a = Buffer.from(expected);
  const b = Buffer.from(token || "");
  return a.length === b.length && timingSafeEqual(a, b);
}

// bodyHtml is the sender's own message content, inserted as-is - the
// composer UI (owner-only, see the customers/email-blast route) is
// responsible for what goes in it. This function's job is just wrapping it
// with the parts that are legally required for a US commercial email
// (CAN-SPAM): a working unsubscribe link and a real mailing address.
// Turns the plain text typed in the composer into tidy email HTML: every line
// becomes its own spaced paragraph, links become tappable, **bold** works.
export function textToEmailHtml(message: string) {
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return String(message)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((line) => {
      let h = esc(line);
      h = h.replace(/https?:\/\/[^\s<]+/g, (m) => {
        const tail = (m.match(/[.,;:!?)]+$/) || [""])[0];
        const url = tail ? m.slice(0, -tail.length) : m;
        return `<a href="${url}" style="color:#1B6B3A;font-weight:600;">${url}</a>${tail}`;
      });
      h = h.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      return `<p style="margin: 0 0 14px; line-height: 1.55; font-size: 15px;">${h}</p>`;
    })
    .join("");
}

export async function sendMarketingBlastEmail(
  to: string,
  subject: string,
  bodyHtml: string,
  details: { businessName: string; unsubscribeUserId: string; replyTo?: string | null }
) {
  const token = makeUnsubscribeToken(details.unsubscribeUserId);
  const unsubscribeUrl = `https://bookmypro.app/api/unsubscribe?u=${encodeURIComponent(details.unsubscribeUserId)}&t=${token}`;

  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <p style="color: #5C6459; margin-top: 0; font-size: 12px;">${details.businessName}</p>
      ${bodyHtml}
      <hr style="border: none; border-top: 1px solid #E3D9C9; margin: 28px 0 12px;" />
      <p style="color: #8A8571; font-size: 11px; margin: 0;">
        ${MARKETING_MAILING_ADDRESS}<br/>
        You're receiving this because you're a past customer. <a href="${unsubscribeUrl}" style="color: #8A8571;">Unsubscribe</a>
      </p>
    </div>
  `;

  // Shows as "Tee to Green Golf" in the inbox; replies go to the business.
  const displayName = details.businessName.replace(/[<>"]/g, "").trim();
  await sendEmailFrom(`${displayName} <${MARKETING_FROM_EMAIL}>`, to, subject, html, details.replyTo || undefined);
}

// Tells the studio owner a customer says they paid for raffle spaces by
// Venmo, so they can check Venmo and confirm the spaces.
export async function sendRaffleVenmoNotification(
  to: string | null | undefined,
  details: { businessName: string; name: string; email: string; phone: string | null; numbers: number[]; amountCents: number; raffleUrl: string }
) {
  if (!to) return;
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const subject = `Venmo raffle payment to confirm: ${details.name} ($${(details.amountCents / 100).toFixed(0)})`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">Confirm a Venmo payment</h2>
      <p style="color: #5C6459; margin-top: 0;">${esc(details.businessName)} raffle</p>
      <p><strong>${esc(details.name)}</strong> reserved space${details.numbers.length === 1 ? "" : "s"} <strong>${details.numbers.join(", ")}</strong> and is paying <strong>$${(details.amountCents / 100).toFixed(2)}</strong> by Venmo.</p>
      <p style="color: #5C6459;">${esc(details.email)}${details.phone ? " &middot; " + esc(details.phone) : ""}</p>
      <p>Check your Venmo. Once you see the payment, open the raffle and tap <strong>Mark paid</strong>. Unpaid reservations are released after 3 days.</p>
      <p><a href="${details.raffleUrl}" style="display:inline-block;background:#1B3A2F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">Open the raffle</a></p>
    </div>
  `;
  await sendEmail(to, subject, html);
}


// A card payment for raffle spaces went through: tell the owner, and send the
// customer a receipt so they know their spaces are secured.
export async function sendRafflePaidEmails(
  ownerEmail: string | null | undefined,
  d: { businessName: string; raffleTitle: string; name: string; email: string; phone: string | null; numbers: number[]; amountCents: number; raffleUrl: string }
) {
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const many = d.numbers.length === 1 ? "" : "s";
  const amount = `$${(d.amountCents / 100).toFixed(2)}`;
  if (ownerEmail) {
    await sendEmail(
      ownerEmail,
      `Raffle space paid: ${d.name} (${amount})`,
      `<div style="font-family: sans-serif; max-width: 480px;">
        <h2 style="margin-bottom: 4px;">Raffle payment received</h2>
        <p style="color: #5C6459; margin-top: 0;">${esc(d.businessName)} - ${esc(d.raffleTitle)}</p>
        <p><strong>${esc(d.name)}</strong> paid <strong>${amount}</strong> by card for space${many} <strong>${d.numbers.join(", ")}</strong>.</p>
        <p style="color: #5C6459;">${esc(d.email)}${d.phone ? " &middot; " + esc(d.phone) : ""}</p>
        <p><a href="${d.raffleUrl}" style="display:inline-block;background:#1B3A2F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">Open the raffle</a></p>
      </div>`
    ).catch(() => {});
  }
  await sendEmail(
    d.email,
    `You're in! ${d.raffleTitle} - space${many} ${d.numbers.join(", ")}`,
    `<div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">Payment received - you're in!</h2>
      <p style="color: #5C6459; margin-top: 0;">${esc(d.businessName)} - ${esc(d.raffleTitle)}</p>
      <p>Hi ${esc(d.name)}, we received your <strong>${amount}</strong> payment. You have space${many} <strong>${d.numbers.join(", ")}</strong>. Good luck!</p>
      <p><a href="${d.raffleUrl}" style="display:inline-block;background:#1B3A2F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">View the raffle</a></p>
    </div>`
  ).catch(() => {});
}


// A card payment came in (lesson/package, fitting, class or shop order): tell
// the business, and send the customer a receipt so they know it went through.
export async function sendPaymentReceivedEmails(d: {
  ownerTo: string[]; businessName: string; what: string; amountCents: number;
  customerName: string | null; customerEmail: string | null; customerPhone: string | null; url: string;
}) {
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const amount = `$${(d.amountCents / 100).toFixed(2)}`;
  const who = d.customerName || d.customerEmail || "A customer";
  if (d.ownerTo.length > 0) {
    await sendEmail(
      d.ownerTo,
      `Payment received: ${who} (${amount})`,
      `<div style="font-family: sans-serif; max-width: 480px;">
        <h2 style="margin-bottom: 4px;">Payment received</h2>
        <p style="color: #5C6459; margin-top: 0;">${esc(d.businessName)}</p>
        <p><strong>${esc(who)}</strong> paid <strong>${amount}</strong> by card for: <strong>${esc(d.what)}</strong>.</p>
        <p style="color: #5C6459;">${d.customerEmail ? esc(d.customerEmail) : ""}${d.customerPhone ? " &middot; " + esc(d.customerPhone) : ""}</p>
        <p><a href="${d.url}" style="display:inline-block;background:#1B3A2F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">Open BookMyPro</a></p>
      </div>`
    ).catch(() => {});
  }
  if (d.customerEmail) {
    await sendEmail(
      d.customerEmail,
      `Payment received - ${d.businessName}`,
      `<div style="font-family: sans-serif; max-width: 480px;">
        <h2 style="margin-bottom: 4px;">Payment received - thank you!</h2>
        <p style="color: #5C6459; margin-top: 0;">${esc(d.businessName)}</p>
        <p>Hi ${esc(d.customerName || "there")}, we received your <strong>${amount}</strong> payment for <strong>${esc(d.what)}</strong>. You don't need to pay again.</p>
        <p><a href="${d.url}" style="display:inline-block;background:#1B3A2F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">View your account</a></p>
      </div>`
    ).catch(() => {});
  }
}


// A simple branded message used by the raffle pledge flow.
export async function sendRaffleMessage(to: string, subject: string, heading: string, bodyHtml: string, ctaUrl?: string, ctaLabel = "Open the raffle") {
  const html = `<div style="font-family: sans-serif; max-width: 480px;">
    <h2 style="margin-bottom: 8px;">${heading}</h2>
    ${bodyHtml}
    ${ctaUrl ? `<p><a href="${ctaUrl}" style="display:inline-block;background:#1B3A2F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">${ctaLabel}</a></p>` : ""}
  </div>`;
  await sendEmail(to, subject, html);
}

// A customer chose Venmo: tell whoever gets paid to confirm once the money shows up.
export async function sendVenmoToConfirmEmail(
  to: string | null | undefined,
  d: { businessName: string; what: string; amountCents: number; ref: string; customer: string; customerEmail?: string | null; url: string }
) {
  if (!to) return;
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">Confirm a Venmo payment</h2>
      <p style="color: #5C6459; margin-top: 0;">${esc(d.businessName)}</p>
      <p><strong>${esc(d.customer)}</strong> is paying <strong>$${(d.amountCents / 100).toFixed(2)}</strong> by Venmo for <strong>${esc(d.what)}</strong>.</p>
      <p style="color: #5C6459;">Reference #${d.ref}${d.customerEmail ? " &middot; " + esc(d.customerEmail) : ""}</p>
      <p>Check your Venmo. Once you see the payment, open Venmo payments and tap <strong>Confirm</strong>. Nothing is booked or sent to the customer until you do.</p>
      <p><a href="${d.url}" style="display:inline-block;background:#1B3A2F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">Open Venmo payments</a></p>
    </div>
  `;
  await sendEmail(to, `Venmo payment to confirm: ${d.customer} ($${(d.amountCents / 100).toFixed(0)})`, html);
}


// Sent when the platform admin approves a new business, so the owner isn't left
// staring at the "waiting for approval" screen.
export async function sendBusinessApprovedEmail(to: string | null | undefined, d: { businessName: string; slug: string; trialDays: number }) {
  if (!to) return;
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const url = `https://bookmypro.app/${d.slug}/instructor`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="margin-bottom: 4px;">${esc(d.businessName)} is approved</h2>
      <p style="color: #5C6459; margin-top: 0;">Welcome to BookMyPro. Your ${d.trialDays}-day free trial has started.</p>
      <p>You can now take real bookings. A good first five minutes:</p>
      <ol style="line-height: 1.7;">
        <li>Open your calendar and add your open lesson times.</li>
        <li>Connect Stripe in Settings so you can take card payments (or add your Venmo handle).</li>
        <li>Share your booking link with your students.</li>
      </ol>
      <p><a href="${url}" style="display:inline-block;background:#1B3A2F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">Open my dashboard</a></p>
      <p style="color: #5C6459; font-size: 13px;">Questions? Email teetogreenapex2@gmail.com.</p>
    </div>
  `;
  await sendEmail(to, `${d.businessName} is approved - you're live on BookMyPro`, html);
}
