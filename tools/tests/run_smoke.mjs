/* Headless Chromium runner for tools/tests/editor_shell.smoke.mjs.
   Serves the repository on a random localhost port with no external dependencies,
   opens tools/editor.html offline, executes the in-page smoke suite, and exits non-zero on failure. */
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".wav": "audio/wav",
  ".bin": "application/octet-stream",
  ".wasm": "application/wasm",
  ".zdl": "application/octet-stream"
};

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const safePath = path.resolve(ROOT, "." + (reqPath === "/" ? "/tools/editor.html" : reqPath));
      if (!safePath.startsWith(ROOT + path.sep) && safePath !== ROOT) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      const data = await fs.readFile(safePath);
      const ext = path.extname(safePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-store"
      });
      res.end(data);
    } catch (_) {
      res.writeHead(404).end("Not found");
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function launchBrowser() {
  if (process.env.CHROME_PATH) {
    return chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  }
  for (const opts of [{ channel: "chrome" }, { channel: "msedge" }, {}]) {
    try {
      return await chromium.launch({ headless: true, ...opts });
    } catch (_) {
      // try next installed Chromium channel
    }
  }
  throw new Error(
    "No Chrome/Chromium browser found. Install Google Chrome, set CHROME_PATH, or run: npx playwright install chromium"
  );
}

const server = await startServer();
let browser = null;
try {
  const { port } = server.address();
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", err => pageErrors.push(err.stack || err.message || String(err)));

  await page.goto(`http://127.0.0.1:${port}/tools/editor.html`, { waitUntil: "load" });
  await page.waitForFunction(() => typeof globalThis.loadDemoPatch === "function", null, { timeout: 15000 });

  const result = await page.evaluate(async () => {
    const mod = await import("./tests/editor_shell.smoke.mjs?" + Date.now());
    return mod.default();
  });

  if (pageErrors.length) {
    console.error("Uncaught page errors:");
    for (const err of pageErrors) console.error("  -", err);
  }
  if (result.failed && result.failed.length) {
    console.error(`Browser smoke failed (${result.failed.length} failed, ${result.pass} passed):`);
    for (const item of result.failed) console.error("  ✖", item);
  } else {
    console.log(`✔ Browser smoke: ${result.pass} checks passed, 0 failed`);
  }

  if (pageErrors.length > 0 || (result.failed && result.failed.length > 0) || result.fail > 0) {
    process.exitCode = 1;
  }
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
