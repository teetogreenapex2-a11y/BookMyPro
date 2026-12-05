import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getBusinessBySlug, requireMembership } from "@/lib/tenant";

async function owner(slug: string) {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Sign in required" }, { status: 401 }) };
  const business = await getBusinessBySlug(slug);
  if (!business) return { error: NextResponse.json({ error: "Business not found" }, { status: 404 }) };
  const m = await requireMembership((session.user as any).id, business.id, ["owner"]);
  if (!m) return { error: NextResponse.json({ error: "Owner access required" }, { status: 403 }) };
  return { business };
}

const clean = (v: unknown) => String(v ?? "").trim().slice(0, 64);

// GET /api/{slug}/shop/barcode?code=...  - which product (and option) has this barcode?
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  const r = await owner(params.slug);
  if ("error" in r) return r.error;
  const code = clean(req.nextUrl.searchParams.get("code"));
  if (!code) return NextResponse.json({ found: false });

  const product = await prisma.product.findFirst({
    where: { businessId: r.business.id, barcode: code },
    include: { variants: true },
  });
  if (product) {
    return NextResponse.json({ found: true, productId: product.id, variantId: null, name: product.name, label: null,
      priceCents: product.priceCents, stock: product.stockQuantity, hasVariants: product.variants.length > 0 });
  }
  const variant = await prisma.productVariant.findFirst({
    where: { barcode: code, product: { businessId: r.business.id } },
    include: { product: true },
  });
  if (variant) {
    return NextResponse.json({ found: true, productId: variant.productId, variantId: variant.id, name: variant.product.name,
      label: variant.label, priceCents: variant.product.priceCents, stock: variant.stockQuantity, hasVariants: true });
  }
  return NextResponse.json({ found: false });
}

// POST /api/{slug}/shop/barcode  { code, productId, variantId? }  - link a barcode to a product or option.
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  const r = await owner(params.slug);
  if ("error" in r) return r.error;
  const body = await req.json().catch(() => ({} as any));
  const code = clean(body.code);
  if (!code) return NextResponse.json({ error: "No barcode" }, { status: 400 });

  // Brand-new item: create the product right here, already linked to this barcode.
  if (body.newProduct) {
    const np = body.newProduct;
    const name = String(np.name || "").trim().slice(0, 120);
    const price = Number(np.price);
    if (!name) return NextResponse.json({ error: "Give the product a name" }, { status: 400 });
    if (!Number.isFinite(price) || price < 0) return NextResponse.json({ error: "Enter a valid price" }, { status: 400 });
    const dupe = (await prisma.product.findFirst({ where: { businessId: r.business.id, barcode: code } }))
      || (await prisma.productVariant.findFirst({ where: { barcode: code, product: { businessId: r.business.id } } }));
    if (dupe) return NextResponse.json({ error: "That barcode is already linked to another item" }, { status: 409 });
    const stockRaw = String(np.stock ?? "").trim();
    const stock = stockRaw === "" ? null : Math.max(0, Math.min(100000, Math.trunc(Number(stockRaw)) || 0));
    const created = await prisma.product.create({
      data: {
        businessId: r.business.id, name, category: String(np.category || "").trim().slice(0, 60) || null,
        priceCents: Math.round(price * 100), stockQuantity: stock, barcode: code,
      },
    });
    return NextResponse.json({ ok: true, created: true, productId: created.id, stock });
  }

  const product = await prisma.product.findFirst({ where: { id: String(body.productId || ""), businessId: r.business.id }, include: { variants: true } });
  if (!product) return NextResponse.json({ error: "Choose a product" }, { status: 400 });
  const variant = body.variantId ? product.variants.find((v) => v.id === body.variantId) : null;
  if (product.variants.length > 0 && !variant) return NextResponse.json({ error: "Choose which option this barcode is for" }, { status: 400 });

  const taken = (await prisma.product.findFirst({ where: { businessId: r.business.id, barcode: code } }))
    || (await prisma.productVariant.findFirst({ where: { barcode: code, product: { businessId: r.business.id } } }));
  if (taken) return NextResponse.json({ error: "That barcode is already linked to another item" }, { status: 409 });

  if (variant) await prisma.productVariant.update({ where: { id: variant.id }, data: { barcode: code } });
  else await prisma.product.update({ where: { id: product.id }, data: { barcode: code } });
  return NextResponse.json({ ok: true });
}
