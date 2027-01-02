// Renders an FBL graphic (templates/<name>.html + JSON) to PNG with headless Chromium.
//
// On the server, Chromium costs memory, so it starts only when a render is asked for, renders run one at a time,
// and the browser closes after MEDIA_BROWSER_IDLE_MS (default 3 minutes) without work. A browser that crashes is
// thrown away and started again on the next render.
//
// CLI: node media/render.js <template> <data.json> <out.png> [--no-avatars]

const fs = require("fs");
const path = require("path");
const { withAvatars } = require("./avatars");

const IDLE_MS = Number(process.env.MEDIA_BROWSER_IDLE_MS || 180000);
const CANDIDATES = [process.env.CHROME_PATH, "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"].filter(Boolean);

let browserP = null;
let idleTimer = null;
let queue = Promise.resolve();

function chromePath() {
  return CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

async function browser() {
  if (browserP) {
    const b = await browserP.catch(() => null);
    if (b && b.connected) return b;
    browserP = null;
  }
  const exe = chromePath();
  if (!exe) throw new Error("no Chromium found (set CHROME_PATH)");
  const puppeteer = require("puppeteer-core");
  browserP = puppeteer.launch({
    executablePath: exe,
    headless: true,
    // Leave stop signals to Node, or a redeploy would close the browser but keep the server running.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--allow-file-access-from-files", "--font-render-hinting=none", "--disable-gpu", "--no-zygote", "--renderer-process-limit=1", "--in-process-gpu", "--disable-extensions", "--disable-background-networking", "--disable-features=site-per-process,SpareRendererForSitePerProcess,IsolateOrigins,Translate,MediaRouter", "--js-flags=--max-old-space-size=96"],
  });
  const b = await browserP.catch((e) => {
    browserP = null;
    throw e;
  });
  b.on("disconnected", () => {
    browserP = null;
  });
  return b;
}

function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => close().catch(() => {}), IDLE_MS);
  idleTimer.unref?.();
}

async function renderNow(template, data, outPath, { scale = 1.5, avatars = true, timeout = 20000 } = {}) {
  if (avatars && ["potg", "potg-week", "pick"].includes(template)) {
    try {
      data = await withAvatars(structuredClone(data));
    } catch (e) {
      console.warn(`[media] avatar lookup failed, using placeholders: ${e.message}`);
    }
  }
  const b = await browser();
  // One page for every render: each new page is another process, and Chromium is slow to let old ones go.
  const page = (await b.pages())[0] ?? (await b.newPage());
  let script;
  try {
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: scale });
    script = await page.evaluateOnNewDocument((d) => {
      window.__DATA__ = d;
    }, data);
    await page.goto("file://" + path.join(__dirname, "templates", `${template}.html`), { waitUntil: "load" });
    await page.waitForFunction("window.__RENDERED__ === true", { timeout });
    await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => (i.onload = i.onerror = r))))));
    const card = await page.$("#card");
    if (outPath) fs.mkdirSync(path.dirname(outPath), { recursive: true });
    return await card.screenshot({ path: outPath, omitBackground: true });
  } finally {
    if (script) await page.removeScriptToEvaluateOnNewDocument(script.identifier).catch(() => {});
    await page.goto("about:blank").catch(() => page.close().catch(() => {}));
  }
}

/** Queue a render; renders never overlap, so memory stays at one page. */
function render(template, data, outPath, opts) {
  const job = queue.then(() => renderNow(template, data, outPath, opts));
  queue = job.catch(() => {}).finally(armIdle);
  return job;
}

async function close() {
  clearTimeout(idleTimer);
  const p = browserP;
  browserP = null;
  if (p) await (await p.catch(() => null))?.close().catch(() => {});
}

module.exports = { render, close, chromePath };

if (require.main === module) {
  const [template, dataFile, out] = process.argv.slice(2);
  if (!template || !dataFile || !out) {
    console.error("usage: node media/render.js <final|boxscore|potg|potg-week|standings> <data.json> <out.png> [--no-avatars]");
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  render(template, data, out, { avatars: !process.argv.includes("--no-avatars") })
    .then(() => console.log("wrote", out))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(close);
}
