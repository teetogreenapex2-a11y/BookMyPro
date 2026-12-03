const fs=require("fs");
function patch(f,edits){let s=fs.readFileSync(f,"utf8");const crlf=s.includes("\r\n");s=s.replace(/\r\n/g,"\n");
for(const [a,b,mark] of edits){if(s.includes(mark)){console.log("skip",f,mark);continue;}if(!s.includes(a)){console.log("MARKER NOT FOUND in",f,":",a.slice(0,60));process.exit(1);}s=s.replace(a,b);}
if(crlf)s=s.replace(/\n/g,"\r\n");fs.writeFileSync(f,s);console.log("patched",f);}

patch("prisma/schema.prisma",[
[`  referrer   String   @default("")
  pages      Json     @default("[]")
  startedAt  DateTime @default(now())`,`  referrer   String   @default("")
  device     String   @default("") // phone | tablet | desktop
  pages      Json     @default("[]")
  startedAt  DateTime @default(now())`,`device     String`]]);

patch("app/api/public/[slug]/visit/route.ts",[
[`const MAX_PAGES = 40;`,`const MAX_PAGES = 40;

function deviceType(ua: string) {
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) return "tablet";
  if (/iphone|ipod|android|mobile|windows phone/i.test(ua)) return "phone";
  return "desktop";
}`,`function deviceType`],
[`businessId: business.id, sessionId: sid, source, city, region, country, referrer: ref,`,`businessId: business.id, sessionId: sid, source, city, region, country, referrer: ref, device: deviceType(req.headers.get("user-agent") || ""),`,`device: deviceType(req`],
[`const where = [city, region || country].filter(Boolean).join(", ") || "somewhere";`,`const dev = deviceType(req.headers.get("user-agent") || "");
    const where = [city, region || country].filter(Boolean).join(", ") || "somewhere";`,`const dev = deviceType`],
[`body: \`\${where} · \${page}\${from}\`,`,`body: \`\${where} · \${dev}\${page}\${from}\`,`,`\${where} · \${dev}`]]);

patch("app/api/[slug]/visitors/route.ts",[
[`referrer: r.referrer, pages: r.pages,`,`referrer: r.referrer, device: r.device, pages: r.pages,`,`device: r.device`]]);

patch("app/[slug]/visitors/VisitorsClient.tsx",[
[`country: string; referrer: string;
  pages: VPage[];`,`country: string; referrer: string; device?: string;
  pages: VPage[];`,`referrer: string; device?: string;`],
[`<strong style={{ fontSize: 15 }}>{where}</strong>`,`<strong style={{ fontSize: 15 }}>{where}</strong>
                  {v.device && <span style={{ fontSize: 11.5, fontWeight: 700, color: "#1E6B3A", background: "#E3F4E8", borderRadius: 999, padding: "2px 8px" }}>{v.device === "phone" ? "\\u{1F4F1} Phone" : v.device === "tablet" ? "Tablet" : "\\u{1F4BB} Desktop"}</span>}`,`v.device === "phone"`],
[`      <div style={{ display: "grid", gap: 10 }}>
        {visits.map((v) => {`,`      {visits.some((v) => v.device) && (
        <p style={{ fontSize: 13.5, color: "#4A5147", margin: "0 0 10px" }}>
          {(["phone", "tablet", "desktop"] as const).map((d) => \`\${visits.filter((v) => v.device === d).length} \${d === "phone" ? "phones" : d === "tablet" ? "tablets" : "desktops"}\`).join(" · ")}
        </p>
      )}
      <div style={{ display: "grid", gap: 10 }}>
        {visits.map((v) => {`,`visits.some((v) => v.device)`]]);
