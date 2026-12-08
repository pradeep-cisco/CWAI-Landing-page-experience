import { getQueryIncidentDetail, resolveQuery } from './query-home-model.js';
import { jobCategory, summarizeJobs } from '../agent-centric/agent-scale-model.js';
import { buildOperatorDecision, cleanOperatorDecision } from './decision-records.js';

export const CANVAS_CONTEXT_MIME = 'application/x-cwai-context';
const RECORD_KINDS = new Set(['action', 'milestone']);
const STATES = new Set(['running', 'review', 'waiting', 'completed']);
const modelIsAvailable = model => Boolean(model && Array.isArray(model.jobs) && Array.isArray(model.incidents));
const timestamp = model => model?.observedAt || model?.lastConfirmedAt || null;
const uniqueJobs = jobs => [...new Map((jobs || []).map(job => [job.id, job])).values()];

export function createConversationState() {
  return { activeId: null, threads: {}, order: [], sequence: 0 };
}

/** Identity and relationships come from recorded work, never from dragged labels. */
export function describeContext(model, entity) {
  if (!modelIsAvailable(model) || !entity || !['incident', 'job'].includes(entity.type) || typeof entity.id !== 'string') return null;
  const id = entity.id.trim();
  if (entity.type === 'incident') {
    const detail = getQueryIncidentDetail(model, id);
    if (!detail) return null;
    const title = detail.displayTitle || detail.title || id;
    const scope = detail.displayScope || detail.scope || '';
    return { type: 'incident', id, title, displayTitle: title, incidentId: id, scope, displayScope: scope, threadId: `incident:${id}` };
  }
  const job = model.jobs.find(record => record.id === id);
  if (!job) return null;
  const incident = job.incidentId && getQueryIncidentDetail(model, job.incidentId);
  const linked = incident?.jobs?.some(record => record.id === id) ? incident.id : null;
  const scope = job.scope || job.domainName || '';
  return { type: 'job', id, title: job.title || id, displayTitle: job.title || id, ...(linked ? { incidentId: linked } : {}), scope, displayScope: scope, threadId: linked ? `incident:${linked}` : `job:${id}` };
}

/** Drop data is a reference to an existing record; it cannot import new facts. */
export function parseCanvasContext(model, value) {
  if (typeof value !== 'string' || !value || value.length > 2048) return null;
  try {
    const packet = JSON.parse(value);
    if (!packet || typeof packet !== 'object' || Array.isArray(packet) || Object.keys(packet).some(key => !['type', 'id', 'version'].includes(key))) return null;
    if (packet.version !== undefined && packet.version !== 1) return null;
    return describeContext(model, packet);
  } catch { return null; }
}

/** Resolve a request against the selected work without leaking that work into an explicit new scope. */
export function resolveConversationRequest(model, request, context) {
  const explicitIncident = /\bINC-[A-Z0-9-]+\b/i.test(request);
  const jobPrefixes = new Set((model.jobs || []).map(job => job.id.split('-')[0]));
  const tokens = [...String(request).matchAll(/\b[A-Z][A-Z0-9]*-\d+(?:-[A-Z0-9]+)*\b/gi)].map(match => match[0].toUpperCase());
  const explicitJobId = !explicitIncident && tokens.find(id => !id.startsWith('INC-') && (jobPrefixes.has(id.split('-')[0]) || new RegExp(`\\bjob\\s+${id}\\b`, 'i').test(request)));
  if (explicitJobId) {
    const selected = describeContext(model, { type: 'job', id: explicitJobId });
    if (!selected) return { intent: { intent: 'clarify', reason: 'unavailable-job', scope: explicitJobId }, entity: undefined };
    context = selected;
  }
  // A named job establishes identity; its "job" marker must not turn a scoped
  // review/check request into the global Jobs intent before action guards run.
  const intentRequest = explicitJobId ? String(request).replace(new RegExp(`\\b(?:job\\s+)?${explicitJobId}\\b`, 'gi'), '') : request;
  let intent = resolveQuery(intentRequest, context?.incidentId || (context?.type === 'incident' ? context.id : undefined));
  const linkedJobs = /\b(?:linked|related|contributing)\s+jobs?\b|\bjobs?\s+(?:for|of)\s+(?:this|that|the|its|it|my)\b|\b(?:its|their)\s+jobs?\b/i.test(request);
  if (intent.intent === 'jobs' && linkedJobs && !explicitIncident && context?.type === 'job' && !context.incidentId) return { intent: { intent: 'clarify', reason: 'no-linked-incident', scope: context.id }, entity: undefined };
  if (intent.intent === 'jobs' && linkedJobs && !explicitIncident && context?.incidentId) intent = { intent: 'jobs', incidentId: context.incidentId };
  else if (intent.intent === 'jobs' && explicitJobId) intent = { intent: 'job', jobId: explicitJobId };
  if (context?.type === 'job' && !context.incidentId && !explicitIncident && !['jobs', 'attention'].includes(intent.intent)) intent = ['config', 'watch', 'review'].includes(intent.intent) ? { intent: 'clarify', reason: 'unsupported-action' } : { intent: 'job', jobId: context.id };
  if (context?.type === 'job' && context.incidentId && !explicitIncident && (intent.intent === 'incident' || intent.intent === 'clarify' && !intent.reason)) intent = { intent: 'job', jobId: context.id };
  if (intent.incidentId && !model.incidents.some(item => item.id === intent.incidentId)) intent = { intent: 'clarify', reason: 'unavailable-incident', scope: intent.incidentId };
  const retainJob = !explicitIncident && context?.type === 'job' && context.incidentId === intent.incidentId && Boolean(context.incidentId) && ['incident', 'config', 'review', 'watch'].includes(intent.intent);
  const entity = retainJob ? { type: 'job', id: context.id } : intent.incidentId && intent.intent !== 'clarify' ? { type: 'incident', id: intent.incidentId } : intent.intent === 'job' ? { type: 'job', id: intent.jobId } : undefined;
  return { intent: { ...intent, ...(retainJob ? { focusJobId: context.id } : {}) }, entity };
}

function canonicalContext(model, context) {
  return context?.incidentId ? describeContext(model, { type: 'incident', id: context.incidentId }) : context;
}

function relatedJobs(model, context) {
  if (!context) return uniqueJobs(model?.jobs);
  if (context.type === 'incident') return uniqueJobs(getQueryIncidentDetail(model, context.id)?.jobs);
  return uniqueJobs(model.jobs.filter(job => job.id === context.id));
}

/** Current work is read from the latest records, independent of historical turns. */
export function getThreadCurrentWork(model, thread) {
  const unavailable = { state: 'waiting', title: 'Work record unavailable', detail: 'The retained conversation is available. Current work cannot be confirmed.', jobCount: 0, current: false, awaiting: 'information' };
  if (!modelIsAvailable(model) || !thread) return unavailable;
  const context = thread.context;
  const jobs = relatedJobs(model, context);
  const counts = summarizeJobs(jobs);
  const current = model.sourceState === 'current' && jobs.every(job => job.current !== false);
  const base = { jobCount: jobs.length, counts, current, ...(context?.incidentId ? { incidentId: context.incidentId } : {}), ...(thread.focusJobId ? { focusJobId: thread.focusJobId } : {}) };
  if (!current) return { ...unavailable, ...base, title: 'Current visibility interrupted', detail: 'Last-confirmed work remains inspectable. Fresh status is unavailable.' };
  if (context?.type === 'incident') {
    const detail = getQueryIncidentDetail(model, context.id);
    if (!detail) return { ...base, ...unavailable };
    if (!detail.current) return { ...base, ...unavailable, jobCount: jobs.length, title: 'Current visibility interrupted', detail: 'The incident retains its last-confirmed work. Fresh status is unavailable.' };
    const incident = model.incidents.find(record => record.id === context.id);
    const resolved = Boolean(incident?.resolution) && /resolved|closed/i.test(incident.state || '');
    const state = detail.state === 'completed' && !resolved ? 'waiting' : STATES.has(detail.state) ? detail.state : 'waiting';
    return {
      ...base, state, title: detail.state === 'completed' && !resolved ? 'Awaiting incident closure' : detail.displayStateLabel || detail.stateLabel,
      detail: detail.now || detail.outcome?.detail || '',
      awaiting: state === 'review' || detail.actionRequired ? 'you' : state === 'waiting' ? 'information' : null,
      incidentOpen: !resolved, resolution: resolved ? incident.resolution : null,
    };
  }
  if (context?.type === 'job') {
    const job = jobs[0];
    if (!job) return { ...base, ...unavailable };
    const state = jobCategory(job);
    return { ...base, state: STATES.has(state) ? state : 'waiting', title: job.status, detail: job.checkpoint || job.finding || '', awaiting: /needs input|review required/i.test(job.status || '') || job.canReview ? 'you' : state === 'waiting' ? 'information' : null };
  }
  const review = jobs.some(job => job.canReview);
  const needsInput = jobs.some(job => /needs input/i.test(job.status || ''));
  if (!jobs.length) return { ...base, state: 'waiting', title: 'No jobs selected', detail: 'Choose an incident or job to inspect its current work.', awaiting: null };
  return {
    ...base, state: review || needsInput ? 'review' : counts.running ? 'running' : counts.waiting ? 'waiting' : 'completed',
    title: review ? 'Work needs review' : needsInput ? 'Work needs input' : counts.running ? 'Agents are working' : counts.waiting ? 'Waiting for information' : 'Recorded jobs complete',
    detail: `${counts.running} running · ${counts.waiting} waiting · ${counts.review} needing review · ${counts.completed} complete`,
    awaiting: review || needsInput ? 'you' : counts.waiting && !counts.running ? 'information' : null,
  };
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

function captureModel(model) {
  const captured = typeof structuredClone === 'function' ? structuredClone(model) : JSON.parse(JSON.stringify(model));
  return deepFreeze(captured);
}

function snapshotFor(model, thread) {
  const jobs = relatedJobs(model, thread.context);
  const ids = new Set(jobs.map(job => job.id));
  const activities = (model.actions || []).filter(record => ids.has(record.jobId || record.job) || thread.context?.type === 'incident' && record.incidentId === thread.context.id);
  // The detached model contains complete evidence. These compact summaries also
  // survive persistence without duplicating every full job on every turn.
  const compactJobs = jobs.map(({ id, title, status, scope, agentId, incidentId, taskId, checkpoint, source }) => ({ id, title, status, scope, agentId, incidentId, taskId, checkpoint, source }));
  const compactActivities = activities.map(({ id, job, jobId, incidentId, title, label, detail, time, source, record, scope, actor }) => ({ id, job, jobId, incidentId, title, label, detail, time, source, record, scope, actor }));
  return deepFreeze({ context: thread.context, focusJobId: thread.focusJobId || null, jobs: compactJobs, activities: compactActivities, currentWork: getThreadCurrentWork(model, thread) });
}

function newMessage(store, thread, model, fields) {
  const captured = captureModel(model);
  const sequence = store.sequence + 1;
  const snapshot = fields.role === 'user' ? deepFreeze({ context: thread.context, focusJobId: thread.focusJobId || null }) : snapshotFor(captured, thread);
  return { sequence, message: Object.freeze({ id: `${thread.id}:message:${sequence}`, time: timestamp(captured), ...fields, model: captured, snapshot }) };
}

function keepThread(store, thread, sequence = store.sequence, activate = true) {
  return { ...store, sequence, ...(activate ? { activeId: thread.id } : {}), threads: { ...store.threads, [thread.id]: thread }, order: [thread.id, ...store.order.filter(id => id !== thread.id)] };
}

function openContext(store, model, entity) {
  const selected = describeContext(model, entity);
  if (!selected) return store;
  const context = canonicalContext(model, selected);
  const existing = store.threads[selected.threadId];
  const thread = {
    ...(existing || { id: selected.threadId, title: context.title, messages: [] }),
    context, focusJobId: selected.type === 'job' ? selected.id : null, updatedAt: timestamp(model),
  };
  if (existing) return keepThread(store, thread);
  const seed = newMessage(store, thread, model, { role: 'activity', kind: 'context', text: 'Recorded agent activity', intent: { intent: context.type, ...(context.incidentId ? { incidentId: context.incidentId } : {}), ...(selected.type === 'job' ? { jobId: selected.id } : {}) } });
  return keepThread(store, { ...thread, messages: [seed.message] }, seed.sequence);
}

/** Conversation events never execute work or grant authority. The caller supplies
 * the after-action query model and records only real requests and milestones. */
export function conversationReducer(input, action = {}) {
  const store = input || createConversationState();
  if (action.type === 'RESET') return createConversationState();
  if (action.type === 'NEW') return { ...store, activeId: null };
  if (action.type === 'SELECT') return store.threads[action.id] ? { ...store, activeId: action.id } : store;
  if (action.type === 'OPEN') return openContext(store, action.model, action.entity);
  if (action.type === 'RECORD_DECISION') {
    const decision = buildOperatorDecision(action.beforeModel, action.model, action.action);
    if (!decision) return store;
    const descriptor = describeContext(action.model, decision.entity);
    if (!descriptor) return store;
    let next = store;
    if (!next.threads[descriptor.threadId]) next = openContext(next, action.beforeModel, decision.entity);
    const thread = next.threads[descriptor.threadId];
    if (!thread || thread.messages.some(message => message.decision?.id === decision.id)) return store;
    const intent = { intent: 'decision', ...(decision.incidentId ? { incidentId: decision.incidentId } : {}), ...(decision.jobId ? { jobId: decision.jobId } : {}) };
    const user = newMessage(next, thread, action.model, { role: 'user', kind: 'decision', text: decision.userText, intent, decision, key: `${decision.id}:operator` });
    const receipt = newMessage({ ...next, sequence: user.sequence }, thread, action.model, { role: 'assistant', kind: 'receipt', text: decision.receiptText, intent, decision, key: `${decision.id}:receipt` });
    const activate = action.activate === true || store.activeId === null;
    return keepThread({ ...next, activeId: store.activeId }, { ...thread, messages: [...thread.messages, user.message, receipt.message], updatedAt: decision.time }, receipt.sequence, activate);
  }
  if (action.type === 'SEND') {
    const request = typeof action.request === 'string' ? action.request.trim() : '';
    if (!request || !modelIsAvailable(action.model)) return store;
    const intent = captureModel(typeof action.intent === 'string' ? { intent: action.intent } : action.intent ? { ...action.intent } : { intent: 'clarify' });
    const decision = action.decision == null ? null : cleanOperatorDecision(action.decision, action.model);
    if (action.decision != null && (!decision || decision.category !== 'permission' || decision.actionType !== 'START_WATCH' || intent.intent !== 'watch' || intent.incidentId && intent.incidentId !== decision.incidentId)) return store;
    const sendEntity = decision?.entity || action.entity;
    if (decision && action.entity && describeContext(action.model, action.entity)?.threadId !== describeContext(action.model, decision.entity)?.threadId) return store;
    let next = store;
    if (sendEntity) {
      if (!describeContext(action.model, sendEntity)) return store;
      next = openContext(store, action.model, sendEntity);
    }
    let thread = next.threads[next.activeId];
    if (!thread) {
      const sequence = next.sequence + 1;
      thread = { id: `conversation:${sequence}`, title: request.slice(0, 72), context: null, focusJobId: null, messages: [], updatedAt: timestamp(action.model) };
      next = { ...next, sequence };
    }
    if (decision && thread.messages.some(message => message.decision?.id === decision.id)) return store;
    const user = newMessage(next, thread, action.model, { role: 'user', kind: decision ? 'decision' : 'request', text: request, intent, ...(decision ? { decision, key: `${decision.id}:operator` } : {}) });
    const scopedNotice = ['config', 'watch', 'review'].includes(intent.intent) ? action.model.queryBackendState?.message : '';
    const answer = newMessage({ ...next, sequence: user.sequence }, thread, action.model, { role: 'assistant', kind: decision ? 'receipt' : 'answer', text: decision ? decision.receiptText : action.text || action.model.message || scopedNotice || '', intent, ...(decision ? { decision, key: `${decision.id}:receipt` } : {}) });
    return keepThread(next, { ...thread, messages: [...thread.messages, user.message, answer.message], updatedAt: timestamp(action.model) }, answer.sequence);
  }
  if (action.type === 'RECORD') {
    if (!modelIsAvailable(action.model) || typeof action.text !== 'string' || !action.text.trim()) return store;
    const descriptor = action.entity ? describeContext(action.model, action.entity) : describeContext(action.model, { type: 'incident', id: action.incidentId || 'INC-317' });
    const thread = action.threadId ? store.threads[action.threadId] : descriptor && store.threads[descriptor.threadId];
    if (!thread) return store;
    const kind = RECORD_KINDS.has(action.kind) ? action.kind : 'milestone';
    const key = action.key || JSON.stringify([kind, action.text, action.model.queryPhase, timestamp(action.model), action.model.queryBackendState || null]);
    if (thread.messages.some(message => message.key === key)) return store;
    const record = newMessage(store, thread, action.model, { role: 'assistant', kind, text: action.text.trim(), key, ...(action.intent ? { intent: { ...action.intent } } : {}) });
    return keepThread(store, { ...thread, messages: [...thread.messages, record.message], updatedAt: timestamp(action.model) }, record.sequence, false);
  }
  return store;
}
