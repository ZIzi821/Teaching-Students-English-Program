#!/usr/bin/env node
/**
 * Render mobile viewport screenshots (375x812 and 390x844) + layout audit for
 * previews produced by tools/render-ui-preview.js. Uses Chrome CDP directly so
 * viewport widths below Chrome's 500px OS window minimum are honored.
 *
 * Usage:
 *   node tools/render-ui-preview.js
 *   node tools/capture-ui-audit.js
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn, execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "tmp", "ui-preview");
const SHOTS = path.join(OUT, "shots");
const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  execFileSync(process.execPath, [path.join(ROOT, "tools", "render-ui-preview.js")], { stdio: "inherit" });
  fs.mkdirSync(SHOTS, { recursive: true });

  const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!chromePath) throw new Error("Chrome or Edge executable not found for screenshot audit");

  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const safe = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, "");
    const file = path.join(OUT, safe === "/" ? "index.html" : safe);
    if (!file.startsWith(OUT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end("not found"); return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  const profileDir = path.join(ROOT, "tmp", `chrome-cdp-${process.pid}-${Date.now()}`);
  const chrome = spawn(chromePath, [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
    "--remote-debugging-port=0", `--user-data-dir=${profileDir}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(() => reject(new Error("Timed out waiting for Chrome DevTools port")), 15000);
    chrome.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    chrome.on("exit", (code) => { clearTimeout(timer); reject(new Error("Chrome exited early: " + code)); });
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 1;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  };
  const sendRaw = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });

  const { targetId } = await sendRaw("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await sendRaw("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params = {}) => sendRaw(method, params, sessionId);

  await send("Page.enable");
  await send("Runtime.enable");

  const auditExpression = `(() => {
    const vw = window.innerWidth;
    const overflowX = document.documentElement.scrollWidth - vw;
    const clipped = [], truncated = [], smallTargets = [], cards = [];
    const all = document.querySelectorAll("body *");
    for (const el of all) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      if (cs.position === "fixed" || cs.visibility === "hidden") continue;
      const cls = String(el.className || "");
      if (cls.includes("card") || cls === "flow-card") cards.push(Math.round(r.left * 10) / 10);
      let inScroller = false, p = el.parentElement;
      while (p && p !== document.body) {
        const pcs = getComputedStyle(p);
        if (/auto|scroll/.test(pcs.overflowX)) { inScroller = true; break; }
        p = p.parentElement;
      }
      if (!inScroller && r.right > vw + 1.5) clipped.push(cls.slice(0, 40) + " right=" + Math.round(r.right));
      if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 2 && el.textContent.trim()) {
        truncated.push(el.textContent.trim().slice(0, 24));
      }
      if (/(?:^|\\s)(?:primary-btn|ghost-btn|spell-submit-btn|next-action|flow-primary|completion-primary)(?:\\s|$)/.test(cls) && r.height < 47.5) {
        smallTargets.push(cls.slice(0, 30) + " h=" + Math.round(r.height));
      }
    }
    const cardLefts = Array.from(new Set(cards));
    return { vw, overflowX, cardLefts: cardLefts.slice(0, 8), clipped: clipped.slice(0, 8), truncated: truncated.slice(0, 8), smallTargets };
  })()`;

  const manifest = JSON.parse(fs.readFileSync(path.join(OUT, "manifest.json"), "utf8"));
  const report = [];
  const viewports = [
    { label: "360", width: 360, height: 780 },
    { label: "375", width: 375, height: 812 },
    { label: "390", width: 390, height: 844 },
  ];

  for (const vp of viewports) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: vp.width, height: vp.height, deviceScaleFactor: 2, mobile: true,
    });
    for (const item of manifest) {
      await send("Page.navigate", { url: `http://127.0.0.1:${port}/${item.name}.html` });
      await sleep(220);
      const shot = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(SHOTS, `${item.name}-${vp.label}.png`), Buffer.from(shot.data, "base64"));
      const res = await send("Runtime.evaluate", { expression: auditExpression, returnByValue: true });
      const audit = res.result.value;
      report.push({ name: item.name, title: item.title, viewport: vp.label, ...audit });
      const issues = audit.overflowX > 0 || audit.clipped.length || audit.truncated.length || audit.smallTargets.length;
      console.log(`${item.name} [${vp.label}] ${issues ? "CHECK" : "OK"} ` + JSON.stringify(audit));
    }
  }

  fs.writeFileSync(path.join(SHOTS, "audit-report.json"), JSON.stringify(report, null, 2), "utf8");
  try { ws.terminate(); } catch (e) {}
  try { chrome.kill(); } catch (e) {}
  if (typeof server.closeAllConnections === "function") server.closeAllConnections();
  server.close();
  await new Promise((r) => setTimeout(r, 300));
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) { console.warn("profile cleanup deferred:", e.code); }
  console.log(`Saved ${manifest.length * viewports.length} screenshots to ${path.relative(ROOT, SHOTS)}`);
  process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });
