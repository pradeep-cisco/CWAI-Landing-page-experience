import test from 'node:test';
import assert from 'node:assert/strict';
import { createQueryState, queryReducer, buildQuerySnapshot, getQueryIncidents, getQueryIncidentDetail, resolveQuery } from '../src/features/query-home/query-home-model.js';
import { getIncidentDetail } from '../src/features/agent-centric/incident-overview-model.js';
import { getWorkGroups } from '../src/features/agent-centric/agent-job-groups.js';

const reduce = (state, type, fields = {}) => queryReducer(state, { type, ...fields });
const caseJobs = model => model.jobs.filter(job => job.incidentId === 'INC-317');
const find = (model, id) => model.jobs.find(job => job.id === id);

test('query entry reuses the Option 4 fleet, task categories and explicit incidents', () => {
  const model = buildQuerySnapshot();
  assert.equal(model.network.deviceCount, 13523);
  assert.equal(model.network.domains.length, 8);
  assert.ok(model.jobs.length > 150);
  assert.equal(getWorkGroups(model.jobs, model.issues).allGroups.length, 8);
  assert.ok(getQueryIncidents(model).length > 3);
  assert.deepEqual(caseJobs(model).map(job => job.id), ['C-21', 'C-22', 'C-23']);
  assert.equal(find(model, 'REACH-319').status, 'Needs input');
  assert.equal(getIncidentDetail(model, 'INC-317').metric, null);
});

test('queries distinguish work discovery, clarification, monitoring and scoped review', () => {
  assert.equal(resolveQuery('Show all task groups').intent, 'jobs');
  assert.equal(resolveQuery('What needs me?').intent, 'attention');
  assert.equal(resolveQuery('Keep watching INC-317 for two hours').intent, 'watch');
  assert.equal(resolveQuery('Check recent changes').intent, 'config');
  assert.deepEqual(resolveQuery('Explain this', 'INC-317'), { intent: 'incident', incidentId: 'INC-317' });
  assert.deepEqual(resolveQuery('Why INC-999?'), { intent: 'incident', incidentId: 'INC-999' });
  assert.equal(resolveQuery('Proceed with the fix').intent, 'review');
  assert.equal(resolveQuery('hello').intent, 'clarify');
  assert.equal(resolveQuery('').intent, 'clarify');
  const state = reduce(createQueryState(), 'QUERY', { query: 'Fix it' });
  assert.equal(state.phase, 'monitoring');
  assert.equal(find(buildQuerySnapshot(state), 'R-41'), undefined);
});

test('configuration follow-ups reuse exactly two explicitly linked read-only jobs', () => {
  let state = reduce(createQueryState(), 'QUERY', { query: 'Check recent configuration changes' });
  const original = JSON.stringify(state);
  let model = buildQuerySnapshot(state);
  assert.equal(JSON.stringify(state), original);
  assert.equal(caseJobs(model).length, 5);
  assert.equal(find(model, 'CFG-402').status, 'Assessing');
  assert.deepEqual(find(model, 'DNT-403').inputJobIds, ['CFG-402']);
  assert.ok(model.incidents.find(incident => incident.id === 'INC-317').jobIds.includes('CFG-402'));
  state = reduce(state, 'QUERY', { query: 'What did the configuration checks find?' });
  assert.equal(caseJobs(buildQuerySnapshot(state)).length, 5);
  state = reduce(state, 'TOGGLE_ASSESSMENT');
  model = buildQuerySnapshot(state);
  assert.equal(state.assessment, 'paused');
  assert.match(find(model, 'CFG-402').status, /paused/);
  assert.equal(find(model, 'C-22').status, 'Analyzing capacity');
  state = reduce(state, 'ADVANCE');
  assert.equal(state.phase, 'review');
  assert.equal(state.assessment, 'paused');
  state = reduce(state, 'TOGGLE_ASSESSMENT');
  state = reduce(state, 'ADVANCE');
  assert.equal(state.phase, 'review');
  assert.equal(state.assessment, 'complete');
  assert.match(find(buildQuerySnapshot(state), 'DNT-403').finding, /unconfirmed/);
  assert.equal(caseJobs(buildQuerySnapshot(state)).filter(job => job.id === 'CFG-402').length, 1);
});

test('approval, controller execution and verification retain separate records and claims', () => {
  let state = createQueryState();
  assert.equal(reduce(state, 'AUTHORIZE').phase, 'monitoring');
  state = reduce(state, 'ADVANCE');
  let model = buildQuerySnapshot(state);
  assert.equal(state.phase, 'review');
  assert.equal(find(model, 'R-41').canReview, true);
  assert.equal(model.decisions.some(decision => decision.jobId === 'R-41'), true);
  state = reduce(state, 'AUTHORIZE');
  model = buildQuerySnapshot(state);
  assert.equal(state.phase, 'approved');
  assert.equal(find(model, 'R-41').approval.id, 'AUTH-INC-317-R41-v1');
  assert.equal(find(model, 'R-41').operation, undefined);
  assert.equal(find(model, 'R-41').canReview, false);
  assert.equal(find(model, 'R-41').proposal.reviewable, false);
  assert.equal(model.decisions.some(decision => decision.jobId === 'R-41'), false);
  assert.equal(model.proposal.reviewable, false);
  assert.equal(getIncidentDetail(model, 'INC-317').metric, null);
  assert.equal(model.actions.some(record => record.operationId === 'OP-317'), false);
  state = reduce(state, 'ADVANCE');
  model = buildQuerySnapshot(state);
  assert.equal(state.phase, 'executing');
  assert.equal(find(model, 'R-41').operation.state, 'running');
  assert.equal(find(model, 'V-51'), undefined);
  assert.notEqual(getIncidentDetail(model, 'INC-317').progress[1].state, 'completed');
  state = reduce(state, 'ADVANCE');
  model = buildQuerySnapshot(state);
  assert.equal(find(model, 'R-41').operation.state, 'completed');
  assert.equal(find(model, 'V-51').resultMetrics.after, 68);
  assert.equal(find(model, 'V-52').status, 'Verifying');
  assert.equal(model.incidents.find(incident => incident.id === 'INC-317').resolution, null);
  assert.notEqual(getIncidentDetail(model, 'INC-317').state, 'completed');
  assert.equal(reduce(state, 'ADVANCE').phase, 'verifying');
});

test('holding the proposal never issues an operation or allows replay to bypass review', () => {
  const review = reduce(createQueryState(), 'ADVANCE');
  const held = reduce(review, 'HOLD');
  assert.equal(held.held, true);
  assert.equal(reduce(held, 'AUTHORIZE').phase, 'review');
  assert.equal(reduce(held, 'ADVANCE').phase, 'review');
  const model = buildQuerySnapshot(held);
  assert.equal(find(model, 'R-41').status, 'Held');
  assert.equal(find(model, 'R-41').operation, undefined);
  assert.equal(model.decisions.some(decision => decision.jobId === 'R-41'), false);
});

test('clarification changes only the independent Metro East assessment', () => {
  const state = reduce(createQueryState(), 'METRO_SCOPE', { value: '120' });
  const model = buildQuerySnapshot(state);
  assert.equal(state.metroNeedsScope, false);
  assert.equal(find(model, 'REACH-319').status, 'Waiting for source access');
  assert.match(find(model, 'REACH-319').checkpoint, /2 hours/);
  assert.match(find(model, 'REACH-319').nextStep, /archived-source prerequisite/);
  assert.match(find(model, 'REACH-319').source, /missing source-access/);
  assert.equal(model.issues.find(issue => issue.id === 'reachability').summary, find(model, 'REACH-319').checkpoint);
  assert.equal(state.phase, 'monitoring');
  assert.equal(model.incidents.some(incident => incident.id === 'INC-426'), false);
  assert.equal(reduce(createQueryState(), 'METRO_SCOPE', { value: 'forever' }).metroNeedsScope, true);
});

test('watches have explicit scope, historical baseline, fresh observations and sustained conditions', () => {
  let state = reduce(createQueryState(), 'START_WATCH', { rule: 'worsening' });
  assert.equal(state.watch.incidentId, 'INC-317');
  assert.equal(state.watch.expiresAt - state.watch.startedAt, 120);
  assert.equal(state.watch.baseline, 92);
  assert.equal(state.watch.threshold, 97);
  assert.equal(state.watch.lastValue, null);
  assert.match(state.watch.notice, /Awaiting fresh/);
  assert.deepEqual(reduce(state, 'START_WATCH').watch, state.watch);
  state = reduce(state, 'WATCH_EVENT', { event: 'observe' });
  assert.equal(state.watch.lastValue, 96);
  assert.equal(state.watch.consecutive, 0);
  state = reduce(state, 'WATCH_EVENT', { event: 'observe' });
  assert.equal(state.watch.consecutive, 1);
  assert.doesNotMatch(state.watch.notice, /Sustained worsening/);
  state = reduce(state, 'WATCH_EVENT', { event: 'observe' });
  assert.equal(state.watch.consecutive, 2);
  assert.match(state.watch.notice, /Sustained worsening/);
  const baseline = { ...createQueryState(), phase: 'verifying', clock: 500 };
  const recoveryWatch = reduce(baseline, 'START_WATCH');
  assert.equal(recoveryWatch.watch.baseline, 68);
  assert.equal(recoveryWatch.watch.threshold, 73);
  assert.equal(recoveryWatch.watch.baselineWindow, '08:15–08:20 UTC');
});

test('watch pause, loss and expiry never pause jobs or imply incident closure', () => {
  let state = reduce(createQueryState(), 'START_WATCH');
  state = reduce(state, 'WATCH_EVENT', { event: 'gap' });
  assert.equal(state.watch.status, 'degraded');
  assert.match(state.watch.notice, /08:00–08:05 UTC/);
  state = reduce(state, 'TOGGLE_WATCH');
  const paused = state;
  assert.equal(state.watch.status, 'paused');
  assert.deepEqual(reduce(state, 'WATCH_EVENT', { event: 'observe' }), paused);
  assert.equal(find(buildQuerySnapshot(state), 'C-22').status, 'Analyzing capacity');
  state = reduce(state, 'TOGGLE_WATCH');
  state = reduce(state, 'WATCH_EVENT', { event: 'observe' });
  assert.equal(state.watch.status, 'watching');
  state = reduce(state, 'WATCH_EVENT', { event: 'expire' });
  assert.equal(state.watch.status, 'expired');
  assert.equal(buildQuerySnapshot(state).incidents.find(incident => incident.id === 'INC-317').resolution, null);
});

test('unsupported scope and unknown events cannot create work, authorize or execute', () => {
  const initial = createQueryState();
  const other = reduce(initial, 'QUERY', { query: 'Check configuration on INC-999' });
  assert.equal(other.assessment, 'none');
  assert.equal(other.phase, 'monitoring');
  assert.deepEqual(reduce(initial, 'UNSUPPORTED'), initial);
  assert.deepEqual(reduce(reduce(initial, 'ADVANCE'), 'RESET'), initial);
});

test('unsupported group and device queries clarify rather than defaulting to West', () => {
  for (const query of ['Check North configuration', 'Explain Metro East', 'Monitor XR-R12', 'Check configuration on INC-999']) {
    assert.equal(resolveQuery(query, 'INC-317').intent, 'clarify');
    const state = reduce(createQueryState(), 'QUERY', { query, incidentId: 'INC-317' });
    assert.equal(state.assessment, 'none');
    assert.equal(state.phase, 'monitoring');
  }
  assert.equal(resolveQuery('Explain West–Core').incidentId, 'INC-317');
  assert.equal(resolveQuery('Check the configuration of XR-WEST-0129').intent, 'config');
});

test('a request for findings never silently starts a configuration assessment', () => {
  const request = 'What did the configuration checks find?';
  assert.equal(resolveQuery(request).inspectOnly, true);
  const state = reduce(createQueryState(), 'QUERY', { query: request });
  assert.equal(state.assessment, 'none');
  assert.match(state.message, /No configuration assessment/);
  assert.equal(caseJobs(buildQuerySnapshot(state)).length, 3);
  const running = reduce(createQueryState(), 'ASSESS');
  assert.equal(reduce(running, 'QUERY', { query: request }).assessment, 'running');
});

test('optional waiting checks cannot conceal the main incident lifecycle', () => {
  for (const [phase, label] of [['monitoring', 'Investigating'], ['approved', 'Checking prerequisites'], ['executing', 'Remediating'], ['verifying', 'Verifying recovery']]) {
    const model = buildQuerySnapshot({ ...createQueryState(), phase, assessment: 'running' });
    const detail = getQueryIncidentDetail(model, 'INC-317');
    assert.equal(detail.stateLabel, label);
    assert.equal(detail.jobs.find(job => job.id === 'DNT-403').status, 'Waiting');
    assert.ok(detail.jobs.some(job => job.id === 'CFG-402'));
    assert.equal(getQueryIncidents(model).find(incident => incident.id === 'INC-317').stateLabel, label);
  }
});

test('watch time before execution cannot put verification observations before the change', () => {
  let state = reduce(createQueryState(), 'START_WATCH');
  for (let index = 0; index < 9; index++) state = reduce(state, 'WATCH_EVENT', { event: 'observe' });
  assert.equal(state.clock, 530);
  state = reduce(state, 'ADVANCE');
  state = reduce(state, 'AUTHORIZE');
  state = reduce(state, 'ADVANCE');
  const executingAt = state.clock;
  state = reduce(state, 'ADVANCE');
  assert.ok(state.operationCompletedAt > executingAt);
  assert.equal(state.verificationObservedAt - state.operationCompletedAt, 5);
  const model = buildQuerySnapshot(state);
  const measured = find(model, 'V-51').resultMetrics;
  assert.equal(measured.afterWindow, '08:57–09:02 UTC');
  assert.match(find(model, 'R-41').operation.source, /08:57:00 UTC/);
  const retainedWindow = measured.afterWindow;
  state = reduce(state, 'WATCH_EVENT', { event: 'observe' });
  assert.equal(find(buildQuerySnapshot(state), 'V-51').resultMetrics.afterWindow, retainedWindow);
  state = reduce(state, 'WATCH_EVENT', { event: 'expire' });
  state = reduce(state, 'START_WATCH');
  assert.equal(state.watch.baseline, 68);
  assert.equal(state.watch.baselineWindow, retainedWindow);
});

test('a findings watch surfaces only recorded decisions and new results', () => {
  let state = reduce(createQueryState(), 'START_WATCH', { rule: 'findings' });
  state = reduce(state, 'ADVANCE');
  assert.equal(state.watch.lastNotification.kind, 'decision');
  assert.match(state.watch.notice, /R-41 version 1/);
  state = reduce(state, 'AUTHORIZE');
  state = reduce(state, 'ADVANCE');
  state = reduce(state, 'ADVANCE');
  assert.equal(state.watch.lastNotification.kind, 'finding');
  assert.match(state.watch.notice, /V-51/);
  assert.equal(state.phase, 'verifying');
});

test('bounded watches validate rule, duration and explicit incident without acquiring change authority', () => {
  const initial = createQueryState();
  for (const fields of [{ duration: '60' }, { duration: 'forever' }, { rule: 'anything' }, { incidentId: 'INC-CORR-1019' }]) {
    const state = reduce(initial, 'START_WATCH', fields);
    assert.equal(state.watch, null);
    assert.equal(state.phase, 'monitoring');
  }
  let state = reduce(initial, 'START_WATCH', { duration: '30', rule: 'decision', incidentId: 'INC-317' });
  assert.equal(state.watch.expiresAt - state.watch.startedAt, 30);
  for (let index = 0; index < 6; index++) state = reduce(state, 'WATCH_EVENT', { event: 'observe' });
  assert.equal(state.watch.status, 'expired');
  assert.equal(state.phase, 'monitoring');
  assert.equal(buildQuerySnapshot(state).incidents.find(incident => incident.id === 'INC-317').resolution, null);
});

test('a decision watch notifies only when a new review decision is recorded', () => {
  let state = reduce(createQueryState(), 'START_WATCH', { rule: 'decision' });
  state = reduce(state, 'WATCH_EVENT', { event: 'observe' });
  assert.equal(state.watch.lastNotification, undefined);
  assert.match(state.watch.notice, /No new decision/);
  state = reduce(state, 'ADVANCE');
  assert.equal(state.watch.lastNotification.kind, 'decision');
  assert.match(state.watch.notice, /R-41 version 1/);
  const notification = state.watch.lastNotification;
  state = reduce(state, 'AUTHORIZE');
  state = reduce(state, 'ADVANCE');
  state = reduce(state, 'ADVANCE');
  assert.deepEqual(state.watch.lastNotification, notification);
  assert.equal(state.phase, 'verifying');
});

test('a prepared configuration request records its exact lookback only when submitted', () => {
  const initial = createQueryState();
  const intent = resolveQuery('Check configuration changes for INC-317 in the last 2 hours');
  assert.equal(intent.assessmentWindow, '120');
  assert.equal(initial.assessment, 'none', 'Interpreting a suggested draft starts no work');
  const state = reduce(initial, 'QUERY', { query: 'Check configuration changes for INC-317 in the last 2 hours' });
  assert.equal(state.assessmentWindow, '120');
  assert.equal(state.assessmentRequestedAt, 485);
  const model = buildQuerySnapshot(state);
  for (const id of ['CFG-402', 'DNT-403']) {
    const job = find(model, id);
    assert.equal(job.assessmentWindow, '120');
    assert.equal(job.assessmentPeriod, '06:05–08:05 UTC');
    assert.match(job.source, /2 hours · 06:05–08:05 UTC/);
    assert.match(job.checkpoint, /Change-record lookback: 2 hours/);
    assert.match(job.detail, /declared change-record lookback/);
    assert.equal(job.canReview, false);
    assert.equal(job.authority, 'Existing read-only assessment authority');
  }
  assert.equal(state.phase, 'monitoring');
  assert.equal(find(model, 'R-41'), undefined);
});

test('a different requested lookback cannot silently rewrite or duplicate existing evidence', () => {
  let state = reduce(createQueryState(), 'ASSESS', { window: '120' });
  const original = buildQuerySnapshot(state).jobs.filter(job => ['CFG-402', 'DNT-403'].includes(job.id));
  state = reduce(state, 'ADVANCE');
  const result = reduce(state, 'QUERY', { query: 'Check configuration changes for INC-317 in the last 30 minutes' });
  assert.equal(result.assessmentWindow, '120');
  assert.equal(result.assessmentRequestedAt, 485);
  assert.equal(result.assessment, 'complete');
  assert.match(result.message, /covers 2 hours/);
  assert.match(result.message, /30 minutes has not been assessed/);
  const jobs = buildQuerySnapshot(result).jobs.filter(job => ['CFG-402', 'DNT-403'].includes(job.id));
  assert.equal(jobs.length, 2);
  for (const job of jobs) assert.equal(job.assessmentPeriod, original.find(item => item.id === job.id).assessmentPeriod);
  const inspected = reduce(result, 'QUERY', { query: 'What did the configuration checks find?' });
  assert.equal(inspected.assessmentWindow, '120');
  assert.match(inspected.message, /existing 2 hours configuration assessment/);
});

test('findings-only and unsupported lookbacks do not start or authorize checks', () => {
  for (const request of ['What did configuration checks find in the last 2 hours?', 'Check configuration changes in the last 6 hours']) {
    const state = reduce(createQueryState(), 'QUERY', { query: request });
    assert.equal(state.assessment, 'none');
    assert.equal(state.phase, 'monitoring');
    assert.equal(caseJobs(buildQuerySnapshot(state)).length, 3);
  }
  assert.equal(resolveQuery('Check configuration changes in the last 6 hours').reason, 'assessment-window');
  const state = reduce(createQueryState(), 'ASSESS', { window: 'forever' });
  assert.equal(state.assessment, 'none');
  assert.match(state.message, /30-minute or 2-hour/);
});


test('explicit incident Jobs requests keep their incident scope without starting work', () => {
  const state = createQueryState();
  assert.deepEqual(resolveQuery('Show jobs for INC-CORR-1019.', 'INC-317'), { intent: 'jobs', incidentId: 'INC-CORR-1019' });
  assert.deepEqual(resolveQuery('Show jobs.'), { intent: 'jobs' });
  assert.equal(resolveQuery('Why are jobs waiting for INC-317?').intent, 'incident');
  assert.deepEqual(queryReducer(state, { type: 'QUERY', query: 'Show jobs for INC-CORR-1019.' }), state);
});
