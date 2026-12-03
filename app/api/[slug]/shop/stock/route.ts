import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getBusinessBySlug, requireMembership } from "@/lib/tenant";

// POST /api/{slug}/shop/stock  { productId, variantId?, delta }  - receive (or remove) stock. Owner only.
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const business = await getBusinessBySlug(params.slug);
  if (!business) return NextResponse.json({ error: "Business not found" }, { status: 404 });
  const m = await requireMembership((session.user as any).id, business.id, ["owner"]);
  if (!m) return NextResponse.json({ error: "Owner access required" }, { status: 403 });

  const body = await req.json().catch(() => ({} as any));
  const delta = Math.trunc(Number(body.delta));
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1000) return NextResponse.json({ error: "Enter a number from 1 to 1000" }, { status: 400 });

  const product = await prisma.product.findFirst({ where: { id: String(body.productId || ""), businessId: business.id }, include: { variants: true } });
  if (!product) return NextResponse.json({ error: "Product not found" }, { status: 404 });

  if (product.variants.length > 0) {
    const v = product.variants.find((x) => x.id === body.variantId);
    if (!v) return NextResponse.json({ error: "Choose an option" }, { status: 400 });
    const next = Math.max(0, v.stockQuantity + delta);
    await prisma.productVariant.update({ where: { id: v.id }, data: { stockQuantity: next } });
    return NextResponse.json({ stock: next });
  }
  // A product with no stock count is "unlimited"; receiving stock starts a count.
  const next = Math.max(0, (product.stockQuantity ?? 0) + delta);
  await prisma.product.update({ where: { id: product.id }, data: { stockQuantity: next } });
  return NextResponse.json({ stock: next });
}
