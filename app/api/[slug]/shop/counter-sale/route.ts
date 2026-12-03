import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getBusinessBySlug, requireMembership } from "@/lib/tenant";

const METHODS = ["cash", "card", "venmo", "free"];

// POST /api/{slug}/shop/counter-sale  { items: [{productId, variantId?, quantity}], paymentMethod }
// Records an in-person sale: prices are worked out here (never trusted from the
// phone), stock drops, and the order is saved as paid and handed over.
// Nothing is charged - it is a record of cash, a card taken on your own
// reader, or Venmo.  Owner only.
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const business = await getBusinessBySlug(params.slug);
  if (!business) return NextResponse.json({ error: "Business not found" }, { status: 404 });
  const userId = (session.user as any).id as string;
  const m = await requireMembership(userId, business.id, ["owner"]);
  if (!m) return NextResponse.json({ error: "Owner access required" }, { status: 403 });

  const body = await req.json().catch(() => ({} as any));
  const method = String(body.paymentMethod || "");
  if (!METHODS.includes(method)) return NextResponse.json({ error: "Choose how they paid" }, { status: 400 });
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0 || items.length > 60) return NextResponse.json({ error: "Scan at least one item" }, { status: 400 });

  try {
    const order = await prisma.$transaction(async (tx) => {
      let total = 0;
      const lines: { productId: string; variantId: string | null; quantity: number; priceCentsAtPurchase: number }[] = [];
      for (const it of items) {
        const quantity = Math.max(1, Math.min(500, Math.floor(Number(it.quantity) || 1)));
        const product = await tx.product.findFirst({ where: { id: String(it.productId || ""), businessId: business.id }, include: { variants: true } });
        if (!product) throw new Error("One of the items no longer exists");
        if (product.variants.length > 0) {
          const v = product.variants.find((x) => x.id === it.variantId);
          if (!v) throw new Error(`Choose an option for ${product.name}`);
          const res = await tx.productVariant.updateMany({ where: { id: v.id, stockQuantity: { gte: quantity } }, data: { stockQuantity: { decrement: quantity } } });
          if (res.count === 0) throw new Error(`Not enough stock: ${product.name} (${v.label})`);
          lines.push({ productId: product.id, variantId: v.id, quantity, priceCentsAtPurchase: product.priceCents });
        } else {
          if (product.stockQuantity !== null) {
            const res = await tx.product.updateMany({ where: { id: product.id, stockQuantity: { gte: quantity } }, data: { stockQuantity: { decrement: quantity } } });
            if (res.count === 0) throw new Error(`Not enough stock: ${product.name}`);
          }
          lines.push({ productId: product.id, variantId: null, quantity, priceCentsAtPurchase: product.priceCents });
        }
        total += product.priceCents * quantity;
      }
      return tx.order.create({
        data: {
          businessId: business.id, buyerId: userId, status: "fulfilled", fulfillmentType: "pickup",
          totalCents: method === "free" ? 0 : total, source: "counter", paymentMethod: method,
          items: { create: lines },
        },
      });
    });
    return NextResponse.json({ ok: true, orderId: order.id, totalCents: order.totalCents });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Couldn't record the sale" }, { status: 400 });
  }
}
