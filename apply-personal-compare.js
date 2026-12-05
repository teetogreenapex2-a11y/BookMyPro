const fs=require("fs");
function patch(f,edits){let s=fs.readFileSync(f,"utf8");const crlf=s.includes("\r\n");s=s.replace(/\r\n/g,"\n");
for(const [a,b,mark] of edits){if(s.includes(mark)){console.log("skip",f,mark);continue;}if(s.split(a).length!==2){console.log("MARKER NOT FOUND (or not unique) in",f,":",a.slice(0,70));process.exit(1);}s=s.replace(a,b);}
if(crlf)s=s.replace(/\n/g,"\r\n");fs.writeFileSync(f,s);console.log("patched",f);}

patch("app/personal/PersonalClient.tsx",[
[`import ZoomFrame from "@/app/components/ZoomFrame";`,`import ZoomFrame from "@/app/components/ZoomFrame";
import VideoCompare from "@/app/components/VideoCompare";`,`import VideoCompare from`],
[`  const [videos, setVideos] = useState<Vid[]>([]);`,`  const [videos, setVideos] = useState<Vid[]>([]);
  const [cmp, setCmp] = useState<{ l: string } | null>(null);`,`const [cmp, setCmp]`],
[`                        <div style={{ display: "flex", gap: 16, marginTop: 8 }}>
                          <button onClick={() => downloadVideo(`,`                        <div style={{ display: "flex", gap: 16, marginTop: 8 }}>
                          {videos.length >= 2 && (
                            <button onClick={() => setCmp({ l: s.id })} style={{ fontSize: 12, fontWeight: 700, color: "var(--fairway)", background: "none", border: "none", padding: "6px 0", cursor: "pointer" }}>Compare &amp; draw</button>
                          )}
                          <button onClick={() => downloadVideo(`,`Compare &amp; draw`],
[`        )}
      </main>
    </div>
  );
}`,`        )}
      </main>
      {cmp && (
        <VideoCompare
          initialId={cmp.l}
          clips={videos.map((v) => ({
            id: v.id,
            url: v.videoUrl,
            label: \`\${v.title || "Swing"} · \${new Date(v.createdAt).toLocaleDateString()}\`,
            date: v.createdAt,
            club: v.club || null,
          }))}
          onClose={() => setCmp(null)}
        />
      )}
    </div>
  );
}`,`{cmp && (\n        <VideoCompare`]]);
