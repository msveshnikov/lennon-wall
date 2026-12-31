// node tools/raster.js <размер> файлы.svg... : SVG -> PNG рядом, через Chromium (PW и CHROME в окружении)
const { chromium } = require(process.env.PW), fs = require('fs');
(async () => { const [sz, ...f] = process.argv.slice(2), n = +sz;
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] }), p = await b.newPage({ viewport: { width: n, height: n } });
  for (const q of f) { await p.setContent(`<style>*{margin:0}svg{width:${n}px;height:${n}px;display:block}</style>` + fs.readFileSync(q, 'utf8')); await p.screenshot({ path: q.replace(/svg$/, 'png'), omitBackground: true }); }
  await b.close(); })();
