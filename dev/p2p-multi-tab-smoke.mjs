#!/usr/bin/env node
// Zero-dependency real Chrome/CDP multi-tab routing smoke. P2P signaling is
// replaced only by a same-origin BroadcastChannel relay; routing uses the same
// P2PRouting module used by the production receive/send bridge.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + pathname);
    assert(file === root || file.startsWith(root + path.sep), 'path escaped workspace');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch { if (!res.headersSent) res.writeHead(404); res.end('Not found'); }
});
const results = [];
function check(name, fn) {
  return Promise.resolve().then(fn).then(detail => { results.push({ name, ok: true }); console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`); }, error => { results.push({ name, ok: false }); console.error(`FAIL ${name} — ${error.message}`); });
}
let browser, profile;
const sockets = [], targets = [];
let nextId = 0;
function connect(url) {
  const ws = new WebSocket(url), pending = new Map(); sockets.push(ws);
  ws.addEventListener('message', event => {
    const msg = JSON.parse(event.data), waiter = pending.get(msg.id);
    if (!waiter) return;
    pending.delete(msg.id); msg.error ? waiter.reject(new Error(msg.error.message)) : waiter.resolve(msg.result || {});
  });
  const ready = new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  return { ready, command(method, params = {}) { const id = ++nextId; return new Promise((resolve, reject) => { const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000); pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } }); ws.send(JSON.stringify({ id, method, params })); }); } };
}
async function evaluate(tab, expression, awaitPromise = false) {
  const out = await tab.command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise, userGesture: true });
  if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description || out.exceptionDetails.text);
  return out.result?.value;
}
async function waitFor(tab, expression, timeout = 5000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (await evaluate(tab, expression)) return true; await new Promise(resolve => setTimeout(resolve, 50)); }
  return false;
}
async function openTab(port, url) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  targets.push(target.id);
  const tab = connect(target.webSocketDebuggerUrl); await tab.ready;
  await tab.command('Page.enable'); await tab.command('Runtime.enable');
  return tab;
}

try {
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  profile = await mkdtemp(path.join(tmpdir(), 'ropefish-p2p-smoke-'));
  browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const portFile = path.join(profile, 'DevToolsActivePort'); let port;
  for (let i = 0; i < 100; i++) { try { port = Number((await readFile(portFile, 'utf8')).split(/\r?\n/)[0]); break; } catch { if (browser.exitCode !== null) throw new Error(`Chrome exited with code ${browser.exitCode}`); await new Promise(resolve => setTimeout(resolve, 100)); } }
  assert(port, 'Chrome did not expose the DevTools port');
  const base = `http://127.0.0.1:${(server.address()).port}/dev/p2p-multi-tab-fixture.html`;
  const makeUrl = params => `${base}?${new URLSearchParams(params)}`;
  const host = await openTab(port, makeUrl({ role: 'host' }));
  const game = await openTab(port, makeUrl({ role: 'guest', peerId: 'guest-game', template: 'game', group: '游戏组', visibility: 'host-only' }));
  const meal = await openTab(port, makeUrl({ role: 'guest', peerId: 'guest-meal', template: 'meal', group: '约饭组', visibility: 'host-only' }));
  for (const tab of [host, game, meal]) assert.equal(await waitFor(tab, '!!window.__fixture && !!window.P2PRouting && !!window.HostCopilot'), true, 'fixture did not load');

  await check('two invite tabs load independent template and group context', async () => {
    const g = await evaluate(game, 'window.__fixture.context'), m = await evaluate(meal, 'window.__fixture.context');
    assert.deepEqual(g, { template: 'game', group: '游戏组', visibility: 'host-only' });
    assert.deepEqual(m, { template: 'meal', group: '约饭组', visibility: 'host-only' });
    return 'game and meal invite contexts stayed separate';
  });
  await check('only-host visibility rejects cross-group, non-host, and wrong-peer messages', async () => {
    const verdicts = await evaluate(meal, `(() => { const c=window.__fixture.context;const base={t:'x',_host:{visibility:'host-only',template:'meal',group:'约饭组',targetPeerId:'guest-meal'}};return [P2PRouting.canDisplay(base,{peerId:'guest-meal',isHostPeer:true,context:c}),P2PRouting.canDisplay({...base,_host:{...base._host,group:'游戏组',template:'game'}},{peerId:'guest-meal',isHostPeer:true,context:c}),P2PRouting.canDisplay(base,{peerId:'guest-meal',isHostPeer:false,context:c}),P2PRouting.canDisplay(base,{peerId:'guest-game',isHostPeer:true,context:c}),P2PRouting.canDisplay({t:'visitor message'},{peerId:'guest-meal',isHostPeer:false,context:c}),P2PRouting.canDisplay({t:'host message'},{peerId:'guest-meal',isHostPeer:true,context:c})] })()`);
    assert.deepEqual(verdicts, [true, false, false, false, false, true]); return 'production routing gate enforced sender, group/template, and target, including plain visitor chat';
  });
  await check('guest-to-guest chat is hidden by the only-host rule in real tabs', async () => {
    await evaluate(game, `window.__sendPeerMessage('访客之间不可见')`);
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.deepEqual(await evaluate(meal, 'window.__fixture.visible'), []);
    return 'BroadcastChannel delivered the peer event, but the production gate kept it out of the guest view';
  });
  await check('group-directed host broadcast reaches only the selected group', async () => {
    await evaluate(host, `(() => {const group=[...document.querySelectorAll('.hc-group')].find(x=>x.textContent.includes('游戏组'));group.click();document.querySelector('[data-hc-prompt]').value='通知游戏组今晚八点组队';document.querySelector('[data-hc-draft]').click();document.querySelector('.hc-draft button').click();})()`);
    assert.equal(await waitFor(host, `window.__fixture.sent.length===1`), true);
    assert.equal(await waitFor(game, `window.__fixture.visible.length===1`), true);
    await new Promise(resolve => setTimeout(resolve, 250));
    const gs = await evaluate(host, 'window.__fixture.sent.map(x=>x.target)'), gv = await evaluate(game, 'window.__fixture.visible'), mv = await evaluate(meal, 'window.__fixture.visible');
    assert.deepEqual(gs, ['guest-game']); assert.match(gv[0], /今晚八点组队/); assert.deepEqual(mv, []);
    return 'real tabs confirmed game peer only; meal peer saw nothing';
  });
  await check('peer-directed broadcast reaches only the selected peer', async () => {
    await evaluate(host, `(() => {const chips=[...document.querySelectorAll('.hc-chip')];chips.find(x=>x.textContent.includes('Game guest'))?.click();chips.find(x=>x.textContent.includes('Meal guest')).click();document.querySelector('[data-hc-prompt]').value='单独问 Meal guest 是否七点方便';document.querySelector('[data-hc-draft]').click();document.querySelector('.hc-draft button').click();})()`);
    assert.equal(await waitFor(host, `window.__fixture.sent.length===2`), true);
    assert.equal(await waitFor(meal, `window.__fixture.visible.length===1`), true);
    await new Promise(resolve => setTimeout(resolve, 250));
    const sent = await evaluate(host, 'window.__fixture.sent[1].target');
    const gv = await evaluate(game, 'window.__fixture.visible'), mv = await evaluate(meal, 'window.__fixture.visible');
    assert.equal(sent, 'guest-meal'); assert.equal(gv.length, 1); assert.match(mv[0], /七点方便/);
    return 'real tabs confirmed target peer only; other group got no second message';
  });
  await check('guest replies reach host Copilot and produce summary draft', async () => {
    await evaluate(meal, `window.__replyToHost('今晚七点在湖滨饭店，素食')`);
    assert.equal(await waitFor(host, `HostCopilot.getReplies().length===1`), true);
    const reply = await evaluate(host, 'HostCopilot.getReplies()[0]');
    assert.equal(reply.peerId, 'guest-meal'); assert.equal(reply.group, '约饭组');
    await evaluate(host, `(() => {document.querySelector('[data-hc-group]').value='约饭组';document.querySelector('[data-hc-summary]').click()})()`);
    assert.equal(await waitFor(host, '!!document.querySelector(".hc-summary-card")'), true);
    await evaluate(host, `document.querySelector('.hc-summary-card button').click()`);
    const card = await evaluate(host, `({text:document.querySelector('.hc-summary-card').innerText,draft:document.querySelector('[data-hc-prompt]').value,targets:HostCopilot.getSelected()})`);
    assert.match(card.text, /湖滨饭店/); assert.match(card.text, /素食/); assert.match(card.draft, /约饭组/); assert.deepEqual(card.targets, ['guest-meal']);
    return 'reply summarized locally, then fed back into selected broadcast draft';
  });
} catch (error) {
  console.error(`ERROR ${error.stack || error}`); results.push({ name: 'runner', ok: false });
} finally {
  for (const ws of sockets) { try { ws.close(); } catch {} }
  if (browser && browser.exitCode === null) { const exited = new Promise(resolve => browser.once('exit', resolve)); browser.kill(); await exited; }
  if (profile) { try { await rm(profile, { recursive: true, force: true }); } catch (error) { console.warn(`Could not clean browser profile: ${error.message}`); } }
  await new Promise(resolve => server.close(resolve));
}
console.log(`\n${results.filter(r => r.ok).length}/${results.length} checks passed (same-origin BroadcastChannel relay; production routing module and HostCopilot UI exercised, external WebRTC signaling not used)`);
if (results.some(r => !r.ok)) process.exitCode = 1;
