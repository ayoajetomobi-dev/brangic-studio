#!/bin/sh
# Inline the scripts into the page:
# src/app.html + engine.js + worker.js + gpu.js + patterns.js + motion.js -> comput.html (Claude artifact) and docs/comput/index.html (brangic.studio/comput)
cd "$(dirname "$0")/.."
node -e '
const fs=require("fs"), rd=(f)=>fs.readFileSync(f,"utf8");
const out=rd("src/app.html").replace("/*ENGINE*/",()=>rd("src/engine.js")).replace("/*WORKER*/",()=>rd("src/worker.js").replace(/<\/script/gi,"<\\/script")).replace("/*GPU*/",()=>rd("src/gpu.js")).replace("/*PATTERNS*/",()=>rd("src/patterns.js")).replace("/*MOTION*/",()=>rd("src/motion.js"));
fs.writeFileSync("comput.html", out);
fs.writeFileSync("docs/comput/index.html", "<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content=\"width=device-width,initial-scale=1,viewport-fit=cover\"></head><body>"+out+"</body></html>");
'
# src/roundmotion (the orb animation tool) -> docs/roundmotion/index.html (brangic.studio/roundmotion), engine and orb.js inlined
node -e '
const fs=require("fs"), rd=(f)=>fs.readFileSync(f,"utf8");
const page=rd("src/roundmotion/player.html").replace("<script src=\"engine.js\"></script>",()=>"<script>"+rd("src/engine.js")+"</script>").replace("<script src=\"orb.js\"></script>",()=>"<script>"+rd("src/roundmotion/orb.js")+"</script>");
if (/src="(engine|orb)\.js"/.test(page)) throw new Error("roundmotion: a script was not inlined");
fs.mkdirSync("docs/roundmotion",{recursive:true}); fs.writeFileSync("docs/roundmotion/index.html", page);
'
# the downloadable kit, when it is here (brand/ is not in git)
if [ -d brand/animation/orb-kit ]; then cp src/engine.js src/roundmotion/orb.js src/roundmotion/player.html src/roundmotion/render.js src/roundmotion/README.md brand/animation/orb-kit/; fi
echo built
