import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuerySnapshot, createQueryState, queryReducer } from '../src/features/query-home/query-home-model.js';
import { CANVAS_CONTEXT_MIME, createConversationState, describeContext, parseCanvasContext, resolveConversationRequest, conversationReducer, getThreadCurrentWork } from '../src/features/query-home/conversation-model.js';

const incident = { type: 'incident', id: 'INC-317' };
const other = { type: 'incident', id: 'INC-CORR-1019' };
const job = { type: 'job', id: 'C-22' };
const modelAt = state => ({ ...buildQuerySnapshot(state), queryBackendState: { ...state } });

test('declared incident members share a thread while independent jobs retain their own context', () => {
  const model = modelAt(createQueryState());
  assert.equal(describeContext(model, job).threadId, describeContext(model, incident).threadId);
  const standalone = describeContext(model, { type: 'job', id: 'REACH-319' });
  assert.equal(standalone.threadId, 'job:REACH-319');
  assert.equal(standalone.incidentId, undefined);
  assert.equal(describeContext(model, { type: 'job', id: 'missing' }), null);
  assert.equal(describeContext(model, { type: 'incident', id: 'INC-999' }), null);
});

test('canvas packets accept only known typed references and reject imported facts or malformed data', () => {
  const model = modelAt(createQueryState());
  assert.equal(CANVAS_CONTEXT_MIME, 'application/x-cwai-context');
  assert.equal(parseCanvasContext(model, JSON.stringify(job)).id, 'C-22');
  assert.equal(parseCanvasContext(model, JSON.stringify({ ...incident, version: 1 })).threadId, 'incident:INC-317');
  for (const packet of ['not JSON', 'null', '[]', '{"type":"incident","id":"INC-999"}', '{"type":"job","id":"C-22","title":"Invented finding"}', '{"type":"job","id":{}}', '{"type":"job","id":"C-22","version":2}', 'x'.repeat(2049)]) assert.equal(parseCanvasContext(model, packet), null, packet);
});

test('generic linked-job follow-ups retain the selected job, including otherwise unclassified requests', () => {
  const model = modelAt(createQueryState());
  const context = describeContext(model, job);
  for (const request of ['What is its status?', 'Tell me more.']) {
    assert.deepEqual(resolveConversationRequest(model, request, context), { intent: { intent: 'job', jobId: 'C-22' }, entity: job });
  }
  const scoped = resolveConversationRequest(model, 'Check recent configuration changes.', context);
  assert.deepEqual(scoped.entity, job);
  assert.equal(scoped.intent.intent, 'config');
  assert.equal(scoped.intent.incidentId, 'INC-317');
  assert.equal(scoped.intent.focusJobId, 'C-22');
});

test('an explicit unrelated incident overrides a selected job without leaking its focus into the answer', () => {
  const model = modelAt(createQueryState());
  const context = describeContext(model, job);
  const result = resolveConversationRequest(model, 'Explain INC-CORR-1019.', context);
  assert.deepEqual(result, { intent: { intent: 'incident', incidentId: 'INC-CORR-1019' }, entity: other });
  let store = conversationReducer(createConversationState(), { type: 'OPEN', model, entity: job });
  store = conversationReducer(store, { type: 'SEND', model, request: 'Explain INC-CORR-1019.', ...result });
  assert.equal(store.activeId, 'incident:INC-CORR-1019');
  const thread = store.threads[store.activeId];
  assert.equal(thread.focusJobId, null);
  assert.equal(thread.messages.at(-1).intent.focusJobId, undefined);
  assert.equal(thread.messages.at(-1).snapshot.jobs.some(record => record.id === 'C-22'), false);
});

test('standalone-job scoped actions cannot silently start work against the default West incident', () => {
  const state = createQueryState();
  const model = modelAt(state);
  const context = describeContext(model, { type: 'job', id: 'REACH-319' });
  for (const request of ['Check recent configuration changes.', 'Watch this.', 'Review this.']) {
    assert.deepEqual(resolveConversationRequest(model, request, context), { intent: { intent: 'clarify', reason: 'unsupported-action' }, entity: undefined });
  }
  assert.equal(state.assessment, 'none');
  assert.deepEqual(resolveConversationRequest(model, 'Show jobs.', context), { intent: { intent: 'jobs' }, entity: undefined });
});

test('unknown explicit incidents request clarification instead of falling back to selected work', () => {
  const model = modelAt(createQueryState());
  for (const context of [null, describeContext(model, job), describeContext(model, { type: 'job', id: 'REACH-319' })]) {
    assert.deepEqual(resolveConversationRequest(model, 'Explain INC-99999.', context), { intent: { intent: 'clarify', reason: 'unavailable-incident', scope: 'INC-99999' }, entity: undefined });
  }
});

test('explicit known job IDs override selected work and preserve their canonical thread', () => {
  const model = modelAt(createQueryState());
  for (const context of [null, describeContext(model, other), describeContext(model, { type: 'job', id: 'REACH-319' })]) {
    assert.deepEqual(resolveConversationRequest(model, 'Explain job C-22.', context), { intent: { intent: 'job', jobId: 'C-22' }, entity: job });
    assert.deepEqual(resolveConversationRequest(model, 'Show job C-22.', context), { intent: { intent: 'job', jobId: 'C-22' }, entity: job });
  }
  const context = describeContext(model, job);
  assert.deepEqual(resolveConversationRequest(model, 'Explain REACH-319.', context), { intent: { intent: 'job', jobId: 'REACH-319' }, entity: { type: 'job', id: 'REACH-319' } });
  const result = resolveConversationRequest(model, 'Explain job C-22.', describeContext(model, { type: 'job', id: 'REACH-319' }));
  const store = conversationReducer(createConversationState(), { type: 'SEND', model, request: 'Explain job C-22.', ...result });
  assert.equal(store.activeId, 'incident:INC-317');
  assert.equal(store.threads[store.activeId].focusJobId, 'C-22');
});

test('unknown typed jobs clarify without falling back to selected jobs or starting work', () => {
  const model = modelAt(createQueryState());
  for (const context of [null, describeContext(model, job), describeContext(model, { type: 'job', id: 'REACH-319' })]) {
    for (const request of ['Explain job C-99999.', 'Check configurations for JOB-99999.', 'Explain job UNKNOWN-99999.']) {
      const result = resolveConversationRequest(model, request, context);
      assert.equal(result.intent.intent, 'clarify');
      assert.equal(result.intent.reason, 'unavailable-job');
      assert.equal(result.entity, undefined);
    }
  }
  assert.equal(model.queryBackendState.assessment, 'none');
});

test('linked Jobs requests inherit incident context while unqualified Jobs requests stay global', () => {
  const model = modelAt(createQueryState());
  for (const entity of [incident, other, job]) {
    const context = describeContext(model, entity);
    const incidentId = context.incidentId;
    for (const request of ['Show its linked jobs.', 'Show related jobs.', 'Show jobs for this incident.']) assert.deepEqual(resolveConversationRequest(model, request, context), { intent: { intent: 'jobs', incidentId }, entity: { type: 'incident', id: incidentId } });
    assert.deepEqual(resolveConversationRequest(model, 'Show jobs.', context), { intent: { intent: 'jobs' }, entity: undefined });
  }
  assert.deepEqual(resolveConversationRequest(model, 'Show linked jobs for job C-22.', describeContext(model, other)), { intent: { intent: 'jobs', incidentId: 'INC-317' }, entity: incident });
});

test('a standalone job cannot turn a linked-work request into fleet-wide Jobs', () => {
  const model = modelAt(createQueryState());
  const context = describeContext(model, { type: 'job', id: 'REACH-319' });
  assert.deepEqual(resolveConversationRequest(model, 'Show its linked jobs.', context), { intent: { intent: 'clarify', reason: 'no-linked-incident', scope: 'REACH-319' }, entity: undefined });
  assert.deepEqual(resolveConversationRequest(model, 'Show jobs.', context), { intent: { intent: 'jobs' }, entity: undefined });
});

test('typed standalone jobs keep configuration, watch and review guards instead of inheriting West authority', () => {
  const model = modelAt(createQueryState());
  for (const request of ['Check configuration for job REACH-319.', 'Watch REACH-319.', 'Review job REACH-319.']) assert.deepEqual(resolveConversationRequest(model, request, describeContext(model, job)), { intent: { intent: 'clarify', reason: 'unsupported-action' }, entity: undefined });
  assert.deepEqual(resolveConversationRequest(model, 'Explain job C-22 for INC-CORR-1019.', describeContext(model, job)), { intent: { intent: 'incident', incidentId: 'INC-CORR-1019' }, entity: other });
  assert.equal(model.queryBackendState.assessment, 'none');
});

test('opening context loads recorded work once without inventing an operator conversation', () => {
  const model = modelAt(createQueryState());
  const backend = JSON.stringify(model.queryBackendState);
  let store = conversationReducer(createConversationState(), { type: 'OPEN', model, entity: job });
  const thread = store.threads[store.activeId];
  assert.equal(thread.context.type, 'incident');
  assert.equal(thread.context.id, 'INC-317');
  assert.equal(thread.focusJobId, 'C-22');
  assert.deepEqual(thread.messages.map(message => message.role), ['activity']);
  assert.deepEqual(thread.messages[0].snapshot.jobs.map(record => record.id), ['C-21', 'C-22', 'C-23']);
  store = conversationReducer(store, { type: 'OPEN', model, entity: incident });
  assert.equal(store.threads[store.activeId].messages.length, 1);
  assert.equal(store.threads[store.activeId].focusJobId, null);
  assert.equal(JSON.stringify(model.queryBackendState), backend);
});

test('actual requests append user and assistant turns and preserve earlier snapshots', () => {
  let state = createQueryState();
  let model = modelAt(state);
  let store = conversationReducer(createConversationState(), { type: 'OPEN', model, entity: incident });
  const original = store;
  state = queryReducer(state, { type: 'QUERY', query: 'Check recent configuration changes for INC-317.' });
  model = modelAt(state);
  store = conversationReducer(store, { type: 'SEND', model, request: 'Check recent configuration changes for INC-317.', intent: { intent: 'config', incidentId: 'INC-317' }, entity: incident });
  const messages = store.threads[store.activeId].messages;
  assert.deepEqual(messages.map(message => message.role), ['activity', 'user', 'assistant']);
  assert.equal(messages[1].text, 'Check recent configuration changes for INC-317.');
  assert.equal(messages[2].intent.intent, 'config');
  assert.equal(messages[2].model.queryBackendState.assessment, 'running');
  assert.equal(messages[0].model.jobs.some(record => record.id === 'CFG-402'), false);
  assert.equal(messages[2].model.jobs.some(record => record.id === 'CFG-402'), true);
  model.jobs[0].title = 'Changed after sending';
  assert.notEqual(messages[2].model.jobs[0].title, model.jobs[0].title);
  assert.equal(Object.isFrozen(messages[2].model), true);
  assert.equal(original.threads[original.activeId].messages.length, 1);
  assert.equal(new Set(messages.map(message => message.id)).size, messages.length);
});

test('configuration lookback notices explain retained evidence without leaking into later job answers', () => {
  const firstRequest = 'Check recent configuration changes for INC-317 in the last 30 minutes.';
  let state = queryReducer(createQueryState(), { type: 'QUERY', query: firstRequest });
  let model = modelAt(state);
  const initialJobIds = model.jobs.map(record => record.id);
  let store = conversationReducer(createConversationState(), { type: 'SEND', model, request: firstRequest, ...resolveConversationRequest(model, firstRequest, null) });
  const secondRequest = 'Check recent configuration changes for INC-317 in the last 2 hours.';
  state = queryReducer(state, { type: 'QUERY', query: secondRequest });
  model = modelAt(state);
  store = conversationReducer(store, { type: 'SEND', model, request: secondRequest, ...resolveConversationRequest(model, secondRequest, describeContext(model, incident)) });
  const notice = store.threads[store.activeId].messages.at(-1);
  assert.match(notice.text, /existing configuration assessment covers 30 minutes/i);
  assert.match(notice.text, /requested 2 hours has not been assessed/i);
  assert.deepEqual(notice.model.jobs.map(record => record.id), initialJobIds);
  assert.equal(notice.model.queryBackendState.assessmentWindow, '30');
  const followup = 'Explain job C-22.';
  store = conversationReducer(store, { type: 'SEND', model, request: followup, ...resolveConversationRequest(model, followup, describeContext(model, incident)) });
  assert.equal(store.threads[store.activeId].messages.at(-1).intent.intent, 'job');
  assert.equal(store.threads[store.activeId].messages.at(-1).text, '');
});

test('selecting another explicit incident keeps independent histories and resumes the original', () => {
  const model = modelAt(createQueryState());
  let store = conversationReducer(createConversationState(), { type: 'SEND', model, request: 'Explain INC-317.', intent: { intent: 'incident' }, entity: incident });
  const firstId = store.activeId;
  const firstMessages = store.threads[firstId].messages;
  store = conversationReducer(store, { type: 'SEND', model, request: 'Explain INC-CORR-1019.', intent: { intent: 'incident' }, entity: other });
  assert.notEqual(store.activeId, firstId);
  assert.equal(Object.keys(store.threads).length, 2);
  assert.equal(store.threads[firstId].messages, firstMessages);
  assert.equal(store.threads[store.activeId].messages.some(message => message.text === 'Explain INC-317.'), false);
  store = conversationReducer(store, { type: 'OPEN', model, entity: job });
  assert.equal(store.activeId, firstId);
  assert.equal(store.threads[firstId].messages, firstMessages);
  assert.equal(store.threads[firstId].focusJobId, 'C-22');
});

test('background milestones append once to their existing thread without taking focus', () => {
  let state = createQueryState();
  const originalModel = modelAt(state);
  const empty = createConversationState();
  assert.equal(conversationReducer(empty, { type: 'RECORD', model: originalModel, text: 'Recorded milestone', key: 'a' }), empty);
  let store = conversationReducer(empty, { type: 'OPEN', model: originalModel, entity: incident });
  store = conversationReducer(store, { type: 'OPEN', model: originalModel, entity: other });
  const activeId = store.activeId;
  state = queryReducer(state, { type: 'ADVANCE' });
  const model = modelAt(state);
  const action = { type: 'RECORD', model, incidentId: 'INC-317', text: model.queryBackendState.message, key: 'review-ready' };
  store = conversationReducer(store, action);
  assert.equal(store.activeId, activeId);
  const message = store.threads['incident:INC-317'].messages.at(-1);
  assert.equal(message.kind, 'milestone');
  assert.equal(message.role, 'assistant');
  assert.equal(message.model.queryPhase, 'review');
  const count = store.threads['incident:INC-317'].messages.length;
  assert.equal(conversationReducer(store, action), store);
  assert.equal(store.threads['incident:INC-317'].messages.length, count);
});

test('standalone job records stay with the job and never create an incident', () => {
  const model = modelAt(createQueryState());
  const entity = { type: 'job', id: 'REACH-319' };
  let store = conversationReducer(createConversationState(), { type: 'OPEN', model, entity });
  store = conversationReducer(store, { type: 'RECORD', model, entity, text: 'The time window is still required.', kind: 'action', key: 'window-needed' });
  assert.equal(store.activeId, 'job:REACH-319');
  assert.equal(store.threads[store.activeId].messages.at(-1).kind, 'action');
  const current = getThreadCurrentWork(model, store.threads[store.activeId]);
  assert.equal(current.awaiting, 'you');
  assert.equal(current.incidentId, undefined);
});

test('an explicit record thread can retain a foreground action in its global conversation', () => {
  const model = modelAt(createQueryState());
  let store = conversationReducer(createConversationState(), { type: 'SEND', model, request: 'What needs my review?', intent: { intent: 'attention' } });
  const id = store.activeId;
  store = conversationReducer(store, { type: 'RECORD', model, threadId: id, entity: { type: 'job', id: 'REACH-319' }, text: 'Window selected; archived-source access remains unavailable.', kind: 'action', key: 'metro-window' });
  assert.equal(store.activeId, id);
  assert.equal(store.threads[id].messages.at(-1).kind, 'action');
  assert.equal(store.threads['job:REACH-319'], undefined);
  assert.equal(conversationReducer(store, { type: 'RECORD', model, threadId: 'missing', text: 'Unavailable target' }), store);
});

test('new conversation retains history, select resumes it, and reset clears the local store', () => {
  const model = modelAt(createQueryState());
  let store = conversationReducer(createConversationState(), { type: 'SEND', model, request: 'What needs my review?', intent: { intent: 'attention' } });
  const id = store.activeId;
  assert.match(id, /^conversation:/);
  assert.equal(store.threads[id].context, null);
  assert.deepEqual(store.threads[id].messages.map(message => message.role), ['user', 'assistant']);
  store = conversationReducer(store, { type: 'NEW' });
  assert.equal(store.activeId, null);
  assert.ok(store.threads[id]);
  store = conversationReducer(store, { type: 'SELECT', id });
  assert.equal(store.activeId, id);
  assert.equal(conversationReducer(store, { type: 'SELECT', id: 'missing' }), store);
  assert.deepEqual(conversationReducer(store, { type: 'RESET' }), createConversationState());
});

test('current work reflects live approval/execution/verification without rewriting history or closing incidents', () => {
  let state = createQueryState();
  let model = modelAt(state);
  const store = conversationReducer(createConversationState(), { type: 'OPEN', model, entity: incident });
  const thread = store.threads[store.activeId];
  assert.equal(getThreadCurrentWork(model, thread).state, 'running');
  state = queryReducer(state, { type: 'ADVANCE' });
  model = modelAt(state);
  assert.equal(getThreadCurrentWork(model, thread).awaiting, 'you');
  state = queryReducer(state, { type: 'AUTHORIZE' });
  model = modelAt(state);
  assert.equal(getThreadCurrentWork(model, thread).title, 'Checking prerequisites');
  state = queryReducer(state, { type: 'ADVANCE' });
  model = modelAt(state);
  assert.equal(getThreadCurrentWork(model, thread).title, 'Remediating');
  state = queryReducer(state, { type: 'ADVANCE' });
  model = modelAt(state);
  const current = getThreadCurrentWork(model, thread);
  assert.equal(current.title, 'Verifying');
  assert.equal(current.incidentOpen, true);
  assert.notEqual(current.state, 'completed');
  assert.equal(thread.messages[0].model.queryPhase, 'monitoring');
});

test('unavailable context never falls back to a different incident or imports a request', () => {
  const model = modelAt(createQueryState());
  const store = createConversationState();
  for (const type of ['OPEN', 'SEND', 'RECORD']) {
    assert.equal(conversationReducer(store, { type, model, entity: { type: 'incident', id: 'INC-999' }, request: 'Explain the unavailable incident.', text: 'An unknown event.' }), store);
  }
  assert.equal(conversationReducer(store, { type: 'SEND', model, request: ' ' }), store);
  const unavailable = getThreadCurrentWork(model, { context: { type: 'job', id: 'missing' } });
  assert.equal(unavailable.current, false);
  assert.equal(unavailable.state, 'waiting');
});

test('interrupted incident visibility qualifies current work while preserving retained history', () => {
  const model = modelAt(createQueryState());
  const store = conversationReducer(createConversationState(), { type: 'OPEN', model, entity: incident });
  const thread = store.threads[store.activeId];
  const interrupted = structuredClone(model);
  interrupted.incidents.find(record => record.id === 'INC-317').current = false;
  const current = getThreadCurrentWork(interrupted, thread);
  assert.equal(current.current, false);
  assert.equal(current.state, 'waiting');
  assert.match(current.title, /interrupted/);
  assert.equal(thread.messages[0].model.incidents.find(record => record.id === 'INC-317').current, true);
});
