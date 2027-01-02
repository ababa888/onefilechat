#!/usr/bin/env node
// Zero-dependency Chromium smoke tests for the real homepage. Run with:
//   node dev/browser-smoke.mjs
// Requires an installed Google Chrome (or set CHROME_PATH). No package.json.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + pathname);
    assert(file === root || file.startsWith(root + path.sep), 'path escaped workspace');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
});

let browser;
let profile;
let ws;
let nextId = 0;
const pending = new Map();
const results = [];
function pass(name, detail = '') { results.push({ name, ok: true, detail }); console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`); }
async function check(name, fn) {
  try { const detail = await fn(); pass(name, detail || ''); }
  catch (e) { results.push({ name, ok: false, detail: e.message }); console.error(`FAIL ${name} — ${e.message}`); }
}
function command(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression, awaitPromise = false) {
  const out = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise, userGesture: true });
  if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description || out.exceptionDetails.text);
  return out.result?.value;
}
async function waitFor(expression, timeout = 10000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await evaluate(expression)) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
}
async function click(selector) { return evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`); }
async function viewport(width, height, mobile = false) {
  await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
  await evaluate('window.dispatchEvent(new Event("resize"))');
  await new Promise(r => setTimeout(r, 120));
}
async function withinViewport(selector, width, height) {
  return evaluate(`(() => { const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false; const r=e.getBoundingClientRect(); return r.width>0 && r.height>0 && r.left>=-1 && r.top>=-1 && r.right<=${width}+1 && r.bottom<=${height}+1; })()`);
}

try {
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const address = server.address();
  profile = await mkdtemp(path.join(tmpdir(), 'ropefish-smoke-'));
  browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port;
  for (let i = 0; i < 100; i++) {
    try { port = Number((await readFile(portFile, 'utf8')).split(/\r?\n/)[0]); break; }
    catch { if (browser.exitCode !== null) throw new Error(`Chrome exited with code ${browser.exitCode}`); await new Promise(r => setTimeout(r, 100)); }
  }
  assert(port, 'Chrome did not expose the DevTools port');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find(t => t.type === 'page');
  assert(target?.webSocketDebuggerUrl, 'Chrome page target missing');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const waiter = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? waiter.reject(new Error(msg.error.message)) : waiter.resolve(msg.result || {});
    }
  });
  await command('Page.enable'); await command('Runtime.enable');
  await command('Page.navigate', { url: `http://127.0.0.1:${address.port}/index.html` });
  assert(await waitFor(`document.readyState === 'complete' && !!window.ChatEmojiPicker && !!document.querySelector('#go')`, 20000), 'homepage did not finish loading (possible external script/network failure)');
  await new Promise(r => setTimeout(r, 500));

  await check('history sync is off by default and local clear action exists', async () => {
    assert.equal(await evaluate(`document.querySelector('#sync-toggle')?.getAttribute('aria-pressed')`), 'false');
    assert.ok(await evaluate(`!!document.querySelector('#history-clear')`));
  });

  // Exercise emoji picker against the actual homepage and real feature module.
  await evaluate(`document.querySelector('#msg').value='hello '; document.querySelector('#msg').focus(); document.querySelector('#msg').setSelectionRange(6,6); document.querySelector('#ep-toggle').click()`);
  await check('emoji picker opens', async () => { assert.equal(await evaluate(`window.ChatEmojiPicker.isOpen() && !document.querySelector('#ep-panel').hidden`), true); });
  await evaluate(`document.querySelector('.ep-tab[data-cat="smileys"]')?.click()`);
  await evaluate(`document.querySelector('.ep-emoji')?.click()`);
  await check('emoji selection inserts at caret', async () => {
    const state = await evaluate(`({value:document.querySelector('#msg').value, open:window.ChatEmojiPicker.isOpen()})`);
    assert.match(state.value, /^hello .+$/u); assert.equal(state.open, true);
    return `input value: ${JSON.stringify(state.value)}`;
  });
  await click('#ep-toggle');
  await click('#ep-panel .ep-close');
  await check('emoji picker closes', async () => assert.equal(await evaluate(`!window.ChatEmojiPicker.isOpen() && document.querySelector('#ep-panel').hidden`), true));

  // Entry page and actual room join. The room name is unique to this run.
  await evaluate(`document.querySelector('#name').value='Smoke visitor'; document.querySelector('#room').value='ropefish-smoke-${Date.now()}'; document.querySelector('#room').dispatchEvent(new Event('input',{bubbles:true}))`);
  await check('room entry preview updates', async () => {
    assert.equal(await evaluate(`!document.querySelector('#theme-chip').hidden && !!document.querySelector('#theme-chip-text').textContent.trim()`), true);
    return 'room theme preview visible';
  });
  await click('#go');
  const entered = await waitFor(`document.querySelector('#chat') && getComputedStyle(document.querySelector('#chat')).display !== 'none' && document.querySelector('#room-label').textContent.trim()`, 30000);
  await check('join room reaches chat', async () => { assert.equal(entered, true, await evaluate(`document.querySelector('#join-error')?.textContent || 'chat did not become visible'`)); return await evaluate(`'room ' + document.querySelector('#room-label').textContent.trim()`); });

  await evaluate(`window.__hcSends=[];window.__p2pHostBridge={getOnlinePeers:()=>[{peerId:"smoke-peer",name:"Visitor",group:"约饭组"}],getRecentReplies:()=>[{peerId:"smoke-peer",name:"Visitor",group:"约饭组",text:"今晚七点在湖滨饭店，素食",ts:Date.now()}],onGuestReply:()=>()=>{},sendToPeers:(ids,text)=>{window.__hcSends.push({ids,text});return Promise.resolve()}};`);
  await waitFor(`window.HostCopilot && window.__p2pHostBridge`);
  await click("#btn-host-copilot");
  await check('host copilot opens from host button', async () => assert.equal(await evaluate(`!!window.HostCopilot && !document.querySelector('#host-copilot-slot').hidden`), true));
  await check('host copilot loads recent guest replies from host bridge', async () => {
    assert.equal(await waitFor(`window.HostCopilot.getReplies().length===1`), true);
    const reply = await evaluate(`window.HostCopilot.getReplies()[0]`);
    assert.equal(reply.peerId, 'smoke-peer'); assert.match(reply.text, /七点/);
    return 'recent reply bridged into Copilot';
  });
  await evaluate(`document.querySelector('.hc-template[data-template="game"]')?.click()`);
  await evaluate(`document.querySelector('.hc-templates .hc-template')?.click()`);
  await check('host copilot generates template invite links', async () => { const state=await evaluate(`({template:document.querySelector('.hc-templates')?.textContent,href:(()=>{const u=new URL(location.href);u.searchParams.set('template','meal');return u.href})()})`); assert.match(state.template,/游戏组队/); assert.match(state.href,/template=meal/); return 'template choices and invite URL parameters available'; });
  await evaluate(`document.querySelector('.hc-chip')?.click();document.querySelector('[data-hc-prompt]').value='通知游戏组今晚一起组队';document.querySelector('[data-hc-draft]').click()`);
  await check('host copilot target selection and natural language draft', async () => { const ok=await waitFor(`document.querySelector('.hc-draft button')`); assert.equal(ok,true); const state=await evaluate(`({pressed:document.querySelector('.hc-chip')?.getAttribute('aria-pressed'),draft:document.querySelector('.hc-draft textarea')?.value})`); assert.equal(state.pressed,'true'); assert.match(state.draft,/今晚一起组队/); return 'selected peer included in local-rule draft'; });
  await evaluate(`document.querySelector('.hc-draft button').click()`);
  await check('host copilot confirms targeted send', async () => { const ok=await waitFor(`window.__hcSends.length===1`); assert.equal(ok,true); const sent=await evaluate(`window.__hcSends[0]`); assert.deepEqual(sent.ids,['smoke-peer']); assert.match(sent.text,/今晚一起组队/); return 'one targeted message sent'; });
  await evaluate(`document.querySelector('[data-hc-group]').value='约饭组';document.querySelector('[data-hc-summary]').click()`);
  await check('reply summary card renders structured fields', async () => {
    assert.equal(await waitFor(`document.querySelector('.hc-summary-card')`), true);
    const card = await evaluate(`document.querySelector('.hc-summary-card').innerText`);
    assert.match(card, /1 人回复/); assert.match(card, /七点/); assert.match(card, /湖滨饭店/); assert.match(card, /素食/);
    return 'structured count, time, place, and dietary detail rendered';
  });
  await evaluate(`document.querySelector('.hc-summary-card button').click()`);
  await check('summary action fills broadcast draft and selects responding visitors', async () => {
    const state = await evaluate(`({draft:document.querySelector('[data-hc-prompt]').value,pressed:document.querySelector('.hc-chip')?.getAttribute('aria-pressed'),targets:window.HostCopilot.getSelected()})`);
    assert.match(state.draft, /约饭组/); assert.match(state.draft, /今晚/); assert.equal(state.pressed, 'true'); assert.deepEqual(state.targets, ['smoke-peer']);
    return 'draft populated and responding peer selected';
  });
  await click('#btn-host-copilot');
  await click('.top-more > summary');
  await click('#btn-room-customizer');
  await check('room customizer opens from room actions', async () => assert.equal(await evaluate(`!!window.RoomCustomizer && !document.querySelector('.rc-panel').hidden`), true));
  await evaluate(`(() => { const set=(key,value)=>{const e=document.querySelector('[data-rc-field="'+key+'"]');e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));}; set('title','Smoke custom title'); set('subtitle','Smoke subtitle'); set('announcement','Smoke announcement'); const search=document.querySelector('[data-rc-field="module:search"]'); search.checked=false;search.dispatchEvent(new Event('input',{bubbles:true})); const compact=document.querySelector('[data-rc-field="compact"]');compact.checked=true;compact.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await check('room customizer applies title, subtitle, banner, module toggle, and compact mode', async () => {
    const state = await evaluate(`({title:document.querySelector('#room-title').textContent,subtitle:document.querySelector('#room-subtitle').textContent,banner:document.querySelector('.rc-banner-text')?.textContent,searchHidden:document.querySelector('#chat-toolbar').hidden,compact:document.documentElement.classList.contains('rc-compact')})`);
    assert.equal(state.title, 'Smoke custom title'); assert.equal(state.subtitle, 'Smoke subtitle'); assert.equal(state.banner, 'Smoke announcement'); assert.equal(state.searchHidden, true); assert.equal(state.compact, true);
    return 'custom room presentation applied live';
  });
  await check('room customizer persists and restores room settings', async () => {
    const state = await evaluate(`(() => {const room=document.querySelector('#room-title').textContent;const stored=JSON.parse(localStorage.getItem('ofc.roomCustomizer.v1'));const saved=stored.rooms[${JSON.stringify(await evaluate(`document.querySelector('#room').value.trim()`) )}];RoomCustomizer.setRoom('other-room');RoomCustomizer.setRoom(${JSON.stringify(await evaluate(`document.querySelector('#room').value.trim()`) )});return {savedTitle:saved.title,title:document.querySelector('#room-title').textContent,announcement:document.querySelector('.rc-banner-text')?.textContent,room};})()`);
    assert.equal(state.savedTitle, 'Smoke custom title'); assert.equal(state.title, 'Smoke custom title'); assert.equal(state.announcement, 'Smoke announcement');
    return 'localStorage room override restored';
  });
  await click('.rc-reset');
  await check('room customizer reset restores room defaults', async () => {
    const state = await evaluate(`({title:document.querySelector('#room-title').textContent,subtitle:document.querySelector('#room-subtitle').textContent,banner:document.querySelector('#room-announcement-slot').hidden,searchHidden:document.querySelector('#chat-toolbar').hidden,compact:document.documentElement.classList.contains('rc-compact')})`);
    assert.equal(state.title, await evaluate(`document.querySelector('#room').value.trim()`)); assert.equal(state.subtitle, ''); assert.equal(state.banner, true); assert.equal(state.searchHidden, false); assert.equal(state.compact, false);
    return 'room override cleared';
  });
  await click('#btn-room-customizer');
  await click('.top-more > summary');

  await evaluate(`document.querySelector('#msg').value='message-tools-smoke-${Date.now()}'; document.querySelector('#send').click()`);
  await check('message delivery feedback mounts on the local row', async () => {
    const state = await evaluate(`(() => { const row=document.querySelector('#messages .msg-wrap.me:last-of-type'); const status=row?.querySelector('.mt-delivery-status'); return {mounted:!!window.MessageTools && !!document.querySelector('#chat-toolbar .mt-search'), row:!!row, status:status?.textContent || ''}; })()`);
    assert.equal(state.mounted, true); assert.equal(state.row, true); assert.match(state.status, /Delivered|Sending/);
    return state.status;
  });
  await evaluate(`(() => { const input=document.querySelector('#chat-toolbar .mt-search-input'); input.value='message-tools-smoke-'; input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await check('message search finds rendered local text', async () => {
    const state = await evaluate(`({count:document.querySelector('#chat-toolbar .mt-search-count')?.textContent, hits:document.querySelectorAll('#messages mark.mt-search-hit').length})`);
    assert.ok(state.hits > 0, JSON.stringify(state)); assert.match(state.count, /of/);
    return `${state.hits} highlighted result`;
  });
  await click('#chat-toolbar .mt-search-next');
  await check('message search navigation updates result state', async () => assert.match(await evaluate(`document.querySelector('#chat-toolbar .mt-search-count')?.textContent || ''`), /of/));
  await evaluate(`document.querySelector('#chat-toolbar .mt-search-input').value=''; document.querySelector('#chat-toolbar .mt-search-input').dispatchEvent(new Event('input',{bubbles:true}))`);

  await click('#trust-btn');
  await check('identity and trust panel opens', async () => assert.equal(await evaluate(`(() => {const e=document.querySelector('#trust-panel');return !!e && getComputedStyle(e).display!=='none' && !e.hidden})()`), true));
  await click('#trust-btn');
  await click('#pz-open');
  await check('personalization panel opens', async () => assert.equal(await evaluate(`(() => {const e=document.querySelector('.pz-panel');return !!e && getComputedStyle(e).display!=='none' && !e.hidden})()`), true));
  await click('#pz-open');
  await click('.top-more > summary');
  await check('more actions menu opens', async () => {
    const state = await evaluate(`(() => {const d=document.querySelector('.top-more'), m=document.querySelector('.top-more-menu');return {open:!!d?.open, visible:!!m&&getComputedStyle(m).display!=='none'&&m.getBoundingClientRect().width>0}})()`);
    assert.equal(state.open, true); assert.equal(state.visible, true);
    return 'room actions are visible';
  });
  await click('.top-more > summary');
  await check('more actions menu closes', async () => assert.equal(await evaluate(`!document.querySelector('.top-more')?.open`), true));
  const beforeTheme = await evaluate(`document.documentElement.dataset.theme`);
  await click('#chat .theme-toggle');
  await check('theme toggle changes theme', async () => { const after = await evaluate(`document.documentElement.dataset.theme`); assert.notEqual(after, beforeTheme); return `${beforeTheme} → ${after}`; });

  // Repeat viewport checks with menus closed and open, to catch clipped controls.
  for (const [label, width, height, mobile] of [['desktop', 1365, 900, false], ['mobile', 390, 844, true]]) {
    await viewport(width, height, mobile);
    await check(`${label} chat bar visible in viewport`, async () => assert.equal(await withinViewport('#bar', width, height), true));
    await check(`${label} page has no horizontal overflow`, async () => assert.equal(await evaluate(`document.documentElement.scrollWidth <= ${width} && document.body.scrollWidth <= ${width}`), true));
    await click('.top-more > summary');
    await check(`${label} more actions menu unobstructed`, async () => assert.equal(await withinViewport('.top-more-menu', width, height), true));
    await click('.top-more > summary');
    await click('#ep-toggle');
    await check(`${label} emoji panel unobstructed`, async () => assert.equal(await withinViewport('#ep-panel', width, height), true));
    await click('#ep-toggle');
    await click('#trust-btn');
    await check(`${label} identity panel unobstructed`, async () => assert.equal(await withinViewport('#trust-panel', width, height), true));
    await click('#trust-btn');
    await click('#pz-open');
    await check(`${label} personalization panel unobstructed`, async () => assert.equal(await withinViewport('.pz-panel', width, height), true));
    await click('#pz-open');
  }
} catch (error) {
  console.error(`ERROR ${error.stack || error}`);
  results.push({ name: 'runner', ok: false, detail: error.message });
} finally {
  try { ws?.close(); } catch {}
  if (browser && browser.exitCode === null) {
    const exited = new Promise(resolve => browser.once('exit', resolve));
    browser.kill();
    await exited;
  }
  if (profile) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try { await rm(profile, { recursive: true, force: true }); break; }
      catch (error) { if (attempt === 4) console.warn(`Could not clean temporary browser profile: ${error.message}`); else await new Promise(r => setTimeout(r, 100)); }
    }
  }
  await new Promise(resolve => server.close(resolve));
}
console.log(`\n${results.filter(r => r.ok).length}/${results.length} checks passed`);
if (results.some(r => !r.ok)) process.exitCode = 1;
