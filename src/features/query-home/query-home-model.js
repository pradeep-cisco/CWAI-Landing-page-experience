/** Option 5 uses local, deterministic presentation records. It never calls CNC. */
import { getAgentCentricSnapshot } from '../agent-centric/agent-centric-model.js';
import { buildScaleSnapshot, summarizeJobs, NETWORK_DOMAINS } from '../agent-centric/agent-scale-model.js';
import { buildIncidentSnapshot } from '../agent-centric/incident-thread-model.js';
import { getIncidentOverview, getIncidentDetail } from '../agent-centric/incident-overview-model.js';

const INCIDENT = 'INC-317';
const PHASES = new Set(['monitoring', 'review', 'approved', 'executing', 'verifying']);
const ASSESSMENTS = new Set(['none', 'running', 'paused', 'complete']);
const AUTHORITY = 'AUTH-INC-317-R41-v1';
const minute = value => Number.isFinite(value) ? Math.max(0, value) : 485;
export const queryTime = value => `${String(Math.floor(minute(value) / 60) % 24).padStart(2, '0')}:${String(minute(value) % 60).padStart(2, '0')}`;
const windowAt = value => `${queryTime(value - 5)}–${queryTime(value)} UTC`;
const assessmentWindowLabel = value => value === '120' ? '2 hours' : '30 minutes';
const assessmentWindow = value => {
  const request = String(value || '');
  if (/\b(?:last|past)\s+(?:(?:2|two)\s*(?:hours?|hrs?|h)|120\s*(?:minutes?|mins?|m))\b/i.test(request)) return '120';
  if (/\b(?:last|past)\s+(?:30|thirty)\s*(?:minutes?|mins?|m)\b/i.test(request)) return '30';
  if (/\b(?:last|past)\s+\d+\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b/i.test(request)) return 'unsupported';
  return undefined;
};

export function createQueryState() {
  return { phase: 'monitoring', assessment: 'none', assessmentWindow: '30', assessmentRequestedAt: null, metroNeedsScope: true, metroWindow: '30', watch: null, clock: 485, message: '', held: false };
}

/** Interpret supported sample requests. Interpretation never grants change authority. */
export function resolveQuery(query, selectedIncidentId) {
  const value = String(query || '').trim();
  const explicit = value.match(/\bINC-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/i)?.[0].toUpperCase();
  const incidentId = explicit || selectedIncidentId || INCIDENT;
  if (!value) return { intent: 'clarify' };
  if (/\b(jobs?|work\s*groups?|task\s*groups?)\b/i.test(value) && !/\b(why|cause|explain)\b/i.test(value)) return { intent: 'jobs', ...(explicit ? { incidentId: explicit } : {}) };
  if (/\b(need(?:s)? me|needs? (?:my|your) (?:input|attention|review)|attention|pending (?:action|decision)|what should i do)\b/i.test(value)) return { intent: 'attention' };
  const otherScope = NETWORK_DOMAINS.find(group => !['west', 'core'].includes(group.id) && new RegExp(`\\b${group.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(value));
  const namedDevice = value.match(/\bXR-[A-Z0-9-]+\b/i)?.[0].toUpperCase();
  if (otherScope || (namedDevice && !['XR-WEST-0129', 'XR-WEST-0130', 'XR-CORE-0201'].includes(namedDevice))) return { intent: 'clarify', reason: 'scope', scope: otherScope?.name || namedDevice };
  const scopedAction = /\b(watch|monitor|notify|config(?:uration)?|drift|recent changes|changed|review|approv(?:e|al)|authori[sz]e|fix|remediat(?:e|ion)|proceed)\b/i.test(value);
  if (incidentId !== INCIDENT && scopedAction) return { intent: 'clarify', incidentId, reason: 'unsupported-action' };
  if (/\b(watch|monitor|keep watching|notify|keep an eye)\b/i.test(value)) return { intent: 'watch', incidentId };
  if (/\b(config(?:uration)?|drift|recent changes|changed)\b/i.test(value)) {
    const requestedWindow = assessmentWindow(value);
    if (requestedWindow === 'unsupported') return { intent: 'clarify', reason: 'assessment-window', incidentId };
    return { intent: 'config', incidentId, ...(requestedWindow ? { assessmentWindow: requestedWindow } : {}), ...(/\b(what did|what have|findings?|results?|found|status|progress)\b/i.test(value) ? { inspectOnly: true } : {}) };
  }
  if (/\b(review|approv(?:e|al)|authori[sz]e|fix|remediat(?:e|ion)|proceed)\b/i.test(value)) return { intent: 'review', incidentId };
  if (explicit || /\b(west|core|capacity|incident|happened|explain|understand|investigat(?:e|ion)|why|status|progress)\b/i.test(value)) return { intent: 'incident', incidentId };
  return { intent: 'clarify', ...(selectedIncidentId ? { incidentId: selectedIncidentId } : {}) };
}

function reconcileExpiry(state) {
  if (!state.watch || state.watch.status === 'expired' || state.clock < state.watch.expiresAt) return state;
  return { ...state, watch: { ...state.watch, status: 'expired', consecutive: 0, notice: 'This watch has expired. The incident remains open.' } };
}

function reconcileMilestone(previous, next) {
  const state = reconcileExpiry(next), watch = state.watch;
  if (!watch || !['findings', 'decision'].includes(watch.rule) || ['paused', 'expired'].includes(watch.status)) return state;
  const decision = previous.phase !== 'review' && state.phase === 'review';
  const verification = previous.phase !== 'verifying' && state.phase === 'verifying';
  const assessment = previous.assessment !== 'complete' && state.assessment === 'complete';
  const notice = decision ? 'New decision: R-41 version 1 is ready for scoped review.' : watch.rule === 'decision' ? null : verification ? 'New finding: V-51 met the utilization criterion. Routing verification remains open.' : assessment ? 'New finding: a configuration difference is recorded; causal contribution remains unconfirmed.' : null;
  return notice ? { ...state, watch: { ...watch, notice, lastNotification: { kind: decision ? 'decision' : 'finding', time: state.clock, text: notice } } } : state;
}

function startAssessment(state, requestedWindow) {
  const selectedWindow = requestedWindow === '120' ? '120' : requestedWindow === '30' ? '30' : state.assessment === 'none' ? '30' : state.assessmentWindow;
  if (state.assessment !== 'none') return { ...state, message: selectedWindow !== state.assessmentWindow
    ? `The existing configuration assessment covers ${assessmentWindowLabel(state.assessmentWindow)}. The requested ${assessmentWindowLabel(selectedWindow)} has not been assessed; the existing checks remain unchanged.`
    : `The existing ${assessmentWindowLabel(state.assessmentWindow)} configuration assessment is linked below.` };
  return { ...state, assessment: 'running', assessmentWindow: selectedWindow, assessmentRequestedAt: state.clock, message: `Two read-only checks cover the last ${assessmentWindowLabel(selectedWindow)} and are linked to INC-317. No production change is authorized.` };
}

/** Only explicit user actions and replayed source milestones change this sample state. */
export function queryReducer(input, action = {}) {
  const state = { ...createQueryState(), ...input };
  if (action.type === 'RESET') return createQueryState();
  if (action.type === 'QUERY') {
    const result = resolveQuery(action.query, action.incidentId);
    if (result.incidentId && result.incidentId !== INCIDENT && ['config', 'watch', 'review'].includes(result.intent)) return { ...state, message: 'Open this incident’s linked jobs to inspect the recorded scope and next step.' };
    if (result.intent === 'config') return result.inspectOnly && state.assessment === 'none' ? { ...state, message: 'No configuration assessment is linked yet. Start a read-only comparison to gather those findings.' } : startAssessment(state, result.assessmentWindow);
    if (result.intent === 'watch') return { ...state, message: 'Choose what should trigger a notification before starting this read-only watch.' };
    if (result.intent === 'review') return { ...state, message: state.phase === 'review' ? 'Review the exact proposal and scope before authorizing a change.' : 'The incident’s current work is shown below. No new change authority is granted by this request.' };
    return { ...state, message: result.intent === 'clarify' ? 'Which incident or task would you like to work on?' : '' };
  }
  if (action.type === 'ASSESS') {
    const requestedWindow = action.window ?? action.assessmentWindow;
    if (requestedWindow !== undefined && !['30', '120'].includes(String(requestedWindow))) return { ...state, message: 'Choose a 30-minute or 2-hour configuration assessment window.' };
    return startAssessment(state, requestedWindow === undefined ? undefined : String(requestedWindow));
  }
  if (action.type === 'TOGGLE_ASSESSMENT') {
    if (!['running', 'paused'].includes(state.assessment)) return state;
    const assessment = state.assessment === 'running' ? 'paused' : 'running';
    return { ...state, assessment, message: assessment === 'paused' ? 'Only the two additional checks are paused. Existing incident work continues.' : 'The two additional checks have resumed.' };
  }
  if (action.type === 'ADVANCE') {
    const assessment = state.assessment === 'running' ? 'complete' : state.assessment;
    if (state.phase === 'monitoring') return reconcileMilestone(state, { ...state, phase: 'review', assessment, clock: Math.max(state.clock + 5, 491), message: 'Capacity checks are complete. A bounded change is ready for review.' });
    if (state.phase === 'approved') { const clock = Math.max(state.clock + 1, 494); return reconcileMilestone(state, { ...state, phase: 'executing', assessment, clock, executionStartedAt: clock, message: 'OP-317 is executing the authorized scope. Recovery is not yet verified.' }); }
    if (state.phase === 'executing') { const operationCompletedAt = state.clock + 1, verificationObservedAt = operationCompletedAt + 5; return reconcileMilestone(state, { ...state, phase: 'verifying', assessment, clock: verificationObservedAt, operationCompletedAt, verificationObservedAt, message: 'The controller operation completed. Utilization passed its criterion; routing verification remains open.' }); }
    if (assessment !== state.assessment) return reconcileMilestone(state, { ...state, assessment, clock: state.clock + 5, message: 'A configuration difference was found. Its contribution to the incident remains unconfirmed.' });
    return state;
  }
  if (action.type === 'AUTHORIZE') {
    if (state.phase !== 'review' || state.held) return state;
    const clock = Math.max(state.clock, 492);
    return { ...state, phase: 'approved', clock, approvedAt: clock, message: 'R-41 version 1 is authorized for its exact target. No controller operation has been issued.' };
  }
  if (action.type === 'HOLD') {
    if (state.phase !== 'review') return state;
    return { ...state, held: true, message: 'R-41 is held and remains unissued. Read-only checks continue.' };
  }
  if (action.type === 'METRO_SCOPE') {
    if (!['30', '120'].includes(String(action.value))) return state;
    return { ...state, metroWindow: String(action.value), metroNeedsScope: false, message: `Metro East window set to the last ${String(action.value) === '120' ? '2 hours' : '30 minutes'}. The agent still needs archived-source access before resuming; no access or change authority is granted.` };
  }
  if (action.type === 'START_WATCH') {
    if (action.incidentId !== undefined && action.incidentId !== INCIDENT) return { ...state, message: 'Choose the recorded INC-317 scope before starting this watch.' };
    if (action.rule !== undefined && !['worsening', 'findings', 'decision'].includes(action.rule)) return { ...state, message: 'Choose a supported watch condition.' };
    if (action.duration !== undefined && !['30', '120'].includes(String(action.duration))) return { ...state, message: 'Choose a 30-minute or 2-hour watch.' };
    if (state.watch && state.watch.status !== 'expired') return { ...state, message: 'The existing watch is shown below.' };
    const baseline = state.phase === 'verifying' ? 68 : 92;
    const rule = action.rule || 'worsening';
    const duration = action.duration === undefined ? 120 : Number(action.duration);
    return { ...state, watch: { id: 'W-08', incidentId: INCIDENT, status: 'watching', rule, baseline, baselineWindow: baseline === 68 ? windowAt(state.verificationObservedAt ?? 500) : '08:00–08:05 UTC', threshold: baseline + 5, startedAt: state.clock, expiresAt: state.clock + duration, lastWindow: null, lastValue: null, consecutive: 0, sampleIndex: 0, notice: rule === 'decision' ? 'Awaiting a newly recorded decision. No production-change authority is granted.' : 'Awaiting fresh observations. The baseline is a recorded comparison window.' }, message: `A ${duration === 30 ? '30-minute' : 'two-hour'} read-only watch is linked to this incident.` };
  }
  if (action.type === 'TOGGLE_WATCH') {
    if (!state.watch || state.watch.status === 'expired') return state;
    const paused = state.watch.status !== 'paused';
    return reconcileExpiry({ ...state, watch: { ...state.watch, status: paused ? 'paused' : 'watching', consecutive: 0, notice: paused ? 'Only this watch is paused. The incident and its jobs continue.' : 'Resumed. Awaiting a fresh observation.' } });
  }
  if (action.type === 'WATCH_EVENT') {
    if (!state.watch || ['paused', 'expired'].includes(state.watch.status)) return state;
    if (action.event === 'expire') return reconcileExpiry({ ...state, clock: Math.max(state.clock, state.watch.expiresAt) });
    const clock = state.clock + 5;
    if (clock >= state.watch.expiresAt) return reconcileExpiry({ ...state, clock });
    if (action.event === 'gap') return { ...state, clock, watch: { ...state.watch, status: 'degraded', consecutive: 0, notice: `No fresh observation is available. Last successful window: ${state.watch.lastWindow || state.watch.baselineWindow}.` } };
    if (action.event !== 'observe') return state;
    const watch = state.watch;
    const value = watch.baseline + [4, 6, 6][Math.min(watch.sampleIndex, 2)];
    const consecutive = value >= watch.threshold ? watch.consecutive + 1 : 0;
    const notice = watch.rule === 'worsening' && consecutive >= 2 ? `Sustained worsening: two consecutive five-minute means reached at least ${watch.threshold}%.` : watch.rule === 'findings' ? 'Fresh observation received. No new finding or decision is recorded.' : watch.rule === 'decision' ? 'Fresh observation received. No new decision is recorded.' : 'Fresh observation received. The notification condition is not yet met.';
    return { ...state, clock, watch: { ...watch, status: 'watching', sampleIndex: watch.sampleIndex + 1, lastWindow: windowAt(clock), lastValue: value, consecutive, notice } };
  }
  return state;
}

function assessmentJobs(model, state) {
  if (state.assessment === 'none') return [];
  const complete = state.assessment === 'complete', paused = state.assessment === 'paused';
  const lookback = state.assessmentWindow === '120' ? '120' : '30';
  const requestedAt = Number.isFinite(state.assessmentRequestedAt) ? state.assessmentRequestedAt : state.clock;
  const period = `${queryTime(requestedAt - Number(lookback))}–${queryTime(requestedAt)} UTC`;
  const declaredWindow = `${assessmentWindowLabel(lookback)} · ${period}`;
  const base = { incidentId: INCIDENT, issueId: 'ISSUE-INC-317', current: true, domainId: 'west', domainName: 'West', deviceId: 'XR-WEST-0129', deviceIds: ['XR-WEST-0129'], scope: 'West · XR-WEST-0129 · SR policy WAN-WEST-PRIMARY', priority: 0, canReview: false, authority: 'Existing read-only assessment authority', evidence: [], observations: [], inputJobIds: [], stageId: 'assessment', assessmentWindow: lookback, assessmentPeriod: period };
  return [
    { ...base, id: 'CFG-402', taskId: 'configuration-checks', groupId: 'configuration-checks', capabilityId: 'assess', agentId: 'cdd', title: 'Compare current and approved configuration', status: complete ? 'Assessment complete' : paused ? 'Waiting · paused' : 'Assessing', tone: complete ? 'positive' : paused ? 'inactive' : 'info', checkpoint: complete ? 'A configuration difference is recorded. Causal contribution remains unconfirmed.' : paused ? 'Paused by the operator. Existing capacity work continues.' : 'Comparing current observations, approved intent and authorized change records.', finding: complete ? 'A configuration difference is recorded; it is not established as the incident cause.' : 'The read-only comparison has not established a finding.', source: 'CFG-402 · current and approved policy observations · authorized change records', nextStep: complete ? 'Retain the observed difference while further causal assessment remains open.' : 'Complete the read-only comparison.' },
    { ...base, id: 'DNT-403', taskId: 'investigations', groupId: 'investigations', capabilityId: 'investigate', agentId: 'troubleshooter', title: 'Assess configuration contribution', inputJobIds: ['CFG-402'], status: complete ? 'Assessment complete' : 'Waiting', tone: complete ? 'positive' : 'inactive', checkpoint: complete ? 'The available comparison does not establish that the configuration difference caused this incident.' : paused ? 'Paused with CFG-402. Existing incident work continues.' : 'Waiting for CFG-402 configuration comparison.', finding: complete ? 'Causal contribution is unconfirmed.' : 'No causal conclusion is available.', source: 'DNT-403 · CFG-402 comparison · scoped incident evidence', nextStep: complete ? 'Retain the uncertainty; do not treat association as root cause.' : 'Wait for the explicit prerequisite comparison.' },
  ].map(job => ({ ...job, agent: model.agents[job.agentId].name, agentVersion: model.agents[job.agentId].version, icon: model.agents[job.agentId].icon, checkpoint: `${job.checkpoint} Change-record lookback: ${declaredWindow}.`, source: `${job.source} · change-record lookback ${declaredWindow}`, detail: `${job.checkpoint} The declared change-record lookback is ${declaredWindow}.`, landingFinding: job.finding }));
}

/** Reuse all Option 4 fleet and incident records; only Option 5 state is transformed. */
export function buildQuerySnapshot(input = createQueryState()) {
  const state = { ...createQueryState(), ...input };
  const phase = PHASES.has(state.phase) ? state.phase : 'monitoring';
  if (!ASSESSMENTS.has(state.assessment)) state.assessment = 'none';
  const experience = phase === 'monitoring' ? 'monitoring' : phase === 'verifying' ? 'verification' : 'review';
  const model = buildIncidentSnapshot(buildScaleSnapshot(getAgentCentricSnapshot(2, 'main')), experience);
  model.queryPhase = phase;
  model.queryHeld = state.held === true;
  model.observedAt = `${queryTime(state.clock)}:00 UTC`;
  model.lastConfirmedAt = model.observedAt;
  const change = model.jobs.find(job => job.id === 'R-41');
  if (change && (state.held || ['approved', 'executing'].includes(phase))) {
    const held = state.held && phase === 'review';
    const executing = phase === 'executing';
    const checkpoint = held ? 'The operator held this change. No controller operation has been issued.' : executing ? 'OP-317 is executing the authorized preferred-path change. Completion and recovery remain unconfirmed.' : 'AUTH-INC-317-R41-v1 is effective. No controller operation has been issued.';
    Object.assign(change, { status: held ? 'Held' : executing ? 'Remediating' : 'Checking prerequisites', canReview: false, tone: held ? 'inactive' : 'info', checkpoint, finding: checkpoint, landingFinding: checkpoint, detail: checkpoint, nextStep: held ? 'Keep R-41 unissued until a new reviewed decision.' : executing ? 'Wait for the controller completion record before verification.' : 'Recheck the approved scope and prerequisites before issuing an operation.', proposal: { ...change.proposal, reviewable: false } });
    if (!held) {
      change.authority = `${AUTHORITY} · effective recorded delegated grant`;
      change.approval = { id: AUTHORITY, state: 'effective', proposalId: change.proposal.id, proposalVersion: 1, targets: [...change.proposal.targets], source: `${AUTHORITY} · explicit delegated approval`, current: true };
      model.actions.push({ id: 'plan-authorized', job: change.id, jobId: change.id, incidentId: INCIDENT, title: 'Bounded path change authorized', record: AUTHORITY, source: AUTHORITY, time: `${queryTime(state.approvedAt ?? 492)}:00 UTC`, current: true });
      if (executing) change.operation = { id: 'OP-317', state: 'running', source: 'OP-317 controller acknowledgement', proposalId: change.proposal.id, proposalVersion: 1, authorityId: AUTHORITY, targets: [...change.proposal.targets], current: true };
    }
    model.decisions = model.decisions.filter(decision => (decision.jobId || decision.job) !== 'R-41');
    model.assignedDecisions = model.assignedDecisions.filter(decision => (decision.jobId || decision.job) !== 'R-41');
    model.proposal = change.proposal;
  }
  const metro = model.jobs.find(job => job.id === 'REACH-319');
  if (metro) {
    const window = state.metroWindow === '120' ? '2 hours' : '30 minutes';
    Object.assign(metro, state.metroNeedsScope ? {
      status: 'Needs input', tone: 'warning', checkpoint: 'Choose a time window. Archived-source access is also still required.', finding: 'The investigation needs a time window and archived-source access.',
      detail: 'Choosing a time window supplies the requested scope only. Existing read-only authority does not supply missing access to the archived source.',
      nextStep: 'Choose the assessment period. The agent retains the investigation and must establish and recheck archived-source access before collecting those events.',
      waitReason: 'Time-window clarification and archived-source access are pending.',
    } : {
      status: 'Waiting for source access', tone: 'inactive', checkpoint: `The last ${window} is selected. Archived-source access must be established before the investigation resumes.`, finding: 'The window is selected; archived-event observations remain unavailable.',
      detail: 'Selecting the assessment window granted no source access or production authority. The original archived-source prerequisite remains unresolved.',
      nextStep: 'The agent retains this job and follows up on the archived-source prerequisite. Recheck access before gathering the selected events.',
      waitReason: 'Archived event-source access is still required.',
    });
    metro.landingFinding = metro.finding;
    const metroIssue = model.issues.find(record => record.id === metro.issueId);
    if (metroIssue) Object.assign(metroIssue, { summary: metro.checkpoint, state: metro.status, current: metro.current });
  }
  const extra = assessmentJobs(model, state);
  model.jobs.push(...extra);
  const incident = model.incidents.find(record => record.id === INCIDENT);
  incident.jobIds = [...incident.jobIds, ...extra.map(job => job.id)];
  if (state.held && phase === 'review') incident.stage = 'Change held';
  if (phase === 'approved') incident.stage = 'Approval effective · not issued';
  if (phase === 'executing') incident.stage = 'Controller operation running';
  const issue = model.issues.find(record => record.id === 'ISSUE-INC-317');
  if (issue) issue.jobIds = [...new Set([...(issue.jobIds || []), ...extra.map(job => job.id)])];
  if (phase === 'verifying') {
    // A watch may have advanced sample time before the change. Keep the measured
    // post-change window after actual completion and fixed as later samples arrive.
    const times = {
      '08:12:00 UTC': `${queryTime(state.approvedAt ?? 492)}:00 UTC`,
      '08:14:00 UTC': `${queryTime(state.operationCompletedAt ?? 495)}:00 UTC`,
      '08:20:00 UTC': `${queryTime(state.verificationObservedAt ?? 500)}:00 UTC`,
      '08:15–08:20 UTC': windowAt(state.verificationObservedAt ?? 500),
    };
    const retime = value => typeof value === 'string' ? value.replace(/08:12:00 UTC|08:14:00 UTC|08:20:00 UTC|08:15–08:20 UTC/g, match => times[match])
      : Array.isArray(value) ? value.map(retime) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, retime(entry)])) : value;
    model.jobs = model.jobs.map(job => job.incidentId === INCIDENT ? retime(job) : job);
    model.actions = model.actions.map(record => record.incidentId === INCIDENT ? retime(record) : record);
    model.criteria = retime(model.criteria);
  }
  model.scaleSummary = { ...summarizeJobs(model.jobs), issues: model.issues.length, decisions: model.decisions.length };
  model.history = model.jobs.filter(job => ['Verified', 'Assessment complete', 'Complete', 'Concluded'].includes(job.status));
  return model;
}

/** Optional checks retain their own waiting state without replacing the main
 * incident lifecycle. Every contributing job and its exact status remains here. */
export function getQueryIncidentDetail(model, incidentId) {
  const detail = getIncidentDetail(model, incidentId);
  if (!detail || incidentId !== INCIDENT || !detail.current) return detail;
  const phase = model.queryPhase;
  const states = {
    monitoring: { state: 'running', stateLabel: 'Investigating', displayStateLabel: 'Investigating', tone: 'info', now: 'Agents are checking alternate-path headroom and Core ingress.', outcome: { title: 'Checking alternate-path capacity', state: 'running', detail: '' } },
    approved: { state: 'running', stateLabel: 'Checking prerequisites', displayStateLabel: 'Checking prerequisites', tone: 'info', now: 'Approval is effective. The agent is checking prerequisites; no controller operation has been issued.', outcome: { title: 'Approved · not issued', state: 'running', detail: '' } },
    executing: { state: 'running', stateLabel: 'Remediating', displayStateLabel: 'Remediating', tone: 'info', now: 'OP-317 is executing the authorized preferred-path change. Completion and recovery remain unconfirmed.', outcome: { title: 'Authorized change executing', state: 'running', detail: '' } },
    verifying: { state: 'running', stateLabel: 'Verifying recovery', displayStateLabel: 'Verifying', tone: 'info', now: 'Utilization passed its criterion. Agents are checking routing stability and the declared change boundary.', outcome: { title: 'Utilization criterion met', state: 'completed', detail: 'Other required verification remains open.' } },
  };
  if (phase === 'review' && model.queryHeld) return { ...detail, state: 'waiting', stateLabel: 'Change held', displayStateLabel: 'Change held', tone: 'warning', now: 'R-41 is held and remains unissued. Independent read-only work continues.', outcome: { title: 'Change on hold', state: 'waiting', detail: 'No controller operation issued.' } };
  return { ...detail, ...(states[phase] || {}) };
}

export const getQueryIncidents = model => getIncidentOverview(model).map(incident => {
  if (incident.id !== INCIDENT) return incident;
  const detail = getQueryIncidentDetail(model, incident.id);
  return { ...incident, state: detail.state, stateLabel: detail.stateLabel, displayStateLabel: detail.displayStateLabel, tone: detail.tone };
});
