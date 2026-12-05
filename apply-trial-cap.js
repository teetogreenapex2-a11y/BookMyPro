const fs=require("fs");
function patch(f,edits){let s=fs.readFileSync(f,"utf8");const crlf=s.includes("\r\n");s=s.replace(/\r\n/g,"\n");
for(const [a,b,mark] of edits){if(s.includes(mark)){console.log("skip",f,mark);continue;}if(!s.includes(a)){console.log("MARKER NOT FOUND in",f,":",a.slice(0,70));process.exit(1);}s=s.replace(a,b);}
if(crlf)s=s.replace(/\n/g,"\r\n");fs.writeFileSync(f,s);console.log("patched",f);}

patch("lib/personal.ts",[
[`export const PERSONAL_VIDEO_CAP = 100;`,`export const PERSONAL_VIDEO_CAP = 100;
// During the no-card free week a user can keep only this many videos; subscribers get the full cap.
export const PERSONAL_TRIAL_VIDEO_CAP = 5;`,`PERSONAL_TRIAL_VIDEO_CAP = 5`],
[`  const canUploadNow = personalCanUpload(status, comped) || trialActive;`,`  const canUploadNow = personalCanUpload(status, comped) || trialActive;
  const onFreeTrial = trialActive && !comped && status !== "active" && status !== "trialing";`,`const onFreeTrial`],
[`    cap: PERSONAL_VIDEO_CAP,`,`    cap: onFreeTrial ? PERSONAL_TRIAL_VIDEO_CAP : PERSONAL_VIDEO_CAP,
    onFreeTrial,`,`cap: onFreeTrial`]]);

patch("app/api/personal/videos/upload-token/route.ts",[
[`if (state.count >= PERSONAL_VIDEO_CAP) throw new Error(\`You've reached \${PERSONAL_VIDEO_CAP} videos. Delete one to add another.\`);`,
`if (state.count >= state.cap) throw new Error(state.onFreeTrial ? \`Your free week includes \${state.cap} videos. Subscribe to add more, or delete one.\` : \`You've reached \${state.cap} videos. Delete one to add another.\`);`,`state.onFreeTrial ?`]]);

patch("app/personal/PersonalClient.tsx",[
[`Start now - no card needed. Up to \${cap} videos, slow-motion`,`Start now - no card needed. Try up to 5 videos in your free week, with slow-motion`,`Try up to 5 videos in your free week`]]);
