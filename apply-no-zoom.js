const fs=require("fs");
const f="app/globals.css";
let s=fs.readFileSync(f,"utf8");
if(s.includes("ios-zoom-fix")){console.log("skip");process.exit(0);}
const nl=s.includes("\r\n")?"\r\n":"\n";
s=s.replace(/\s*$/,"")+nl+nl+`/* ios-zoom-fix: iPhones zoom the whole page when you tap a text box whose
   text is smaller than 16px, and then stay zoomed. On touch screens, every
   text box, drop-down and notes box uses 16px so that never happens. */
@media (pointer: coarse) {
  input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]),
  select,
  textarea {
    font-size: 16px !important;
  }
}
`.replace(/\n/g,nl);
fs.writeFileSync(f,s);console.log("patched",f);
