const fs=require("fs");
const f="app/personal/PersonalClient.tsx";
let s=fs.readFileSync(f,"utf8");const crlf=s.includes("\r\n");s=s.replace(/\r\n/g,"\n");
if(s.includes("side-by-side compare with drawing tools")){console.log("skip");process.exit(0);}
const a="slow-motion, frame-by-frame, zoom and downloads for $4.99/month.";
const b="Try up to 5 videos in your free week, with slow-motion, frame-by-frame, zoom and downloads.";
if(!s.includes(a)||!s.includes(b)){console.log("MARKER NOT FOUND");process.exit(1);}
s=s.replace(a,"slow-motion, frame-by-frame, zoom, side-by-side compare with drawing tools, and downloads for $4.99/month.");
s=s.replace(b,"Try up to 5 videos in your free week, with slow-motion, frame-by-frame, zoom, side-by-side compare with drawing tools, and downloads.");
if(crlf)s=s.replace(/\n/g,"\r\n");fs.writeFileSync(f,s);console.log("patched",f);
