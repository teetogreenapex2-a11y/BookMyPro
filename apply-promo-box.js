// Shows an "Add promotion code" box on BookMyPro's own subscription checkout.
const fs = require("fs");
const p = "lib/stripe.ts";
if (!fs.existsSync(p)) { console.log("FILE NOT FOUND: " + p); process.exit(1); }
const raw = fs.readFileSync(p, "utf8");
const crlf = raw.includes("\r\n");
let s = raw.replace(/\r\n/g, "\n");
if (s.includes("allow_promotion_codes: true")) { console.log("Already applied."); process.exit(0); }
const find = '    mode: "subscription",\n    line_items: items,\n';
const i = s.indexOf(find);
if (i < 0 || s.indexOf(find, i + 1) >= 0) { console.log("MARKER NOT FOUND (or not unique) in " + p + ". Nothing changed."); process.exit(1); }
s = s.replace(find, find + "    allow_promotion_codes: true, // lets PGA/LPGA members enter a code you create in Stripe\n");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, "\r\n") : s);
console.log("patched " + p);
