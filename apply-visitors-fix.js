// Adds device tags + Visitor #N / return-visit tracking to the Visitors feature.
// All-or-nothing: if any piece does not fit, NOTHING is changed.
const fs = require("fs");
const path = require("path");

const files = {
  schema: "prisma/schema.prisma",
  visit: "app/api/public/[slug]/visit/route.ts",
  list: "app/api/[slug]/visitors/route.ts",
  client: "app/[slug]/visitors/VisitorsClient.tsx",
};
const state = {};
for (const k of Object.keys(files)) {
  const p = path.join(process.cwd(), files[k]);
  if (!fs.existsSync(p)) { console.log("FILE NOT FOUND: " + files[k]); process.exit(1); }
  const raw = fs.readFileSync(p, "utf8");
  state[k] = { p, crlf: raw.includes("\r\n"), s: raw.replace(/\r\n/g, "\n") };
}

let failed = false;
function rep(k, find, repl, doneMark) {
  const st = state[k];
  if (doneMark && st.s.includes(doneMark)) return;
  const i = st.s.indexOf(find);
  if (i < 0) { console.log("MARKER NOT FOUND in " + files[k] + " :\n" + find.slice(0, 140)); failed = true; return; }
  st.s = st.s.slice(0, i) + repl + st.s.slice(i + find.length);
}

// ---- schema ----
rep("schema",
  '  visitorEmail String   @default("")\n  pages      Json     @default("[]")',
  '  visitorEmail String   @default("")\n  device     String   @default("") // phone | tablet | desktop\n  visitorId  String   @default("") // the browser\'s lasting id, so return visits can be recognised\n  pages      Json     @default("[]")',
  'device     String   @default("") // phone | tablet | desktop');
rep("schema",
  "// Website live chat: visitors on teetogreenapex.com message the owner, who",
  "// One row per browser that has visited: a running number (Visitor #1, #2 ...)\n// and how many separate visits it has made, so return visitors stand out.\nmodel SiteVisitor {\n  id          String   @id @default(cuid())\n  businessId  String\n  visitorId   String\n  number      Int\n  visitCount  Int      @default(1)\n  firstSeenAt DateTime @default(now())\n  lastSeenAt  DateTime @default(now())\n\n  @@unique([businessId, visitorId])\n  @@unique([businessId, number])\n}\n\n// Website live chat: visitors on teetogreenapex.com message the owner, who",
  "model SiteVisitor {");

// ---- visit route ----
rep("visit", "const MAX_PAGES = 40;\n",
`const MAX_PAGES = 40;

function deviceType(ua: string): string {
  if (/ipad|tablet|playbook|silk/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return "tablet";
  if (/mobi|iphone|ipod|android/i.test(ua)) return "phone";
  return "desktop";
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Gives each browser a lasting number (Visitor #1, #2 ...) and counts its visits.
async function touchVisitor(businessId: string, visitorId: string): Promise<{ number: number; count: number } | null> {
  for (let i = 0; i < 4; i++) {
    try {
      const found = await prisma.siteVisitor.findUnique({ where: { businessId_visitorId: { businessId, visitorId } } });
      if (found) {
        const u = await prisma.siteVisitor.update({
          where: { id: found.id },
          data: { visitCount: { increment: 1 }, lastSeenAt: new Date() },
        });
        return { number: u.number, count: u.visitCount };
      }
      const top = await prisma.siteVisitor.aggregate({ where: { businessId }, _max: { number: true } });
      const c = await prisma.siteVisitor.create({ data: { businessId, visitorId, number: (top._max.number || 0) + 1 } });
      return { number: c.number, count: c.visitCount };
    } catch {}
  }
  return null;
}
`, "function touchVisitor(");
rep("visit", '    let sid = "";\n    let source = "website";', '    let sid = "";\n    let vid = "";\n    let source = "website";', '    let vid = "";');
rep("visit", '      if (body?.source === "bookmypro") source = "bookmypro";',
  '      vid = String(body?.vid || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);\n      if (body?.source === "bookmypro") source = "bookmypro";',
  'vid = String(body?.vid');
rep("visit", "    let isNew = true;\n", "    let isNew = true;\n    let visitor = null as { number: number; count: number } | null;\n", "let visitor = null as");
rep("visit", 'sessionId: sid, source, city, region, country, referrer: ref,\n',
  'sessionId: sid, source, city, region, country, referrer: ref,\n            device: deviceType(req.headers.get("user-agent") || ""), visitorId: vid,\n', 'visitorId: vid,');
rep("visit", "        }).catch(() => { isNew = false; }); // two first pings raced - the other one alerts",
  "        }).then(async () => { if (vid) visitor = await touchVisitor(business.id, vid); })\n          .catch(() => { isNew = false; }); // two first pings raced - the other one alerts",
  "visitor = await touchVisitor");
rep("visit", '    const where = [city, region || country].filter(Boolean).join(", ") || "somewhere";',
`    const dev = deviceType(req.headers.get("user-agent") || "");
    const place = [city, region || country].filter(Boolean).join(", ") || "somewhere";
    const label = visitor
      ? (visitor.count > 1 ? \`Returning visitor #\${visitor.number} (\${ordinal(visitor.count)} visit) \\u00b7 \` : \`New visitor #\${visitor.number} \\u00b7 \`)
      : "";
    const where = \`\${label}\${place} \\u00b7 \${dev}\`;`, "const place = [city");

// ---- list api ----
rep("list", "    take: 200,\n  });\n  return NextResponse.json({",
`    take: 200,
  });
  const vids = Array.from(new Set(rows.map((r) => r.visitorId).filter(Boolean)));
  const vrows = vids.length
    ? await prisma.siteVisitor.findMany({ where: { businessId: business.id, visitorId: { in: vids } } })
    : [];
  const vmap = new Map(vrows.map((v) => [v.visitorId, v]));
  return NextResponse.json({`, "const vmap = new Map");
rep("list", "referrer: r.referrer, pages: r.pages,",
  "referrer: r.referrer, device: r.device, visitorNumber: vmap.get(r.visitorId)?.number ?? 0, visitCount: vmap.get(r.visitorId)?.visitCount ?? 0, pages: r.pages,",
  "visitorNumber: vmap.get");

// ---- client ----
rep("client", "  pages: VPage[]; startedAt: string; lastSeenAt: string;",
  "  device?: string; visitorNumber?: number; visitCount?: number;\n  pages: VPage[]; startedAt: string; lastSeenAt: string;",
  "device?: string; visitorNumber?: number;");
rep("client", '                <div style={{ fontSize: 13, color: "#4A5147", marginTop: 4 }}>\n                  {where}',
`                {(v.visitorNumber || v.device) ? (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                    {v.visitorNumber ? (
                      <span style={{
                        padding: "2px 8px", borderRadius: 999, fontWeight: 700, fontSize: 12,
                        background: (v.visitCount || 0) > 1 ? "#E3F2E7" : "#EEF0EC", color: (v.visitCount || 0) > 1 ? "#1E6B3A" : "#4A5147",
                      }}>
                        Visitor #{v.visitorNumber}{(v.visitCount || 0) > 1 ? \` \\u00b7 Returning (\${v.visitCount} visits)\` : " \\u00b7 New"}
                      </span>
                    ) : null}
                    {v.device ? (
                      <span style={{ padding: "2px 8px", borderRadius: 999, fontWeight: 700, fontSize: 12, background: "#EEF0EC", color: "#4A5147" }}>
                        {v.device === "phone" ? "Phone" : v.device === "tablet" ? "Tablet" : "Desktop"}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <div style={{ fontSize: 13, color: "#4A5147", marginTop: 4 }}>
                  {where}`, "Visitor #{v.visitorNumber}");
rep("client", "      </div>\n\n      {chats.length > 0 && (",
`      </div>

      {visits.length > 0 && (
        <p style={{ fontSize: 12.5, color: "#4A5147", margin: "-6px 0 12px" }}>
          {visits.filter((v) => v.device === "phone").length} phones &middot; {visits.filter((v) => v.device === "tablet").length} tablets &middot; {visits.filter((v) => v.device === "desktop").length} desktops
        </p>
      )}

      {chats.length > 0 && (`, 'v.device === "phone").length}');

if (failed) { console.log("\nNothing was changed."); process.exit(1); }
for (const k of Object.keys(state)) {
  const st = state[k];
  fs.writeFileSync(st.p, st.crlf ? st.s.replace(/\n/g, "\r\n") : st.s);
  console.log("patched " + files[k]);
}
console.log("Done.");
