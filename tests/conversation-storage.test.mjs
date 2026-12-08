import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuerySnapshot, createQueryState, queryReducer } from '../src/features/query-home/query-home-model.js';
import { createConversationState, conversationReducer, describeContext, getThreadCurrentWork, resolveConversationRequest } from '../src/features/query-home/conversation-model.js';
import { CONVERSATION_STORAGE_KEY, loadConversationWorkspace, saveConversationWorkspace } from '../src/features/query-home/conversation-storage.js';
import { createQueryUtilityState } from '../src/features/query-home/query-utilities.js';
import { buildGuidedPrompt, syncGuidedPrompt } from '../src/features/query-home/prompt-assist.js';

const memory = () => { const values = new Map(); return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }; };
const capture = state => ({ ...buildQuerySnapshot(state), queryBackendState: { ...state } });
const entity = { type: 'incident', id: 'INC-317' };

test('missing storage starts an empty workspace without inventing prior conversations', () => {
  for (const storage of [undefined, memory()]) {
    const workspace = loadConversationWorkspace(storage);
    assert.deepEqual(workspace.state, createQueryState());
    assert.deepEqual(workspace.conversations, createConversationState());
    assert.equal(workspace.queryContext, null);
    assert.equal(workspace.draft, '');
    assert.equal(workspace.error, null);
  }
});

test('history round-trips actual requests, historical phases, current work and the unsent draft', () => {
  const storage = memory();
  let state = createQueryState();
  let conversations = conversationReducer(createConversationState(), { type: 'OPEN', model: capture(state), entity });
  conversations = conversationReducer(conversations, { type: 'SEND', model: capture(state), request: 'Explain INC-317.', intent: { intent: 'incident', incidentId: entity.id } });
  state = queryReducer(state, { type: 'ADVANCE' });
  conversations = conversationReducer(conversations, { type: 'RECORD', model: capture(state), text: state.message, key: 'review-ready' });
  assert.equal(saveConversationWorkspace(storage, { state, conversations, draft: 'Could the change affect', queryContext: entity }), true);
  const serialized = storage.getItem(CONVERSATION_STORAGE_KEY);
  assert.doesNotMatch(serialized, /"model":/);
  assert.match(serialized, /"backendState":/);
  const restored = loadConversationWorkspace(storage);
  const thread = restored.conversations.threads[restored.conversations.activeId];
  assert.deepEqual(thread.messages.map(message => message.role), ['activity', 'user', 'assistant', 'assistant']);
  assert.equal(thread.messages[1].text, 'Explain INC-317.');
  assert.equal(thread.messages[0].model.queryPhase, 'monitoring');
  assert.equal(thread.messages[2].model.queryPhase, 'monitoring');
  assert.equal(thread.messages[3].model.queryPhase, 'review');
  assert.equal(getThreadCurrentWork(capture(restored.state), thread).awaiting, 'you');
  assert.equal(restored.queryContext.id, 'INC-317');
  assert.equal(restored.draft, 'Could the change affect');
  assert.equal(restored.error, null);
});

test('saved source prerequisites and watches do not acquire new authority on load', () => {
  const storage = memory();
  let state = queryReducer(createQueryState(), { type: 'METRO_SCOPE', value: '120' });
  state = queryReducer(state, { type: 'START_WATCH', rule: 'worsening' });
  state = queryReducer(state, { type: 'WATCH_EVENT', event: 'gap' });
  const conversations = conversationReducer(createConversationState(), { type: 'OPEN', model: capture(state), entity: { type: 'job', id: 'REACH-319' } });
  assert.equal(saveConversationWorkspace(storage, { state, conversations }), true);
  const restored = loadConversationWorkspace(storage);
  assert.equal(restored.state.phase, 'monitoring');
  assert.equal(restored.state.watch.status, 'degraded');
  assert.equal(capture(restored.state).jobs.find(job => job.id === 'REACH-319').status, 'Waiting for source access');
  assert.equal(capture(restored.state).jobs.filter(job => job.incidentId === 'INC-317').some(job => job.operation), false);
});

test('malformed or unsupported workspaces fail closed without modifying saved data', () => {
  for (const serialized of ['not JSON', '{"version":0}', '{"version":1,"state":{"phase":"invented"},"conversations":{}}', '[]', 'null']) {
    const storage = memory();
    storage.setItem(CONVERSATION_STORAGE_KEY, serialized);
    const restored = loadConversationWorkspace(storage);
    assert.deepEqual(restored.conversations, createConversationState());
    assert.equal(restored.state.phase, 'monitoring');
    assert.ok(restored.error);
    assert.equal(storage.getItem(CONVERSATION_STORAGE_KEY), serialized);
  }
});

test('a malformed watch is discarded rather than importing its fields', () => {
  const storage = memory();
  const state = { ...createQueryState(), watch: { status: 'watching', script: 'execute()' } };
  assert.equal(saveConversationWorkspace(storage, { state, conversations: createConversationState() }), true);
  assert.equal(loadConversationWorkspace(storage).state.watch, null);
});

test('unavailable historical work remains a history entry without becoming another incident', () => {
  const storage = memory();
  const state = createQueryState();
  const conversations = { activeId: 'job:JOB-REMOVED', order: ['job:JOB-REMOVED'], sequence: 0, threads: { 'job:JOB-REMOVED': { id: 'job:JOB-REMOVED', title: 'Earlier job', context: { type: 'job', id: 'JOB-REMOVED', title: 'Earlier job', scope: 'Former scope' }, messages: [], focusJobId: 'JOB-REMOVED', updatedAt: null } } };
  assert.equal(saveConversationWorkspace(storage, { state, conversations, queryContext: { type: 'job', id: 'JOB-REMOVED' } }), true);
  const restored = loadConversationWorkspace(storage);
  assert.equal(restored.conversations.activeId, 'job:JOB-REMOVED');
  assert.equal(restored.queryContext, null);
  assert.equal(getThreadCurrentWork(capture(restored.state), restored.conversations.threads['job:JOB-REMOVED']).current, false);
});

test('invalid message identities reject the workspace rather than silently dropping history', () => {
  const storage = memory();
  const state = createQueryState();
  const conversations = conversationReducer(createConversationState(), { type: 'SEND', model: capture(state), request: 'What needs me?', intent: { intent: 'attention' } });
  assert.equal(saveConversationWorkspace(storage, { state, conversations }), true);
  const saved = JSON.parse(storage.getItem(CONVERSATION_STORAGE_KEY));
  const thread = saved.conversations.threads[saved.conversations.activeId];
  thread.messages[1].id = thread.messages[0].id;
  storage.setItem(CONVERSATION_STORAGE_KEY, JSON.stringify(saved));
  const restored = loadConversationWorkspace(storage);
  assert.deepEqual(restored.conversations, createConversationState());
  assert.ok(restored.error);
});

test('storage permission and quota failures return safely and leave memory untouched', () => {
  const state = createQueryState(), conversations = createConversationState();
  const before = JSON.stringify({ state, conversations });
  const storage = { getItem() { throw new Error('Denied'); }, setItem() { throw new Error('Quota'); } };
  assert.ok(loadConversationWorkspace(storage).error);
  assert.equal(saveConversationWorkspace(storage, { state, conversations }), false);
  assert.equal(JSON.stringify({ state, conversations }), before);
});

test('unsent utility choices survive reload without starting an assessment or watch', () => {
  const storage = memory(), state = createQueryState();
  const utility = { ...createQueryUtilityState('follow'), topic: 'watch', duration: '30', watchRule: 'decision' };
  assert.equal(saveConversationWorkspace(storage, { state, conversations: createConversationState(), draft: 'Tell me when the decision is ready', queryContext: entity, utility }), true);
  const restored = loadConversationWorkspace(storage);
  assert.deepEqual(restored.utility, utility);
  assert.equal(restored.draft, 'Tell me when the decision is ready');
  assert.equal(restored.queryContext.id, entity.id);
  assert.equal(restored.state.watch, null);
  assert.equal(restored.state.assessment, 'none');
  assert.equal(restored.state.phase, 'monitoring');

  const malformed = JSON.parse(storage.getItem(CONVERSATION_STORAGE_KEY));
  malformed.utility.duration = 'forever';
  storage.setItem(CONVERSATION_STORAGE_KEY, JSON.stringify(malformed));
  const safe = loadConversationWorkspace(storage);
  assert.equal(safe.utility, null);
  assert.equal(safe.draft, restored.draft);
  assert.equal(safe.error, null);
});

test('a pending incident or job attachment survives reload without creating a conversation or starting work', () => {
  for (const attachment of [entity, { type: 'job', id: 'C-22' }, { type: 'job', id: 'REACH-319' }]) {
    const storage = memory(), state = createQueryState(), conversations = createConversationState();
    assert.equal(saveConversationWorkspace(storage, { state, conversations, queryContext: attachment }), true);
    const restored = loadConversationWorkspace(storage);
    assert.equal(restored.error, null);
    assert.deepEqual(restored.queryContext, describeContext(capture(state), attachment));
    assert.deepEqual(restored.conversations, conversations);
    assert.equal(restored.draft, '');
    assert.deepEqual(restored.state, state);
  }
});

test('a pending attachment preserves an unrelated active thread and its exact unsent words across reload', () => {
  const storage = memory(), state = createQueryState(), model = capture(state);
  const unrelated = { type: 'incident', id: 'INC-CORR-1019' };
  const request = 'Explain INC-CORR-1019.';
  const conversations = conversationReducer(createConversationState(), { type: 'SEND', model, request, ...resolveConversationRequest(model, request, describeContext(model, unrelated)) });
  const originalHistory = conversations.threads[conversations.activeId].messages.map(({ id, role, text, kind }) => ({ id, role, text, kind }));
  const draft = '  Which checks are still running?\nKeep the recorded source windows.  ';
  const attachment = { type: 'job', id: 'C-22' };
  assert.equal(saveConversationWorkspace(storage, { state, conversations, queryContext: attachment, draft }), true);
  const restored = loadConversationWorkspace(storage);
  assert.equal(restored.error, null);
  assert.equal(restored.conversations.activeId, conversations.activeId);
  assert.equal(restored.queryContext.id, 'C-22');
  assert.equal(restored.draft, draft);
  assert.equal(restored.conversations.threads['incident:INC-317'], undefined);
  assert.deepEqual(restored.conversations.threads[restored.conversations.activeId].messages.map(({ id, role, text, kind }) => ({ id, role, text, kind })), originalHistory);
  assert.deepEqual(restored.state, state);
});

test('Send after a restored pending job attachment opens its canonical thread and retains the exact job focus', () => {
  for (const attachment of [{ type: 'job', id: 'C-22' }, { type: 'job', id: 'REACH-319' }]) {
    const storage = memory(), state = createQueryState(), model = capture(state);
    const priorRequest = 'Explain INC-CORR-1019.';
    const conversations = conversationReducer(createConversationState(), { type: 'SEND', model, request: priorRequest, ...resolveConversationRequest(model, priorRequest, null) });
    const priorThread = conversations.activeId;
    const draft = 'What is its status?';
    assert.equal(saveConversationWorkspace(storage, { state, conversations, queryContext: attachment, draft }), true);
    const restored = loadConversationWorkspace(storage), restoredModel = capture(restored.state);
    const resolved = resolveConversationRequest(restoredModel, restored.draft, restored.queryContext);
    assert.deepEqual(resolved.entity, attachment);
    const submitted = conversationReducer(restored.conversations, { type: 'SEND', model: restoredModel, request: restored.draft, ...resolved });
    const targetId = describeContext(restoredModel, attachment).threadId;
    assert.equal(submitted.activeId, targetId);
    assert.notEqual(submitted.activeId, priorThread);
    assert.equal(submitted.threads[targetId].focusJobId, attachment.id);
    assert.deepEqual(submitted.threads[targetId].messages.map(message => message.role), ['activity', 'user', 'assistant']);
    assert.equal(submitted.threads[targetId].messages.at(-2).text, draft);
    assert.equal(submitted.threads[targetId].messages.at(-1).intent.jobId, attachment.id);
    assert.equal(submitted.threads[priorThread], restored.conversations.threads[priorThread]);
    assert.deepEqual(restored.state, state);
  }
});

test('a bounded decision watch and submitted utility metadata survive reload with their original authority', () => {
  const storage = memory();
  const state = queryReducer(createQueryState(), { type: 'START_WATCH', rule: 'decision', duration: '30' });
  const utility = { ...createQueryUtilityState('follow'), topic: 'watch', duration: '30', watchRule: 'decision' };
  const conversations = conversationReducer(createConversationState(), { type: 'SEND', model: capture(state), request: 'Watch for a decision.', intent: { intent: 'watch', incidentId: entity.id, utility }, entity });
  assert.equal(saveConversationWorkspace(storage, { state, conversations }), true);
  const restored = loadConversationWorkspace(storage);
  assert.equal(restored.state.watch.rule, 'decision');
  assert.equal(restored.state.watch.expiresAt - restored.state.watch.startedAt, 30);
  assert.equal(restored.state.phase, 'monitoring');
  const turns = restored.conversations.threads[restored.conversations.activeId].messages;
  assert.deepEqual(turns.find(turn => turn.role === 'user').intent.utility, utility);
  assert.deepEqual(turns.at(-1).intent.utility, utility);
  assert.equal(capture(restored.state).jobs.filter(job => job.incidentId === entity.id).some(job => job.operation), false);
});

test('an untouched generated draft retains provenance across reload and can receive new context without starting work', () => {
  const storage = memory(), state = createQueryState(), model = capture(state);
  const utility = createQueryUtilityState('check');
  const draft = buildGuidedPrompt(utility, entity, { model });
  assert.equal(saveConversationWorkspace(storage, { state, conversations: createConversationState(), draft, generatedPrompt: draft, queryContext: entity, utility }), true);
  const restored = loadConversationWorkspace(storage);
  assert.equal(restored.generatedPrompt, draft);
  const next = buildGuidedPrompt(utility, { type: 'incident', id: 'INC-CORR-1019' }, { model });
  assert.equal(syncGuidedPrompt(restored.draft, restored.generatedPrompt, next), next);
  const edited = `${restored.draft} Include interface evidence.`;
  assert.equal(syncGuidedPrompt(edited, restored.generatedPrompt, next), edited);
  assert.equal(restored.state.watch, null);
  assert.equal(restored.state.assessment, 'none');
  assert.deepEqual(restored.conversations, createConversationState());
});

test('invalid template provenance is discarded while preserving the draft and history', () => {
  for (const generatedPrompt of [{ text: 'untrusted origin' }, 'x'.repeat(2001)]) {
    const storage = memory(), state = createQueryState();
    const conversations = conversationReducer(createConversationState(), { type: 'OPEN', model: capture(state), entity });
    assert.equal(saveConversationWorkspace(storage, { state, conversations, draft: 'Keep my question', generatedPrompt }), true);
    const restored = loadConversationWorkspace(storage);
    assert.equal(restored.generatedPrompt, null);
    assert.equal(restored.draft, 'Keep my question');
    assert.equal(restored.conversations.activeId, conversations.activeId);
    assert.equal(restored.error, null);
  }
});
