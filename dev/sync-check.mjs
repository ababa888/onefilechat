#!/usr/bin/env node
// Zero-dependency static checks for inline module sync and homepage wiring.
// Run with: node dev/sync-check.mjs
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const problems = [];
let passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`PASS ${name}`); }
  catch (error) { problems.push(`${name}: ${error.message}`); console.error(`FAIL ${name} — ${error.message}`); }
}
function count(text, re) { return [...text.matchAll(re)].length; }
function normalize(text) { return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^\n/, '').replace(/\n+$/, ''); }
function digest(text) { return createHash('sha256').update(text).digest('hex'); }
function extractInlineJs(file) {
  const beginPattern = new RegExp(`<!--\\s*=+\\s*INLINED ${file.replace('.', '\\.')} ·[^\\n]* BEGIN\\s*=+`, 'g');
  const begins = [...html.matchAll(beginPattern)];
  assert.equal(begins.length, 1, `expected one BEGIN marker for ${file}, found ${begins.length}`);
  const markerAt = begins[0].index;
  const openEnd = html.indexOf('-->', markerAt);
  // END marker has the source basename and must be unique.
  const endPattern = new RegExp(`<!--\\s*=+\\s*INLINED ${file.replace('.', '\\.')} ·[^\\n]* END\\s*=+\\s*-->`, 'g');
  const ends = [...html.matchAll(endPattern)];
  assert.equal(ends.length, 1, `expected one END marker for ${file}, found ${ends.length}`);
  const scriptStart = html.indexOf('<script>', openEnd);
  assert.ok(scriptStart >= 0 && scriptStart < ends[0].index, `missing inline script for ${file}`);
  const bodyStart = scriptStart + '<script>'.length;
  const scriptEnd = html.indexOf('</script>', bodyStart);
  assert.ok(scriptEnd >= 0 && scriptEnd < ends[0].index, `unterminated inline script for ${file}`);
  return html.slice(bodyStart, scriptEnd);
}

check('all inline scripts parse as JavaScript', () => {
  const blocks = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(([, attrs]) => !/\bsrc\s*=/.test(attrs));
  assert.ok(blocks.length > 0, 'no inline scripts found');
  for (let i = 0; i < blocks.length; i++) {
    const [, attrs, source] = blocks[i];
    const module = /\btype\s*=\s*["']module["']/i.test(attrs);
    const result = spawnSync(process.execPath, ['--check', ...(module ? ['--input-type=module'] : []), '-'], { input: source, encoding: 'utf8' });
    assert.equal(result.status, 0, `inline script ${i + 1}${module ? ' (module)' : ''}: ${(result.stderr || result.stdout).trim().split(/\r?\n/).slice(-3).join(' ')}`);
  }
  console.log(`  checked ${blocks.length} inline script blocks`);
});

for (const file of ['identity.js', 'trust.js', 'onboarding.js']) {
  check(`${file} inline copy matches src`, () => {
    const source = normalize(readFileSync(path.join(root, 'src', file), 'utf8'));
    const copy = normalize(extractInlineJs(file));
    assert.ok(copy === source, `first differing line ${firstDiff(source, copy)}; src sha256 ${digest(source)}; inline sha256 ${digest(copy)}`);
  });
}

function firstDiff(a, b) {
  const aa = a.split('\n'), bb = b.split('\n');
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) if (aa[i] !== bb[i]) return i + 1;
  return 'unknown';
}

for (const [label, sourcePath, selector, opening, closing] of [
  ['personalization.js', 'src/personalization.js', '/* ==== 个人定制模块（原 src/personalization.js，已内联以保持单文件部署） ==== */', '<script>', '</script>'],
  ['personalization.css', 'src/personalization.css', '/* ==== 个人定制模块样式（原 src/personalization.css，已内联以保持单文件部署） ==== */', '<style>', '</style>'],
]) {
  check(`${label} inline copy matches src`, () => {
    const at = html.indexOf(selector);
    assert.notEqual(at, -1, `missing inline boundary ${selector}`);
    assert.equal(html.indexOf(selector, at + selector.length), -1, 'duplicate inline boundary');
    const start = html.lastIndexOf(opening, at) + opening.length;
    const end = html.indexOf(closing, start);
    assert.ok(start >= opening.length && end >= start, 'inline element boundary not found');
    const source = normalize(readFileSync(path.join(root, sourcePath), 'utf8'));
    const markerEnd = html.indexOf('\n', at);
    const copy = normalize(html.slice(Math.max(start, markerEnd + 1), end));
    assert.ok(copy === source, `first differing line ${firstDiff(source, copy)}; src sha256 ${digest(source)}; inline sha256 ${digest(copy)}`);
  });
}

check('signature and emoji-picker assets are wired once with exact-case targets', () => {
  const assets = [
    ['src/components/signature/signature.css', 'link'],
    ['src/components/signature/signature.js', 'script'],
    ['src/features/emoji-picker/emoji-picker.css', 'link'],
    ['src/features/emoji-picker/emoji-picker.js', 'script'],
  ];
  for (const [target, tag] of assets) {
    const re = tag === 'link'
      ? new RegExp(`<link\\b(?=[^>]*\\bhref=["']${target.replaceAll('.', '\\.')}["'])[^>]*>`, 'gi')
      : new RegExp(`<script\\b(?=[^>]*\\bsrc=["']${target.replaceAll('.', '\\.')}["'])[^>]*>\\s*<\\/script\\s*>`, 'gi');
    assert.equal(count(html, re), 1, `${target} expected once`);
    const diskPath = path.join(root, ...target.split('/'));
    assert.ok(existsSync(diskPath), `missing target ${target}`);
    const actual = [...(awaitlessReadDir(path.dirname(diskPath)))];
    assert.ok(actual.includes(path.basename(diskPath)), `case mismatch or missing target ${target}`);
  }
  assert.equal(count(html, /feature:emoji-picker BEGIN/g), 1, 'emoji-picker BEGIN marker expected once');
  assert.equal(count(html, /feature:emoji-picker END/g), 1, 'emoji-picker END marker expected once');
  assert.ok(html.indexOf('src/components/signature/signature.css') < html.indexOf('src/components/signature/signature.js'), 'signature CSS must precede JS');
  assert.ok(html.indexOf('src/features/emoji-picker/emoji-picker.css') < html.indexOf('src/features/emoji-picker/emoji-picker.js'), 'emoji-picker CSS must precede JS');
});

function awaitlessReadDir(dir) {
  // Static checker is intentionally synchronous and uses only Node built-ins.
  return requireDir(dir);
}
import { readdirSync as requireDir } from 'node:fs';

check('message-tools assets and minimal homepage wiring exist once', () => {
  for (const file of ['src/features/message-tools/message-tools.js', 'src/features/message-tools/message-tools.css', 'src/features/message-tools/README.md', 'src/features/message-tools/smoke.html']) {
    assert.ok(existsSync(path.join(root, ...file.split('/'))), `missing ${file}`);
  }
  assert.equal(count(html, /src\/features\/message-tools\/message-tools\.js/g), 1, 'message-tools script expected once');
  assert.equal(count(html, /src\/features\/message-tools\/message-tools\.css/g), 1, 'message-tools stylesheet expected once');
  assert.ok(html.includes('id="chat-toolbar"') && html.includes('MessageTools.createMessageSearch'), 'search mount missing');
  assert.ok(html.includes('MessageTools.createDeliveryFeedback') && html.includes('pendingMessageRetries'), 'delivery feedback wiring missing');
});

check('host-copilot assets and homepage wiring exist once', () => {
  for (const file of ['src/features/host-copilot/host-copilot.js', 'src/features/host-copilot/host-copilot.css', 'src/features/host-copilot/p2p-routing.js', 'src/features/host-copilot/README.md', 'src/features/host-copilot/smoke.html', 'dev/p2p-multi-tab-smoke.mjs', 'dev/p2p-multi-tab-fixture.html', 'docs/host-copilot-design.md']) assert.ok(existsSync(path.join(root, ...file.split('/'))), `missing ${file}`);
  assert.equal(count(html, /src\/features\/host-copilot\/host-copilot\.js/g), 1);
  assert.equal(count(html, /src\/features\/host-copilot\/host-copilot\.css/g), 1);
  for (const id of ['btn-host-copilot', 'host-target-bar', 'host-copilot-slot']) assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  assert.match(html, /api\.init\([\s\S]*?bridge, visitors:/, 'HostCopilot must receive the host bridge and online visitors');
  assert.match(html, /getRecentReplies:\s*filter\s*=>/, 'host reply reader bridge missing');
  assert.match(html, /onGuestReply:\s*cb\s*=>/, 'live guest reply subscription bridge missing');
  assert.match(html, /HostCopilot\.recordReply\(\{ \.\.\.reply \}\)/, 'incoming replies must reach HostCopilot');
  assert.match(html, /bridge\.sendToPeers\(targets, text\)/, 'targeted send bridge missing');
  assert.match(html, /P2PRouting\.canDisplay\(d,/, 'incoming messages must pass the shared isolation gate');
  assert.match(html, /P2PRouting\.targetedEnvelope\(payload, hostInvite, id\)/, 'targeted messages must carry the selected peer context');
  const copilot = readFileSync(path.join(root, 'src/features/host-copilot/host-copilot.js'), 'utf8');
  for (const marker of ['data-hc-summary', 'data-hc-summary-card', '带入广播草稿并选中这批访客', 'getRecentReplies']) assert.ok(copilot.includes(marker), `reply summary feature missing ${marker}`);
});
check('room-customizer assets, anchors, markers, and join wiring exist once', () => {
  for (const file of ['src/features/room-customizer/room-customizer.js', 'src/features/room-customizer/room-customizer.css', 'src/features/room-customizer/README.md', 'src/features/room-customizer/smoke.html', 'docs/room-customizer-design.md']) {
    assert.ok(existsSync(path.join(root, ...file.split('/'))), `missing ${file}`);
  }
  assert.equal(count(html, /src\/features\/room-customizer\/room-customizer\.js/g), 1, 'room-customizer script expected once');
  assert.equal(count(html, /src\/features\/room-customizer\/room-customizer\.css/g), 1, 'room-customizer stylesheet expected once');
  for (const id of ['btn-room-customizer', 'room-title', 'room-subtitle', 'room-announcement-slot']) assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  for (const feature of ['search', 'file', 'pet']) assert.ok(html.includes(`data-room-module="${feature}"`), `missing ${feature} module marker`);
  assert.match(html, /RoomCustomizer\.init\(\{[^}]*titleSelector: "#room-title"[^}]*announcementSlot: "#room-announcement-slot"/);
  assert.match(html, /RoomCustomizer\.setRoom\(r\)/, 'room join must select room-specific settings');
});

check('required DOM, local assets, and manual test entry points exist', () => {
  for (const id of ['setup', 'name', 'room', 'go', 'chat', 'topbar', 'bar', 'msg', 'send', 'messages', 'trust-btn', 'pz-open']) {
    assert.ok(html.includes(`id="${id}"`), `missing expected DOM id #${id}`);
  }
  for (const className of ['top-more', 'top-more-menu', 'theme-toggle']) assert.ok(html.includes(`class="${className}"`) || html.includes(`class="${className} `), `missing expected class .${className}`);
  for (const file of ['src/identity.js', 'src/trust.js', 'src/onboarding.js', 'src/identity.test.html', 'src/trust.test.html', 'src/components/signature/demo.html', 'src/features/emoji-picker/README.md']) {
    assert.ok(existsSync(path.join(root, ...file.split('/'))), `missing required file ${file}`);
  }
  const emojiModule = readFileSync(path.join(root, 'src/features/emoji-picker/emoji-picker.js'), 'utf8');
  assert.ok(emojiModule.includes("toggleBtn.id = 'ep-toggle'") && emojiModule.includes("panel.id = 'ep-panel'"), 'emoji-picker runtime DOM contract missing');
  assert.ok(html.includes('src/features/emoji-picker/emoji-picker.js') && html.includes('src/components/signature/signature.js'), 'feature JS connections missing');
});

console.log(`\n${passed}/${passed + problems.length} checks passed`);
if (problems.length) process.exitCode = 1;
