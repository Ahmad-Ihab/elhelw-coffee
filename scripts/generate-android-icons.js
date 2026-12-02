const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const res = path.join(root, "android/app/src/main/res");
const svg = fs.readFileSync(path.join(root, "assets/elhelw-factory-icon.svg"), "utf8");
const densities = {mdpi:48, hdpi:72, xhdpi:96, xxhdpi:144, xxxhdpi:192};

function attribute(text, key) {
  const match = text?.match(new RegExp("\\s" + key + '="([^"]+)"'));
  if (!match) throw new Error("Missing launcher artwork attribute " + key);
  return match[1];
}

function resource(folder, name, content) {
  const dir = path.join(res, folder);
  fs.mkdirSync(dir, {recursive:true});
  fs.writeFileSync(path.join(dir, name), content);
}

async function main() {
  const background = attribute(svg.match(/<rect\b[^>]*>/)?.[0], "fill");
  const glyph = svg.match(/<path\b[^>]*>/)?.[0];
  const fill = attribute(glyph, "fill");
  const geometry = attribute(glyph, "d").replace(/\s+/g, " ").trim();
  const xml = '<?xml version="1.0" encoding="utf-8"?>\n';
  // Launchers apply their own mask to the central 72dp of a 108dp adaptive layer.
  resource("drawable", "elhelw_factory_glyph.xml", xml +
    '<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="192" android:viewportHeight="192">\n' +
    '  <group android:translateX="32" android:translateY="32">\n' +
    '    <path android:fillColor="' + fill + '" android:fillType="evenOdd" android:pathData="' + geometry + '"/>\n' +
    '  </group>\n</vector>\n');
  resource("values","ic_launcher_background.xml", xml + '<resources><color name="ic_launcher_background">' + background + '</color></resources>\n');
  for (const api of [26,33]) {
    const adaptive = xml + '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n' +
      '  <background android:drawable="@color/ic_launcher_background"/>\n' +
      '  <foreground android:drawable="@drawable/elhelw_factory_glyph"/>\n' +
      (api === 33 ? '  <monochrome android:drawable="@drawable/elhelw_factory_glyph"/>\n' : '') +
      '</adaptive-icon>\n';
    for (const name of ["ic_launcher.xml","ic_launcher_round.xml"]) resource("mipmap-anydpi-v"+api, name, adaptive);
  }
  for (const [density, size] of Object.entries(densities)) {
    const mask = radius => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'"><rect width="100%" height="100%" rx="'+radius+'" fill="white"/></svg>');
    for (const [name,radius] of [["ic_launcher.png",size/4],["ic_launcher_round.png",size/2]]) {
      const png = await sharp(Buffer.from(svg),{density:432}).resize(size,size).ensureAlpha()
        .composite([{input:mask(radius),blend:"dest-in"}]).png().toBuffer();
      resource("mipmap-"+density,name,png);
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
