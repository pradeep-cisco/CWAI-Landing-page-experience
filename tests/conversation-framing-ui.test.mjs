import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildQuerySnapshot, createQueryState, queryReducer } from '../src/features/query-home/query-home-model.js';
import { conversationReducer, createConversationState } from '../src/features/query-home/conversation-model.js';

let server, cacheDirectory, ConversationChat;
before(async () => {
  cacheDirectory = await mkdtemp(join(tmpdir(), 'cwai-conversation-framing-'));
  server = await createServer({ cacheDir: cacheDirectory, server: { middlewareMode: true, hmr: false, ws: false, watch: null, open: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom', logLevel: 'error' });
  ({ default: ConversationChat } = await server.ssrLoadModule('/src/features/query-home/ConversationChat.jsx'));
});
after(async () => { try { await server?.close(); } finally { if (cacheDirectory) await rm(cacheDirectory, { recursive: true, force: true }); } });

const modelAt = state => ({ ...buildQuerySnapshot(state), queryBackendState: state });
const record = (before, after, action) => conversationReducer(createConversationState(), { type: 'RECORD_DECISION', beforeModel: modelAt(before), model: modelAt(after), action });
const render = (store, state, threadId = store.activeId) => renderToStaticMarkup(React.createElement(ConversationChat, { thread: store.threads[threadId], model: modelAt(state), state, composer: React.createElement('span', null, 'Composer'), onAction() {}, onOpenContext() {}, onOpenJobs() {}, onNew() {} }));
const receiptBlock = html => { const start = html.indexOf('class="conversation-decision-receipt"'); return html.slice(start, html.indexOf('</section>', start)); };

test('an approval remains an explicit user decision and fixed receipt after execution advances', () => {
  const before = queryReducer(createQueryState(), { type: 'ADVANCE' });
  const action = { type: 'AUTHORIZE' }, approved = queryReducer(before, action);
  const store = record(before, approved, action);
  const executing = queryReducer(approved, { type: 'ADVANCE' });
  const html = render(store, executing);
  assert.match(html, /Conversation · INC-317/);
  assert.match(html, /aria-label="Your decision"/);
  assert.match(html, /Approved R-41 version 1/);
  assert.match(html, /aria-label="Decision recorded by Crosswork AI"/);
  const receipt = receiptBlock(html);
  assert.match(receipt, /Approved path adjustment/);
  assert.match(receipt, /AUTH-INC-317-R41-v1/);
  assert.match(receipt, /WAN-WEST-PRIMARY/);
  assert.match(receipt, /Recorded by/);
  assert.match(receipt, /08:12:00 UTC/);
  assert.match(receipt, /No controller operation has been issued/);
  assert.doesNotMatch(receipt, /OP-317|Authorize R-41|Hold change|Remediating/);
});

test('a watch permission receipt keeps current watch controls outside the historical record and within its incident', () => {
  const before = createQueryState();
  const action = { type: 'START_WATCH', rule: 'decision', duration: '30' };
  const watching = queryReducer(before, action), store = record(before, watching, action);
  const html = render(store, watching);
  assert.match(html, /aria-label="Current watch"/);
  assert.match(html, /Pause watch/);
  const receipt = receiptBlock(html);
  assert.match(receipt, /Read-only notifications only/);
  assert.match(receipt, /no production-change authority or additional source access/);
  assert.doesNotMatch(receipt, /Pause watch|Resume watch|Start .*watch/);
  const paused = queryReducer(watching, { type: 'TOGGLE_WATCH' });
  const pausedHtml = render(store, paused);
  assert.match(pausedHtml, /Resume watch/);
  assert.equal(receiptBlock(pausedHtml), receipt, 'current pause cannot rewrite the historical permission');
  const other = conversationReducer(store, { type: 'OPEN', model: modelAt(paused), entity: { type: 'job', id: 'REACH-319' } });
  assert.doesNotMatch(render(other, paused), /aria-label="Current watch"|Pause watch|Resume watch/);
});

test('supplying an assessment window is recorded as scope rather than granted access', () => {
  const before = createQueryState(), action = { type: 'METRO_SCOPE', value: '120' };
  const after = queryReducer(before, action), store = record(before, after, action);
  const html = render(store, after), receipt = receiptBlock(html);
  assert.match(html, /Conversation · REACH-319/);
  assert.match(receipt, /data-decision-category="scope"/);
  assert.match(receipt, /Last 2 hours/);
  assert.match(receipt, /Archived-source access is still required/);
  assert.match(receipt, /production-change authority were not granted/);
  assert.doesNotMatch(receipt, /Approved path adjustment|Authorize|Access granted/);
});
