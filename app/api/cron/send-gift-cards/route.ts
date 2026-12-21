import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendGiftCardEmail } from "@/lib/email";

// GET /api/cron/send-gift-cards - runs hourly via Vercel Cron.
// Emails any gift card whose "send on" day has arrived and hasn't gone out yet.
export async function GET(req: NextRequest) {
  const secret = req.nextUrl.searchParams.get("secret") || req.headers.get("authorization")?.replace("Bearer ", "");
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const due = await prisma.giftCard.findMany({
    where: { sendOn: { lte: new Date() }, deliveredAt: null, recipientEmail: { not: null }, status: "active" },
    include: { business: { select: { name: true } } },
    take: 100,
  });

  let sent = 0;
  for (const g of due) {
    // Claim it first so two overlapping runs can't both send it.
    const claimed = await prisma.giftCard.updateMany({ where: { id: g.id, deliveredAt: null }, data: { deliveredAt: new Date() } });
    if (claimed.count === 0) continue;
    try {
      await sendGiftCardEmail(g.recipientEmail!, {
        businessName: g.business.name,
        code: g.code,
        amountCents: g.initialValueCents,
        recipientName: g.recipientName,
        message: g.message,
      });
      sent++;
    } catch (e) {
      console.error("Scheduled gift card email failed:", g.id, e);
      await prisma.giftCard.update({ where: { id: g.id }, data: { deliveredAt: null } }); // try again next hour
    }
  }
  return NextResponse.json({ due: due.length, sent });
}
