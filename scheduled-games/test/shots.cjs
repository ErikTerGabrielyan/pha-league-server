// node test/shots.cjs <folder with the pages ui.luau wrote>: a picture of each
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const dir = path.resolve(process.argv[2]);
fs.writeFileSync(dir + '/base.css', `@font-face{font-family:G;src:url(m700.woff2);font-weight:700}@font-face{font-family:G;src:url(m800.woff2);font-weight:800}
@font-face{font-family:G;src:url(m700i.woff2);font-weight:700;font-style:italic}@font-face{font-family:G;src:url(m800i.woff2);font-weight:800;font-style:italic}
*{box-sizing:border-box}body{margin:0;position:relative;overflow:hidden;font-family:G,sans-serif;background:linear-gradient(#26364a 0 38%,#1d5a35 38%)}.t{position:absolute;inset:0;display:flex;overflow:hidden;line-height:1.15}`);
fs.writeFileSync(dir + '/fit.js', `document.querySelectorAll('.fit').forEach(e=>{let s=Math.min(100,e.clientHeight/1.15);e.style.fontSize=s+'px';while(s>4&&e.scrollWidth>e.clientWidth+1){s-=.5;e.style.fontSize=s+'px'}})`);
(async () => {
  const b = await chromium.launch();
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.html')).sort()) {
    const [w, h] = fs.readFileSync(`${dir}/${f}`, 'utf8').match(/content="(\d+) (\d+)"/).slice(1).map(Number);
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: +process.argv[3] || 1 });
    await p.goto(`file://${dir}/${f}`);
    await p.screenshot({ path: `${dir}/${f.replace('.html', '.png')}` });
    await p.close();
  }
  await b.close();
})();
