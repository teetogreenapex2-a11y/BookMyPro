const fs=require("fs");
function patch(f,edits){let s=fs.readFileSync(f,"utf8");const crlf=s.includes("\r\n");s=s.replace(/\r\n/g,"\n");
for(const [a,b,mark] of edits){if(s.includes(mark)){console.log("skip",f,mark);continue;}if(!s.includes(a)){console.log("MARKER NOT FOUND in",f,":",a.slice(0,70));process.exit(1);}s=s.replace(a,b);}
if(crlf)s=s.replace(/\n/g,"\r\n");fs.writeFileSync(f,s);console.log("patched",f);}

patch("prisma/schema.prisma",[
[`  stockQuantity Int?
  variants    ProductVariant[]`,`  stockQuantity Int?
  barcode     String?          // scanned at the counter; also used when receiving stock
  variants    ProductVariant[]`,`barcode     String?          // scanned`],
[`  @@index([businessId])
}

model ProductVariant {`,`  @@index([businessId])
  @@index([businessId, barcode])
}

model ProductVariant {`,`@@index([businessId, barcode])`],
[`  stockQuantity Int         @default(0)
  orderItems    OrderItem[]`,`  stockQuantity Int         @default(0)
  barcode       String?
  orderItems    OrderItem[]`,`  barcode       String?
  orderItems`],
[`  stripeSessionId String?
  items           OrderItem[]`,`  stripeSessionId String?
  source          String      @default("online") // online | counter
  paymentMethod   String?     // counter sales: cash | card | venmo | free
  items           OrderItem[]`,`paymentMethod   String?`]]);

patch("app/[slug]/instructor/shop/InstructorShopClient.tsx",[
[`import { useSandboxPreview } from "@/lib/sandboxPreview";`,`import { useSandboxPreview } from "@/lib/sandboxPreview";
import ShopScan from "./ShopScan";`,`import ShopScan from`],
[`useState<"products" | "orders">("products")`,`useState<"products" | "orders" | "scan">("products")`,`"orders" | "scan"`],
[`{(["products", "orders"] as const).map((t) => (`,`{(["products", "orders", "scan"] as const).map((t) => (`,`["products", "orders", "scan"]`],
[`{t === "products" ? "Products" : \`Orders`,`{t === "scan" ? "Scan" : t === "products" ? "Products" : \`Orders`,`t === "scan" ? "Scan"`],
[`        ) : tab === "products" ? (`,`        ) : tab === "scan" ? (
          <ShopScan apiBase={apiBase} products={products} onChanged={load} />
        ) : tab === "products" ? (`,`<ShopScan apiBase`]]);

const cf="lib/changelog.ts";
let c=fs.readFileSync(cf,"utf8");const crlf=c.includes("\r\n");c=c.replace(/\r\n/g,"\n");
if(c.includes("2026-12-03-barcode")){console.log("skip changelog");}
else{
  const m="export const CHANGELOG: ChangeEntry[] = [\n";
  if(!c.includes(m)){console.log("CHANGELOG marker not found");process.exit(1);}
  c=c.replace(m,m+`  {
    id: "2026-12-03-barcode",
    date: "Dec 3, 2026",
    title: "Barcode scanning in the shop",
    text: "In Shop, open the new Scan tab. Scan an item with your phone camera or a handheld scanner to ring up a counter sale or to add stock when a delivery arrives. The first time you scan a new barcode, pick which item it belongs to.",
    audience: "staff",
  },
`);
  if(crlf)c=c.replace(/\n/g,"\r\n");fs.writeFileSync(cf,c);console.log("ok changelog");
}
