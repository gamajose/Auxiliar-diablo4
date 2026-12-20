'use strict';
/**
 * Dev helper: drives the running HUD through the Chrome DevTools Protocol.
 * Start the app with:  D4HUD_DEV=1 electron . --remote-debugging-port=9333
 * Usage: node scripts/dev-drive.js <target-title-regex> "<js expression>"
 */
const [, , titleRx = 'D4 Build HUD', expr = 'document.title'] = process.argv;

(async () => {
  const targets = await (await fetch('http://127.0.0.1:9333/json')).json();
  const t = targets.find((x) => x.type === 'page' && new RegExp(titleRx).test(x.title));
  if (!t) throw new Error(`target not found: ${targets.map((x) => x.title).join(' | ')}`);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  const res = await new Promise((resolve) => {
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id === 1) resolve(msg);
    });
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
  });
  ws.close();
  const r = res.result || {};
  console.log(JSON.stringify(r.exceptionDetails ? r.exceptionDetails : r.result && r.result.value, null, 0));
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
