import { describeContext, resolveConversationRequest } from './conversation-model.js';
import { getQueryIncidentDetail } from './query-home-model.js';
import { getTaskId } from '../agent-centric/agent-job-tasks.js';

export const utilityOptions = Object.freeze({
  understand: Object.freeze([{ id: 'summary', label: 'Summary' }, { id: 'evidence', label: 'Evidence' }, { id: 'blockers', label: 'Blockers' }].map(Object.freeze)),
  check: Object.freeze([{ id: 'configuration', label: 'Configuration' }, { id: 'capacity', label: 'Capacity' }, { id: 'reachability', label: 'Reachability' }].map(Object.freeze)),
  follow: Object.freeze([{ id: 'progress', label: 'Progress' }, { id: 'watch', label: 'Watch' }].map(Object.freeze)),
});
const windows = new Set(['30', '120']);
const rules = new Set(['worsening', 'findings', 'decision']);
const periodLabel = value => value === '120' ? '2 hours' : '30 minutes';
const ruleLabel = value => ({ worsening: 'conditions worsen', findings: 'a new finding or decision is recorded', decision: 'a decision is ready' })[value];
const timeAmount = '(\\d+|thirty|two)\\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d)\\b';

function explicitPeriod(request, watch = false) {
  const pattern = watch ? `\\b(?:watch(?:ing)?|monitor(?:ing)?|notify|keep\\s+an?\\s+eye)\\b[\\s\\S]*?\\bfor\\s+${timeAmount}` : `\\b(?:last|past)\\s+${timeAmount}`;
  const match = request.match(new RegExp(pattern, 'i'));
  if (!match) return null;
  const amount = ({ thirty: 30, two: 2 })[match[1].toLowerCase()] || Number(match[1]);
  const unit = match[2].toLowerCase();
  const minutes = amount * (/^(h|hour|hr)/.test(unit) ? 60 : /^(d|day)/.test(unit) ? 1440 : 1);
  return { value: String(minutes), label: `${match[1]} ${match[2]}` };
}

export function createQueryUtilityState(mode = 'understand') {
  const selected = Object.hasOwn(utilityOptions, mode) ? mode : 'understand';
  return { mode: selected, topic: utilityOptions[selected][0].id, window: '30', watchRule: 'worsening', duration: '120' };
}

export function normalizeQueryUtility(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(utilityOptions, value.mode)) return null;
  if (!utilityOptions[value.mode].some(option => option.id === value.topic) || !windows.has(value.window) || !windows.has(value.duration) || !rules.has(value.watchRule)) return null;
  return Object.fromEntries(['mode', 'topic', 'window', 'watchRule', 'duration'].map(key => [key, value[key]]));
}

function resolveScope(model, context, request) {
  const incidentId = request.match(/\bINC-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/i)?.[0]?.toUpperCase();
  if (incidentId) return { context: describeContext(model, { type: 'incident', id: incidentId }), reason: 'unavailable-incident', scope: incidentId };
  const prefixes = new Set((model.jobs || []).map(job => job.id.split('-')[0]));
  const jobId = [...request.matchAll(/\b[A-Z][A-Z0-9]*-\d+(?:-[A-Z0-9]+)*\b/gi)].map(match => match[0].toUpperCase()).find(id => prefixes.has(id.split('-')[0]) || new RegExp(`\\bjob\\s+${id}\\b`, 'i').test(request));
  if (jobId) return { context: describeContext(model, { type: 'job', id: jobId }), reason: 'unavailable-job', scope: jobId };
  return { context: describeContext(model, context), reason: context ? context.type === 'job' ? 'unavailable-job' : 'unavailable-incident' : 'utility-scope', scope: context?.id };
}

function recordedWindows(jobs) {
  return [...new Set(jobs.flatMap(job => [job.assessmentPeriod, ...((job.source || '').match(/\b\d{2}:\d{2}(?::\d{2})?\s*[–-]\s*\d{2}:\d{2}(?::\d{2})?\s*UTC\b/g) || []), ...(job.observations || []).map(observation => observation.time)].filter(Boolean)))];
}

function requestFor(utility, context) {
  const scope = context?.id || 'the selected work';
  if (utility.mode === 'understand') return ({ summary: `Summarize ${scope}.`, evidence: `Show the recorded evidence for ${scope}.`, blockers: `What is blocking ${scope}?` })[utility.topic];
  if (utility.mode === 'check') return `Check ${utility.topic} for ${scope} in the last ${periodLabel(utility.window)}.`;
  return utility.topic === 'progress' ? `Show the current progress of ${scope}.` : `Watch ${scope} for ${periodLabel(utility.duration)} and notify me when ${ruleLabel(utility.watchRule)}.`;
}

/** Prepare a scoped request only. The caller executes backendAction once, on Send. */
export function buildUtilityRequest(model, selection, context, draft = '') {
  const typed = typeof draft === 'string' && draft.trim() ? draft : '';
  if (!selection) return { request: typed, ...resolveConversationRequest(model, typed, context) };
  const utility = normalizeQueryUtility(selection);
  let selected = null;
  const fail = (reason, notice, scope, request = typed || 'Inspect the selected work.') => ({ request, intent: { intent: 'clarify', reason, ...(scope ? { scope } : {}), ...(selected?.type === 'job' ? { jobId: selected.id } : {}), ...(selected?.incidentId ? { incidentId: selected.incidentId } : {}), ...(utility ? { utility } : {}) }, entity: selected ? { type: selected.type, id: selected.id } : undefined, notice });
  if (!model || !Array.isArray(model.jobs) || !Array.isArray(model.incidents)) return fail('utility-scope', 'Choose an available incident or job.');
  const resolved = resolveScope(model, context, typed);
  selected = resolved.context;
  if (!selected) return fail(resolved.reason, resolved.reason === 'utility-scope' ? 'Choose an incident or job to set the scope.' : `${resolved.scope} is not available in the recorded work.`, resolved.scope);
  if (!utility) return fail('utility-options', 'Choose a supported question, time window and watch condition.');
  const period = utility.mode === 'check' ? explicitPeriod(typed) : utility.mode === 'follow' && utility.topic === 'watch' ? explicitPeriod(typed, true) : null;
  if (period) {
    const selectedWindow = utility.mode === 'check' ? utility.window : utility.duration;
    if (!windows.has(period.value)) return fail('assessment-window', `The draft requests ${period.label}. Choose a supported 30-minute or 2-hour ${utility.mode === 'check' ? 'assessment window' : 'watch duration'}.`);
    if (period.value !== selectedWindow) return fail('utility-window-conflict', `The draft requests ${periodLabel(period.value)}, while the selected ${utility.mode === 'check' ? 'assessment window' : 'watch duration'} is ${periodLabel(selectedWindow)}. Make them match before sending.`);
  }
  const request = typed || requestFor(utility, selected);
  const entity = { type: selected.type, id: selected.id };
  const incidentId = selected.incidentId;
  const intent = { intent: selected.type === 'job' ? 'job' : 'incident', ...(selected.type === 'job' ? { jobId: selected.id } : {}), ...(incidentId ? { incidentId } : {}), utility };
  const jobs = selected.type === 'job' ? model.jobs.filter(job => job.id === selected.id) : getQueryIncidentDetail(model, selected.id)?.jobs || [];
  const namedDevices = (typed.match(/\bXR-[A-Z0-9-]+\b/gi) || []).map(id => id.toUpperCase());
  const scopedDevices = new Set(jobs.flatMap(job => [job.deviceId, ...(job.deviceIds || []), ...((job.scope || '').match(/\bXR-[A-Z0-9-]+\b/gi) || [])]).filter(Boolean).map(id => id.toUpperCase()));
  if (namedDevices.some(id => !scopedDevices.has(id))) return fail('scope', 'The named router is outside this recorded work. Choose its incident or job before sending.', namedDevices.find(id => !scopedDevices.has(id)), request);
  const namedGroup = model.network?.domains?.find(group => new RegExp(`\\b${group.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(typed) && !jobs.some(job => job.domainId === group.id));
  if (namedGroup) return fail('scope', 'The named device group is outside this recorded work. Choose its incident or job before sending.', namedGroup.name, request);
  const current = model.sourceState === 'current' && jobs.every(job => job.current !== false) && (selected.type !== 'incident' || model.incidents.find(incident => incident.id === selected.id)?.current !== false);
  const base = { request, intent: { ...intent, current }, entity };
  if (utility.mode === 'understand' || utility.mode === 'follow' && utility.topic === 'progress') return { ...base, ...(!current ? { notice: 'These are last-confirmed records. Current work cannot be confirmed.' } : {}) };

  if (utility.mode === 'check' && utility.topic !== 'configuration') {
    const checks = jobs.filter(job => utility.topic === 'capacity' ? getTaskId(job) === 'capacity-checks' : /reachability|adjacency|packet loss/i.test([job.title, job.scope, job.checkpoint].join(' ')));
    if (!checks.length) return fail('no-recorded-check', `No ${utility.topic} check is recorded for ${selected.id}. No new check has been started.`, selected.id, request);
    const notice = `${current ? 'Showing recorded' : 'Showing last-confirmed'} ${utility.topic} work for ${selected.id}. The requested ${periodLabel(utility.window)} has not been newly assessed; each source retains its recorded window and prerequisites.`;
    return { ...base, intent: { ...base.intent, jobIds: checks.map(job => job.id), requestedWindow: utility.window, recordedWindows: recordedWindows(checks), windowCoverage: 'unconfirmed' }, notice };
  }

  if (incidentId !== 'INC-317') return fail('unsupported-action', `This ${utility.topic === 'configuration' ? 'configuration comparison' : 'watch'} is supported only for the recorded INC-317 scope. No work was started.`, selected.id, request);
  if (!current) return fail('stale-context', 'Fresh scope and source observations are required before starting this read-only work.', selected.id, request);
  if (model.permissions?.startReadOnly === false) return fail('read-only-permission', 'Read-only work is not permitted for this scope.', selected.id, request);
  // A named router or group in free text must not expand this recorded scope.
  if (typed) {
    const textScope = resolveConversationRequest(model, typed, selected);
    if (textScope.intent.intent === 'clarify' && ['scope', 'unavailable-incident', 'unavailable-job'].includes(textScope.intent.reason)) return fail(textScope.intent.reason, 'Choose a recorded scope for this request. No work was started.', textScope.intent.scope, request);
  }
  const scopeNotice = selected.type === 'job' ? `This uses the recorded INC-317 incident scope, rather than starting a separate assessment of ${selected.id}.` : undefined;
  if (utility.topic === 'configuration') return { request, entity, intent: { intent: 'config', incidentId, assessmentWindow: utility.window, utility }, backendAction: { type: 'QUERY', query: `Check configuration changes for INC-317 in the last ${periodLabel(utility.window)}.`, incidentId }, ...(scopeNotice ? { notice: scopeNotice } : {}) };
  const watch = model.queryBackendState?.watch;
  if (watch && watch.status !== 'expired') return { request, entity, intent: { intent: 'watch', incidentId, utility }, notice: `The existing ${periodLabel(String(watch.expiresAt - watch.startedAt))} watch is ${watch.status}. Its condition and expiry remain unchanged.` };
  return { request, entity, intent: { intent: 'watch', incidentId, utility }, backendAction: { type: 'START_WATCH', incidentId, rule: utility.watchRule, duration: utility.duration }, ...(scopeNotice ? { notice: scopeNotice } : {}) };
}
