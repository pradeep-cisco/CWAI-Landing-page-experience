import test from 'node:test';
import assert from 'node:assert/strict';
import { createQueryUtilityState, normalizeQueryUtility, utilityOptions, buildUtilityRequest } from '../src/features/query-home/query-utilities.js';
import { createQueryState, queryReducer, buildQuerySnapshot } from '../src/features/query-home/query-home-model.js';
import { describeContext, conversationReducer, createConversationState } from '../src/features/query-home/conversation-model.js';

const modelFor = (state = createQueryState()) => ({ ...buildQuerySnapshot(state), queryBackendState: state });
const utility = (mode, topic, fields = {}) => ({ ...createQueryUtilityState(mode), topic, ...fields });
const incident = { type: 'incident', id: 'INC-317' };
const other = { type: 'incident', id: 'INC-CORR-1019' };
const job = { type: 'job', id: 'C-22' };

test('utility modes have valid defaults and persistence normalization rejects invalid or missing choices', () => {
  assert.deepEqual(Object.keys(utilityOptions), ['understand', 'check', 'follow']);
  for (const mode of Object.keys(utilityOptions)) {
    const value = createQueryUtilityState(mode);
    assert.equal(value.mode, mode);
    assert.equal(value.topic, utilityOptions[mode][0].id);
    assert.deepEqual(normalizeQueryUtility(value), value);
  }
  const value = createQueryUtilityState();
  for (const invalid of [null, [], {}, { ...value, mode: 'unknown' }, { ...value, topic: 'watch' }, { ...value, window: '60' }, { ...value, duration: 'forever' }, { ...value, watchRule: 'anything' }, { ...value, window: undefined }]) assert.equal(normalizeQueryUtility(invalid), null);
});

test('all utility choices prepare work without changing records, phase, authority or watch state', () => {
  const model = modelFor();
  const before = JSON.stringify(model);
  const context = describeContext(model, incident);
  for (const [mode, topics] of Object.entries(utilityOptions)) for (const topic of topics) buildUtilityRequest(model, utility(mode, topic.id), context);
  assert.equal(JSON.stringify(model), before);
  assert.equal(model.queryBackendState.watch, null);
  assert.equal(model.queryBackendState.assessment, 'none');
  assert.equal(model.queryBackendState.phase, 'monitoring');
});

test('selected utilities require recorded scope rather than silently defaulting to West', () => {
  const model = modelFor();
  for (const context of [null, { type: 'incident', id: 'INC-MISSING' }, { type: 'job', id: 'JOB-99999' }]) {
    const result = buildUtilityRequest(model, utility('check', 'configuration'), context);
    assert.equal(result.intent.intent, 'clarify');
    assert.equal(result.backendAction, undefined);
  }
  const invalid = buildUtilityRequest(model, utility('check', 'configuration', { window: '60' }), describeContext(model, incident));
  assert.equal(invalid.intent.intent, 'clarify');
  assert.equal(invalid.backendAction, undefined);
});

test('typed wording is preserved while explicit recorded identifiers override selected context', () => {
  const model = modelFor();
  const draft = '  Please show the evidence for job C-22.\nKeep the assessment limits visible.  ';
  const result = buildUtilityRequest(model, utility('understand', 'evidence'), describeContext(model, other), draft);
  assert.equal(result.request, draft);
  assert.deepEqual(result.entity, job);
  assert.equal(result.intent.jobId, 'C-22');
  assert.equal(result.intent.utility.topic, 'evidence');
  assert.equal(result.backendAction, undefined);
  const missing = buildUtilityRequest(model, utility('check', 'configuration'), describeContext(model, incident), 'Check job C-99999.');
  assert.equal(missing.intent.reason, 'unavailable-job');
  assert.equal(missing.backendAction, undefined);
});

test('named routers and device groups cannot silently expand structured query scope', () => {
  const model = modelFor();
  for (const draft of ['Check capacity for XR-NORTH-9999.', 'Check capacity in North.']) {
    const result = buildUtilityRequest(model, utility('check', 'capacity'), describeContext(model, incident), draft);
    assert.equal(result.intent.reason, 'scope');
    assert.equal(result.backendAction, undefined);
  }
  assert.notEqual(buildUtilityRequest(model, utility('check', 'capacity'), describeContext(model, incident), 'Check West capacity for XR-WEST-0129.').intent.intent, 'clarify');
});

test('summary, evidence, blockers and progress inspect selected records without starting work', () => {
  const model = modelFor();
  for (const [mode, topic] of [['understand', 'summary'], ['understand', 'evidence'], ['understand', 'blockers'], ['follow', 'progress']]) {
    for (const entity of [incident, job]) {
      const result = buildUtilityRequest(model, utility(mode, topic), describeContext(model, entity));
      assert.equal(result.intent.intent, entity.type);
      assert.equal(result.intent.utility.topic, topic);
      assert.deepEqual(result.entity, entity);
      assert.equal(result.backendAction, undefined);
    }
  }
});

test('configuration utility starts only the explicit incident comparison and reuses its exact recorded window', () => {
  let state = createQueryState();
  let model = modelFor(state);
  const first = buildUtilityRequest(model, utility('check', 'configuration'), describeContext(model, incident));
  assert.equal(first.intent.intent, 'config');
  assert.equal(first.backendAction.incidentId, 'INC-317');
  assert.equal(state.assessment, 'none');
  state = queryReducer(state, first.backendAction);
  assert.equal(state.assessment, 'running');
  model = modelFor(state);
  const initialJobIds = model.jobs.map(record => record.id);
  const next = buildUtilityRequest(model, utility('check', 'configuration', { window: '120' }), describeContext(model, incident));
  state = queryReducer(state, next.backendAction);
  model = modelFor(state);
  assert.equal(state.assessmentWindow, '30');
  assert.match(state.message, /requested 2 hours has not been assessed/);
  assert.deepEqual(model.jobs.map(record => record.id), initialJobIds);
  const conversations = conversationReducer(createConversationState(), { type: 'SEND', model, request: next.request, intent: next.intent, entity: next.entity });
  assert.match(conversations.threads[conversations.activeId].messages.at(-1).text, /requested 2 hours has not been assessed/);
  assert.equal(state.phase, 'monitoring');
});

test('configuration from a member job names its incident boundary and rejects unrelated or stale scopes', () => {
  const model = modelFor();
  const linked = buildUtilityRequest(model, utility('check', 'configuration'), describeContext(model, job));
  assert.equal(linked.backendAction.incidentId, 'INC-317');
  assert.match(linked.notice, /incident scope/);
  assert.match(linked.notice, /C-22/);
  for (const entity of [other, { type: 'job', id: 'REACH-319' }]) assert.equal(buildUtilityRequest(model, utility('check', 'configuration'), describeContext(model, entity)).backendAction, undefined);
  for (const modified of [{ ...model, sourceState: 'interrupted' }, { ...model, permissions: { ...model.permissions, startReadOnly: false } }]) assert.equal(buildUtilityRequest(modified, utility('check', 'configuration'), describeContext(modified, incident)).backendAction, undefined);
});

test('capacity utility reuses exact recorded checks and never claims the selected lookback was newly covered', () => {
  const model = modelFor();
  const result = buildUtilityRequest(model, utility('check', 'capacity', { window: '120' }), describeContext(model, incident));
  assert.deepEqual(result.intent.jobIds, ['C-21', 'C-22', 'C-23']);
  assert.equal(result.intent.requestedWindow, '120');
  assert.equal(result.intent.windowCoverage, 'unconfirmed');
  assert.ok(result.intent.recordedWindows.includes('08:00–08:05 UTC'));
  assert.match(result.notice, /2 hours has not been newly assessed/);
  assert.equal(result.backendAction, undefined);
  const focused = buildUtilityRequest(model, utility('check', 'capacity'), describeContext(model, job));
  assert.deepEqual(focused.intent.jobIds, ['C-22']);
  assert.deepEqual(focused.intent.recordedWindows, []);
});

test('reachability reuses its real blocked job without granting archive access or creating an incident', () => {
  const model = modelFor();
  const result = buildUtilityRequest(model, utility('check', 'reachability'), describeContext(model, { type: 'job', id: 'REACH-319' }));
  assert.deepEqual(result.intent.jobIds, ['REACH-319']);
  assert.equal(result.intent.windowCoverage, 'unconfirmed');
  assert.equal(result.backendAction, undefined);
  assert.equal(model.jobs.find(record => record.id === 'REACH-319').status, 'Needs input');
  assert.equal(model.queryBackendState.metroNeedsScope, true);
  assert.equal(buildUtilityRequest(model, utility('check', 'reachability'), describeContext(model, incident)).intent.reason, 'no-recorded-check');
});

test('watch utility only returns a bounded read-only action, with decision and duration applied once on Send', () => {
  const state = createQueryState();
  const model = modelFor(state);
  const result = buildUtilityRequest(model, utility('follow', 'watch', { watchRule: 'decision', duration: '30' }), describeContext(model, incident));
  assert.equal(state.watch, null);
  assert.deepEqual(result.backendAction, { type: 'START_WATCH', incidentId: 'INC-317', rule: 'decision', duration: '30' });
  const next = queryReducer(state, result.backendAction);
  assert.equal(next.watch.rule, 'decision');
  assert.equal(next.watch.expiresAt - next.watch.startedAt, 30);
  assert.equal(next.phase, 'monitoring');
  assert.equal(buildQuerySnapshot(next).jobs.filter(record => record.incidentId === 'INC-317').some(record => record.operation || record.approval), false);
  const existing = buildUtilityRequest(modelFor(next), utility('follow', 'watch', { watchRule: 'findings', duration: '120' }), describeContext(modelFor(next), incident));
  assert.equal(existing.backendAction, undefined);
  assert.match(existing.notice, /condition and expiry remain unchanged/);
});

test('watch utility rejects unsupported scopes and legacy text still prepares watch setup without starting it', () => {
  const model = modelFor();
  for (const entity of [other, { type: 'job', id: 'REACH-319' }]) assert.equal(buildUtilityRequest(model, utility('follow', 'watch'), describeContext(model, entity)).intent.reason, 'unsupported-action');
  const legacy = buildUtilityRequest(model, null, describeContext(model, incident), 'Keep watching INC-317 for 2 hours.');
  assert.equal(legacy.intent.intent, 'watch');
  assert.equal(legacy.backendAction, undefined);
  assert.equal(model.queryBackendState.watch, null);
});

test('custom user wording retains immutable utility and scope metadata in the conversation history', () => {
  const model = modelFor();
  const value = utility('check', 'capacity', { window: '120' });
  const request = buildUtilityRequest(model, value, describeContext(model, incident), 'Please take a look.');
  const store = conversationReducer(createConversationState(), { type: 'SEND', model, ...request });
  const message = store.threads[store.activeId].messages.find(record => record.role === 'user');
  assert.equal(message.text, 'Please take a look.');
  assert.equal(message.intent.utility.mode, 'check');
  assert.equal(message.intent.utility.topic, 'capacity');
  assert.equal(message.intent.utility.window, '120');
  assert.equal(message.intent.incidentId, 'INC-317');
  value.window = '30';
  request.intent.utility.topic = 'reachability';
  assert.equal(message.intent.utility.window, '120');
  assert.equal(message.intent.utility.topic, 'capacity');
});

test('contradictory explicit assessment windows clarify without changing the draft or starting work', () => {
  const model = modelFor();
  for (const [window, draft] of [['30', '  Check configuration for INC-317 in the last 2 hours.  '], ['120', 'Check capacity in the past thirty minutes.']]) {
    const result = buildUtilityRequest(model, utility('check', 'configuration', { window }), describeContext(model, incident), draft);
    assert.equal(result.request, draft);
    assert.equal(result.intent.reason, 'utility-window-conflict');
    assert.match(result.notice, /30 minutes/);
    assert.match(result.notice, /2 hours/);
    assert.equal(result.backendAction, undefined);
    assert.equal(result.intent.utility.window, window);
  }
  const matched = buildUtilityRequest(model, utility('check', 'configuration', { window: '120' }), describeContext(model, incident), 'Check configuration in the past 120 minutes.');
  assert.equal(matched.backendAction.type, 'QUERY');
  assert.equal(model.queryBackendState.assessment, 'none');
});

test('contradictory explicit watch durations clarify without starting or changing a watch', () => {
  const model = modelFor();
  for (const [duration, draft] of [['30', 'Watch INC-317 for 2 hours.'], ['120', 'Keep watching INC-317 for thirty minutes.']]) {
    const result = buildUtilityRequest(model, utility('follow', 'watch', { duration }), describeContext(model, incident), draft);
    assert.equal(result.request, draft);
    assert.equal(result.intent.reason, 'utility-window-conflict');
    assert.match(result.notice, /30 minutes/);
    assert.match(result.notice, /2 hours/);
    assert.equal(result.backendAction, undefined);
  }
  assert.equal(model.queryBackendState.watch, null);
  const state = queryReducer(createQueryState(), { type: 'START_WATCH', duration: '30' });
  const before = JSON.stringify(state.watch);
  const existing = buildUtilityRequest(modelFor(state), utility('follow', 'watch', { duration: '30' }), describeContext(modelFor(state), incident), 'Monitor INC-317 for 2 hours.');
  assert.equal(existing.intent.reason, 'utility-window-conflict');
  assert.equal(existing.backendAction, undefined);
  assert.equal(JSON.stringify(state.watch), before);
});

test('unsupported explicit periods clarify while unrelated duration mentions do not override utility controls', () => {
  const model = modelFor();
  for (const [value, draft] of [[utility('check', 'capacity'), 'Check capacity in the last 45 minutes.'], [utility('follow', 'watch'), 'Watch INC-317 for 60 minutes.'], [utility('check', 'configuration'), 'Check configuration in the last 1 day.']]) {
    const result = buildUtilityRequest(model, value, describeContext(model, incident), draft);
    assert.equal(result.intent.reason, 'assessment-window');
    assert.equal(result.backendAction, undefined);
  }
  const check = buildUtilityRequest(model, utility('check', 'configuration'), describeContext(model, incident), 'The outage lasted 2 hours. Check the current configuration.');
  assert.equal(check.backendAction.type, 'QUERY');
  const watch = buildUtilityRequest(model, utility('follow', 'watch', { duration: '30' }), describeContext(model, incident), 'The customer has waited for 2 hours. Notify me when a decision is ready.');
  assert.equal(watch.backendAction.type, 'START_WATCH');
  assert.equal(watch.backendAction.duration, '30');
});

test('known scope survives time clarification and opens its incident history instead of fleet-wide work', () => {
  const model = modelFor();
  const request = 'Check configuration for INC-317 in the last 2 hours.';
  const result = buildUtilityRequest(model, utility('check', 'configuration'), describeContext(model, incident), request);
  assert.equal(result.intent.reason, 'utility-window-conflict');
  assert.equal(result.intent.incidentId, 'INC-317');
  assert.deepEqual(result.entity, incident);
  assert.equal(result.backendAction, undefined);
  assert.equal(result.request, request);
  const store = conversationReducer(createConversationState(), { type: 'SEND', model, ...result, text: result.notice });
  assert.equal(store.activeId, 'incident:INC-317');
  assert.equal(store.threads[store.activeId].messages.at(-1).snapshot.jobs.length, 3);
  const explicit = buildUtilityRequest(model, utility('check', 'configuration'), describeContext(model, other), request);
  assert.deepEqual(explicit.entity, incident);
  const focused = buildUtilityRequest(model, utility('check', 'capacity'), describeContext(model, job), 'Check this job in the last 2 hours.');
  assert.deepEqual(focused.entity, job);
  assert.equal(focused.intent.jobId, 'C-22');
  assert.equal(focused.intent.incidentId, 'INC-317');
});

test('unknown explicit scope takes precedence over time conflicts and never inherits the selected incident', () => {
  const model = modelFor();
  for (const [draft, reason] of [['Check configuration for INC-99999 in the last 2 hours.', 'unavailable-incident'], ['Check job C-99999 in the last 2 hours.', 'unavailable-job']]) {
    const result = buildUtilityRequest(model, utility('check', 'configuration'), describeContext(model, incident), draft);
    assert.equal(result.intent.reason, reason);
    assert.equal(result.entity, undefined);
    assert.equal(result.intent.incidentId, undefined);
    assert.equal(result.intent.jobId, undefined);
    assert.equal(result.backendAction, undefined);
  }
});

test('other structured validation failures retain known incident and job context without starting work', () => {
  const model = modelFor();
  const cases = [
    [model, utility('check', 'configuration', { window: '60' }), incident, 'utility-options'],
    [model, utility('check', 'reachability'), incident, 'no-recorded-check'],
    [{ ...model, sourceState: 'interrupted' }, utility('check', 'configuration'), incident, 'stale-context'],
    [{ ...model, permissions: { ...model.permissions, startReadOnly: false } }, utility('check', 'configuration'), incident, 'read-only-permission'],
    [model, utility('follow', 'watch'), { type: 'job', id: 'REACH-319' }, 'unsupported-action'],
  ];
  for (const [snapshot, value, entity, reason] of cases) {
    const result = buildUtilityRequest(snapshot, value, describeContext(snapshot, entity));
    assert.equal(result.intent.reason, reason);
    assert.deepEqual(result.entity, entity);
    assert.equal(result.intent[entity.type === 'job' ? 'jobId' : 'incidentId'], entity.id);
    assert.equal(result.backendAction, undefined);
  }
});
