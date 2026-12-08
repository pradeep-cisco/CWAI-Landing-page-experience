import test from 'node:test';
import assert from 'node:assert/strict';
import { createQueryState, queryReducer, buildQuerySnapshot } from '../src/features/query-home/query-home-model.js';
import { buildOperatorDecision, cleanOperatorDecision } from '../src/features/query-home/decision-records.js';
import { createConversationState, conversationReducer } from '../src/features/query-home/conversation-model.js';
import { CONVERSATION_STORAGE_KEY, saveConversationWorkspace, loadConversationWorkspace } from '../src/features/query-home/conversation-storage.js';

const modelAt = state => ({ ...buildQuerySnapshot(state), queryBackendState: { ...state } });
const reviewState = () => queryReducer(createQueryState(), { type: 'ADVANCE' });
const transition = (state, action) => ({ beforeModel: modelAt(state), model: modelAt(queryReducer(state, action)), action });
const memory = () => { const entries = new Map(); return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) }; };

test('only a confirmed scoped grant produces an immutable approval receipt without claiming execution', () => {
  const step = transition(reviewState(), { type: 'AUTHORIZE' });
  const before = JSON.stringify(step);
  const decision = buildOperatorDecision(step.beforeModel, step.model, step.action);
  assert.equal(decision.category, 'approval');
  assert.equal(decision.outcome, 'approved');
  assert.equal(decision.authorityId, 'AUTH-INC-317-R41-v1');
  assert.equal(decision.proposalId, 'PLAN-INC-317-R41');
  assert.equal(decision.proposalVersion, 1);
  assert.deepEqual(decision.targets, ['XR-WEST-0129']);
  assert.match(decision.scope, /WAN-WEST-PRIMARY/);
  assert.equal(decision.actor, 'You');
  assert.equal(decision.time, '08:12:00 UTC');
  assert.match(decision.receiptText, /No controller operation has been issued/);
  assert.ok(Object.isFrozen(decision));
  assert.ok(Object.isFrozen(decision.details[0]));
  assert.throws(() => decision.targets.push('XR-OTHER'), TypeError);
  assert.equal(JSON.stringify(step), before);
});

test('blocked, stale, duplicate and changed-scope approval attempts never become accepted decisions', () => {
  const initial = createQueryState();
  const blocked = transition(initial, { type: 'AUTHORIZE' });
  assert.equal(buildOperatorDecision(blocked.beforeModel, blocked.model, blocked.action), null);
  const step = transition(reviewState(), { type: 'AUTHORIZE' });
  for (const change of [
    pair => { pair.beforeModel.permissions.reviewChange = false; },
    pair => { pair.beforeModel.sourceState = 'last-known'; },
    pair => { pair.beforeModel.jobs.find(job => job.id === 'R-41').canReview = false; },
    pair => { pair.model.jobs.find(job => job.id === 'R-41').proposal.targets.push('XR-UNREVIEWED'); },
    pair => { pair.model.jobs.find(job => job.id === 'R-41').approval.proposalVersion = 2; },
  ]) {
    const pair = structuredClone(step); change(pair);
    assert.equal(buildOperatorDecision(pair.beforeModel, pair.model, pair.action), null);
  }
  assert.equal(buildOperatorDecision(step.model, step.model, step.action), null);
});

test('holding a change records the operator decision and never invents an approval', () => {
  const step = transition(reviewState(), { type: 'HOLD' });
  const decision = buildOperatorDecision(step.beforeModel, step.model, step.action);
  assert.equal(decision.outcome, 'held');
  assert.equal(decision.authorityId, undefined);
  assert.match(decision.receiptText, /no approval was granted/);
  assert.match(decision.receiptText, /remains unissued/);
  assert.equal(buildOperatorDecision(step.model, step.model, step.action), null);
});

test('providing an assessment window is scope input, not archived-source or production permission', () => {
  const step = transition(createQueryState(), { type: 'METRO_SCOPE', value: '30' });
  const decision = buildOperatorDecision(step.beforeModel, step.model, step.action);
  assert.equal(decision.category, 'scope');
  assert.deepEqual(decision.entity, { type: 'job', id: 'REACH-319' });
  assert.equal(decision.outcome, 'provided');
  assert.equal(decision.authorityId, undefined);
  assert.match(decision.receiptText, /archived-source access and production-change authority were not granted/);
  assert.equal(step.model.jobs.find(job => job.id === 'REACH-319').status, 'Waiting for source access');
  assert.equal(buildOperatorDecision(step.model, step.model, step.action), null);
});

test('watch consent is bounded read-only permission and reusing a watch creates no fresh grant', () => {
  const step = transition(createQueryState(), { type: 'START_WATCH', duration: '30', rule: 'decision' });
  const decision = buildOperatorDecision(step.beforeModel, step.model, step.action);
  assert.equal(decision.category, 'permission');
  assert.equal(decision.watch.durationMinutes, 30);
  assert.equal(decision.watch.expiresAt - decision.watch.startedAt, 30);
  assert.equal(decision.watch.rule, 'decision');
  assert.match(decision.receiptText, /no production-change authority or additional source access/);
  const reuse = transition(step.model.queryBackendState, step.action);
  assert.equal(buildOperatorDecision(reuse.beforeModel, reuse.model, reuse.action), null);
  const denied = structuredClone(step); denied.beforeModel.permissions.startReadOnly = false;
  assert.equal(buildOperatorDecision(denied.beforeModel, denied.model, denied.action), null);
});

test('decision records cannot import expanded targets, changed outcomes or invented permissions', () => {
  const step = transition(reviewState(), { type: 'AUTHORIZE' });
  const decision = buildOperatorDecision(step.beforeModel, step.model, step.action);
  assert.deepEqual(cleanOperatorDecision(decision, step.model), decision);
  for (const change of [
    record => { record.targets.push('XR-OTHER'); },
    record => { record.outcome = 'executed'; },
    record => { record.permission = 'all-devices'; },
    record => { record.scope = 'All device groups'; },
    record => { record.receiptText = 'All future changes are permitted.'; },
  ]) {
    const malformed = structuredClone(decision); change(malformed);
    assert.equal(cleanOperatorDecision(malformed, step.model), null);
  }
});

test('a decision creates its canonical thread without stealing an unrelated conversation', () => {
  const step = transition(reviewState(), { type: 'AUTHORIZE' });
  const unrelated = { type: 'incident', id: 'INC-CORR-1019' };
  const before = conversationReducer(createConversationState(), { type: 'OPEN', model: step.beforeModel, entity: unrelated });
  const store = conversationReducer(before, { type: 'RECORD_DECISION', ...step });
  assert.equal(store.activeId, before.activeId);
  assert.equal(store.threads[before.activeId], before.threads[before.activeId]);
  const thread = store.threads['incident:INC-317'];
  assert.deepEqual(thread.messages.map(message => message.kind), ['context', 'decision', 'receipt']);
  assert.deepEqual(thread.messages.map(message => message.role), ['activity', 'user', 'assistant']);
  assert.equal(thread.messages[0].model.queryPhase, 'review');
  assert.equal(thread.messages.at(-1).model.queryPhase, 'approved');
  assert.equal(thread.messages[1].decision, thread.messages[2].decision);
  assert.equal(conversationReducer(store, { type: 'RECORD_DECISION', ...step }), store);
});

test('scope input is recorded in its standalone job thread and can open when no thread was active', () => {
  const step = transition(createQueryState(), { type: 'METRO_SCOPE', value: '120' });
  const store = conversationReducer(createConversationState(), { type: 'RECORD_DECISION', ...step });
  assert.equal(store.activeId, 'job:REACH-319');
  assert.equal(store.threads['incident:INC-317'], undefined);
  assert.equal(store.threads[store.activeId].messages.at(-1).decision.category, 'scope');
});

test('a saved approval remains an immutable historical decision after execution begins and reloads', () => {
  const storage = memory();
  const step = transition(reviewState(), { type: 'AUTHORIZE' });
  let conversations = conversationReducer(createConversationState(), { type: 'RECORD_DECISION', ...step });
  const original = conversations.threads['incident:INC-317'].messages.at(-1).decision;
  const state = queryReducer(step.model.queryBackendState, { type: 'ADVANCE' });
  conversations = conversationReducer(conversations, { type: 'RECORD', model: modelAt(state), incidentId: 'INC-317', text: state.message, kind: 'milestone' });
  assert.equal(saveConversationWorkspace(storage, { state, conversations }), true);
  const restored = loadConversationWorkspace(storage);
  assert.equal(restored.error, null);
  assert.equal(restored.state.phase, 'executing');
  const messages = restored.conversations.threads['incident:INC-317'].messages;
  const receipt = messages.find(message => message.kind === 'receipt');
  assert.deepEqual(receipt.decision, original);
  assert.equal(receipt.model.queryPhase, 'approved');
  assert.equal(messages.at(-1).model.queryPhase, 'executing');
  assert.ok(Object.isFrozen(receipt.decision));
  assert.match(receipt.text, /No controller operation has been issued/);
});

test('malformed saved decision metadata fails closed without replacing the saved history', () => {
  const step = transition(reviewState(), { type: 'AUTHORIZE' });
  const conversations = conversationReducer(createConversationState(), { type: 'RECORD_DECISION', ...step });
  const storage = memory();
  assert.equal(saveConversationWorkspace(storage, { state: step.model.queryBackendState, conversations }), true);
  const saved = JSON.parse(storage.getItem(CONVERSATION_STORAGE_KEY));
  saved.conversations.threads['incident:INC-317'].messages.find(message => message.kind === 'receipt').decision.targets.push('XR-UNAPPROVED');
  const malformed = JSON.stringify(saved);
  storage.setItem(CONVERSATION_STORAGE_KEY, malformed);
  const restored = loadConversationWorkspace(storage);
  assert.ok(restored.error);
  assert.deepEqual(restored.conversations, createConversationState());
  assert.equal(storage.getItem(CONVERSATION_STORAGE_KEY), malformed);
});

test('a watch started by Send keeps the exact question in one user/receipt pair with durable consent metadata', () => {
  const step = transition(createQueryState(), { type: 'START_WATCH', duration: '30', rule: 'decision' });
  const decision = buildOperatorDecision(step.beforeModel, step.model, step.action);
  const request = 'Watch INC-317 for 30 minutes. Notify me when a new decision is ready.';
  const event = { type: 'SEND', model: step.model, request, intent: { intent: 'watch', incidentId: 'INC-317' }, decision };
  const store = conversationReducer(createConversationState(), event);
  assert.equal(store.activeId, 'incident:INC-317');
  const turns = store.threads[store.activeId].messages;
  assert.deepEqual(turns.map(turn => turn.role), ['activity', 'user', 'assistant']);
  assert.equal(turns[1].text, request);
  assert.equal(turns[1].kind, 'decision');
  assert.equal(turns[2].kind, 'receipt');
  assert.match(turns[2].text, /no production-change authority/);
  assert.equal(turns.filter(turn => turn.role === 'user').length, 1);
  assert.equal(conversationReducer(store, event), store);
  const storage = memory();
  assert.equal(saveConversationWorkspace(storage, { state: step.model.queryBackendState, conversations: store }), true);
  const restored = loadConversationWorkspace(storage);
  assert.equal(restored.error, null);
  assert.equal(restored.conversations.threads[store.activeId].messages[1].text, request);
  assert.deepEqual(restored.conversations.threads[store.activeId].messages[2].decision, decision);
});

test('Send cannot attach a watch permission to another scope or turn typed approval into a grant', () => {
  const watch = transition(createQueryState(), { type: 'START_WATCH', duration: '30', rule: 'decision' });
  const decision = buildOperatorDecision(watch.beforeModel, watch.model, watch.action);
  const initial = createConversationState();
  assert.equal(conversationReducer(initial, { type: 'SEND', model: watch.model, request: 'Watch another incident', intent: { intent: 'watch', incidentId: 'INC-CORR-1019' }, entity: { type: 'incident', id: 'INC-CORR-1019' }, decision }), initial);
  const approval = transition(reviewState(), { type: 'AUTHORIZE' });
  assert.equal(conversationReducer(initial, { type: 'SEND', model: approval.model, request: 'I approve', intent: { intent: 'review', incidentId: 'INC-317' }, decision: buildOperatorDecision(approval.beforeModel, approval.model, approval.action) }), initial);
});

test('saved decisions retain an atomic operator/receipt pair and cannot silently lose the approving turn', () => {
  const step = transition(reviewState(), { type: 'AUTHORIZE' });
  const conversations = conversationReducer(createConversationState(), { type: 'RECORD_DECISION', ...step });
  for (const removeKind of ['decision', 'receipt']) {
    const storage = memory();
    assert.equal(saveConversationWorkspace(storage, { state: step.model.queryBackendState, conversations }), true);
    const saved = JSON.parse(storage.getItem(CONVERSATION_STORAGE_KEY));
    const thread = saved.conversations.threads['incident:INC-317'];
    thread.messages = thread.messages.filter(message => message.kind !== removeKind);
    storage.setItem(CONVERSATION_STORAGE_KEY, JSON.stringify(saved));
    assert.ok(loadConversationWorkspace(storage).error);
  }
});
