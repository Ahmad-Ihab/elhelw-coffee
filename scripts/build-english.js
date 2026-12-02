// Only translate authored markup and string literals, before application data is loaded.
const fs = require("node:fs");
const path = require("node:path");
const acorn = require("acorn");
const sources = ["app.js","erp-workspace.js","procurement.js","staff.js","android-updates.js","production-calculator.js"];
const words = /[\u0621-\u065f\u0670-\u06ff]+(?:[ \t]+[\u0621-\u065f\u0670-\u06ff]+)*/gu;
function javascript(source, literal) {
  let result = "", last = 0;
  for (const token of acorn.tokenizer(source,{ecmaVersion:"latest"})) {
    if (!["string","template"].includes(token.type.label)) continue;
    const original = source.slice(token.start,token.end);
    // These replacements are search normalization characters, not display text.
    if (["ا","ي","ه"].includes(token.value)) continue;
    result += source.slice(last,token.start) + literal(original);
    last = token.end;
  }
  return result + source.slice(last);
}
function html(source, literal) {
  return source.split(/(<script\b[^>]*>[\s\S]*?<\/script>)/gi).map(part=>{
    if (!/^<script\b/i.test(part)) return literal(part);
    return part.replace(/^(<script\b[^>]*>)([\s\S]*)(<\/script>)$/i,(_,start,code,end)=>start+javascript(code,literal)+end);
  }).join("");
}
function generate(root, out, translate) {
  const literal = value=>value.replace(/ج\.م/g,"EGP").replace(words,translate)
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
    .replace(/،/g,",").replace(/؟/g,"?").replace(/؛/g,";")
    .replace(/ar-EG/g,"en-EG").replace(/lang="ar"/g,'lang="en"')
    .replace(/dir="rtl"/g,'dir="ltr"').replace(/direction:\s*rtl/g,"direction:ltr")
    .replace(/rightToLeft="1"/g,'rightToLeft="0"')
    .replace(/[←→]/g, arrow => arrow === "→" ? "←" : "→")
    .replace(/text-align:\s*right/g,"text-align:left");
  for (const file of [...sources,"index.html","production-calculator/index.html"]) {
    const filePath=path.join(root,file);
    let result=file.endsWith(".js")?javascript(fs.readFileSync(filePath,"utf8"),literal):html(fs.readFileSync(filePath,"utf8"),literal);
    if(file==="index.html") for(const name of sources) result=result.replace('./'+name+'"','./'+name.replace(".js",".en.js")+'"');
    if(file==="production-calculator.js") result=result.replace('./production-calculator/index.html','./production-calculator/index.en.html');
    if(out) fs.writeFileSync(path.join(out,file.replace(/(\.js|\.html)$/,'.en$1')),result);
  }
}
module.exports={generate};
