const fs=require("fs");
function patch(f,edits){let s=fs.readFileSync(f,"utf8");const crlf=s.includes("\r\n");s=s.replace(/\r\n/g,"\n");
for(const [a,b,mark] of edits){if(s.includes(mark)){console.log("skip",f,mark);continue;}if(!s.includes(a)){console.log("MARKER NOT FOUND in",f,":",a.slice(0,70));process.exit(1);}s=s.replace(a,b);}
if(crlf)s=s.replace(/\n/g,"\r\n");fs.writeFileSync(f,s);console.log("patched",f);}

patch("prisma/schema.prisma",[
[`  device     String   @default("") // phone | tablet | desktop
  pages      Json     @default("[]")`,`  device     String   @default("") // phone | tablet | desktop
  visitorId  String   @default("") // the browser's lasting id, so return visits can be recognised
  pages      Json     @default("[]")`,`visitorId  String`],
[`// Website live chat: visitors on teetogreenapex.com message the owner`,`// One row per browser that has visited: a running number (Visitor #1, #2 ...)
// and how many separate visits it has made, so return visitors stand out.
model SiteVisitor {
  id          String   @id @default(cuid())
  businessId  String
  visitorId   String
  number      Int
  visitCount  Int      @default(1)
  firstSeenAt DateTime @default(now())
  lastSeenAt  DateTime @default(now())

  @@unique([businessId, visitorId])
  @@unique([businessId, number])
}

// Website live chat: visitors on teetogreenapex.com message the owner`,`model SiteVisitor`]]);

patch("app/api/public/[slug]/visit/route.ts",[
[`type VisitPage = {`,`// Gives a browser its lasting Visitor number the first time, and counts a
// return visit each time after that.
async function touchVisitor(businessId: string, visitorId: string) {
  for (let i = 0; i < 4; i++) {
    try {
      const existing = await prisma.siteVisitor.findUnique({ where: { businessId_visitorId: { businessId, visitorId } } });
      if (existing) {
        const u = await prisma.siteVisitor.update({ where: { id: existing.id }, data: { visitCount: { increment: 1 }, lastSeenAt: new Date() } });
        return { number: u.number, count: u.visitCount };
      }
      const top = await prisma.siteVisitor.aggregate({ where: { businessId }, _max: { number: true } });
      const c = await prisma.siteVisitor.create({ data: { businessId, visitorId, number: (top._max.number || 0) + 1 } });
      return { number: c.number, count: c.visitCount };
    } catch {}
  }
  return null;
}
function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

type VisitPage = {`,`async function touchVisitor`],
[`    let sid = "";
    let source = "website";`,`    let sid = "";
    let vid = "";
    let source = "website";`,`let vid = "";`],
[`      if (body?.source === "bookmypro") source = "bookmypro";`,`      vid = String(body?.vid || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
      if (body?.source === "bookmypro") source = "bookmypro";`,`body?.vid`],
[`    let isNew = true;
`,`    let isNew = true;
    let visitor: { number: number; count: number } | null = null;
`,`let visitor:`],
[`referrer: ref, device: deviceType(req.headers.get("user-agent") || ""),`,`referrer: ref, device: deviceType(req.headers.get("user-agent") || ""), visitorId: vid,`,`device: deviceType(req.headers.get("user-agent") || ""), visitorId`],
[`        }).catch(() => { isNew = false; }); // two first pings raced - the other one alerts`,`        }).then(async () => { if (vid) visitor = await touchVisitor(business.id, vid); })
          .catch(() => { isNew = false; }); // two first pings raced - the other one alerts`,`touchVisitor(business.id, vid)`],
[`        body: \`\${where} · \${dev}\${page}\${from}\`,`,`        body: \`\${visitor ? (visitor.count > 1 ? \`Returning visitor #\${visitor.number} (\${ordinal(visitor.count)} visit) · \` : \`New visitor #\${visitor.number} · \`) : ""}\${where} · \${dev} · \${page}\${from}\`,`,`Returning visitor #`]]);

patch("app/api/[slug]/visitors/route.ts",[
[`  return NextResponse.json({
    now: new Date().toISOString(),`,`  const vids = Array.from(new Set(rows.map((r) => r.visitorId).filter(Boolean)));
  const known = vids.length ? await prisma.siteVisitor.findMany({ where: { businessId: business.id, visitorId: { in: vids } } }) : [];
  const vmap = new Map(known.map((k) => [k.visitorId, k]));
  return NextResponse.json({
    now: new Date().toISOString(),`,`const vmap`],
[`referrer: r.referrer, device: r.device, pages: r.pages,`,`referrer: r.referrer, device: r.device, visitorNumber: vmap.get(r.visitorId)?.number ?? null, visitCount: vmap.get(r.visitorId)?.visitCount ?? null, pages: r.pages,`,`visitorNumber:`]]);

patch("app/[slug]/visitors/VisitorsClient.tsx",[
[`referrer: string; device?: string;`,`referrer: string; device?: string; visitorNumber?: number | null; visitCount?: number | null;`,`visitorNumber?:`],
[`{v.device && <span style={{ fontSize: 11.5`,`{v.visitorNumber != null && <span style={{ fontSize: 11.5, fontWeight: 700, color: "#4A5147", background: "#EFEBDD", borderRadius: 999, padding: "2px 8px" }}>Visitor #{v.visitorNumber}</span>}
                  {(v.visitCount || 0) > 1 && <span style={{ fontSize: 11.5, fontWeight: 700, color: "#7A5A0E", background: "#FBF3DE", borderRadius: 999, padding: "2px 8px" }}>Returning &middot; {v.visitCount} visits</span>}
                  {v.device && <span style={{ fontSize: 11.5`,`Visitor #{v.visitorNumber}`]]);
