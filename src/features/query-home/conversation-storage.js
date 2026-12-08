import { createQueryState, buildQuerySnapshot } from './query-home-model.js';
import { createConversationState, describeContext } from './conversation-model.js';
import { normalizeQueryUtility } from './query-utilities.js';
import { cleanOperatorDecision } from './decision-records.js';

export const CONVERSATION_STORAGE_KEY = 'crosswork-ai.option5.conversations.v1';
const PHASES = new Set(['monitoring', 'review', 'approved', 'executing', 'verifying']);
const ASSESSMENTS = new Set(['none', 'running', 'paused', 'complete']);
const ROLES = new Set(['user', 'assistant', 'activity']);
const KINDS = new Set(['request', 'context', 'answer', 'milestone', 'action', 'decision', 'receipt']);
const MAX_SERIALIZED = 12 * 1024 * 1024;
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const boundedText = (value, limit = 12000) => typeof value === 'string' && value.length <= limit;
const identifier = value => boundedText(value, 240) && /^[A-Za-z0-9:_-]+$/.test(value);
const minute = value => Number.isFinite(value) && value >= 0 && value <= 1_000_000;
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};

const emptyWorkspace = (error = null) => ({ state: createQueryState(), conversations: createConversationState(), queryContext: null, draft: '', utility: null, generatedPrompt: null, error });

function cleanWatch(value) {
  if (value === null || value === undefined) return null;
  if (!record(value) || value.id !== 'W-08' || value.incidentId !== 'INC-317' || !['watching', 'paused', 'degraded', 'expired'].includes(value.status) || !['worsening', 'findings', 'decision'].includes(value.rule)) return null;
  if (![value.baseline, value.threshold].every(number => Number.isFinite(number) && number >= 0 && number <= 105) || !minute(value.startedAt) || !minute(value.expiresAt) || value.expiresAt < value.startedAt) return null;
  if (!boundedText(value.baselineWindow, 100) || value.lastWindow !== null && !boundedText(value.lastWindow, 100) || value.lastValue !== null && (!Number.isFinite(value.lastValue) || value.lastValue < 0 || value.lastValue > 200)) return null;
  if (![value.consecutive, value.sampleIndex].every(number => Number.isInteger(number) && number >= 0 && number <= 10000) || !boundedText(value.notice, 4000)) return null;
  let lastNotification;
  if (value.lastNotification !== undefined) {
    const notification = value.lastNotification;
    if (!record(notification) || !['finding', 'decision'].includes(notification.kind) || !minute(notification.time) || !boundedText(notification.text, 4000)) return null;
    lastNotification = { kind: notification.kind, time: notification.time, text: notification.text };
  }
  return { id: value.id, incidentId: value.incidentId, status: value.status, rule: value.rule, baseline: value.baseline, baselineWindow: value.baselineWindow, threshold: value.threshold, startedAt: value.startedAt, expiresAt: value.expiresAt, lastWindow: value.lastWindow, lastValue: value.lastValue, consecutive: value.consecutive, sampleIndex: value.sampleIndex, notice: value.notice, ...(lastNotification ? { lastNotification } : {}) };
}

function cleanBackend(value) {
  if (!record(value) || !PHASES.has(value.phase)) throw new Error('Invalid saved phase');
  const state = createQueryState();
  state.phase = value.phase;
  if (value.assessment !== undefined && !ASSESSMENTS.has(value.assessment)) throw new Error('Invalid saved assessment');
  if (value.assessment !== undefined) state.assessment = value.assessment;
  for (const key of ['assessmentWindow', 'metroWindow']) {
    if (value[key] !== undefined && !['30', '120'].includes(value[key])) throw new Error('Invalid saved window');
    if (value[key] !== undefined) state[key] = value[key];
  }
  for (const key of ['metroNeedsScope', 'held']) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') throw new Error('Invalid saved flag');
    if (value[key] !== undefined) state[key] = value[key];
  }
  if (value.clock !== undefined && !minute(value.clock)) throw new Error('Invalid saved time');
  if (value.clock !== undefined) state.clock = value.clock;
  for (const key of ['assessmentRequestedAt', 'approvedAt', 'executionStartedAt', 'operationCompletedAt', 'verificationObservedAt']) {
    if (value[key] !== undefined && value[key] !== null && !minute(value[key])) throw new Error('Invalid saved milestone');
    if (value[key] !== undefined) state[key] = value[key];
  }
  if (value.message !== undefined && !boundedText(value.message, 4000)) throw new Error('Invalid saved message');
  if (value.message !== undefined) state.message = value.message;
  state.watch = cleanWatch(value.watch);
  return state;
}

function plainFacts(value, depth = 0) {
  if (depth > 12) throw new Error('Saved facts are too deeply nested');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.length <= 20000) return value;
  if (Array.isArray(value) && value.length <= 10000) return value.map(item => plainFacts(item, depth + 1));
  if (record(value)) {
    const entries = Object.entries(value);
    if (entries.length > 1000 || entries.some(([key]) => ['__proto__', 'prototype', 'constructor', 'model'].includes(key))) throw new Error('Invalid saved facts');
    return Object.fromEntries(entries.filter(([, entry]) => entry !== undefined).map(([key, entry]) => [key, plainFacts(entry, depth + 1)]));
  }
  throw new Error('Invalid saved fact');
}

function cleanContext(value, model, allowUnavailable = false) {
  if (value === null || value === undefined) return null;
  const reference = typeof value === 'string' ? { type: value.startsWith('INC-') ? 'incident' : 'job', id: value } : value;
  if (!record(reference) || !['incident', 'job'].includes(reference.type) || !identifier(reference.id)) throw new Error('Invalid saved context');
  const known = describeContext(model, reference);
  if (known || !allowUnavailable) return known;
  const title = boundedText(reference.title, 300) ? reference.title : reference.id;
  const scope = boundedText(reference.scope, 2000) ? reference.scope : '';
  return { type: reference.type, id: reference.id, title, displayTitle: title, scope, displayScope: scope, ...(reference.type === 'incident' ? { incidentId: reference.id } : {}), threadId: `${reference.type}:${reference.id}` };
}

function decodeWorkspace(payload, hydrate) {
  if (!record(payload) || payload.version !== 1 || !record(payload.conversations)) throw new Error('Unsupported saved workspace');
  const state = cleanBackend(payload.state);
  const currentModel = { ...buildQuerySnapshot(state), queryBackendState: state };
  const saved = payload.conversations;
  if (!record(saved.threads) || !Array.isArray(saved.order) || saved.order.length > 200 || Object.keys(saved.threads).length > 200 || !Number.isSafeInteger(saved.sequence) || saved.sequence < 0) throw new Error('Invalid saved conversations');
  if (!boundedText(payload.draft ?? '', 2000)) throw new Error('Invalid saved draft');
  const ids = new Set(), messageIds = new Set();
  let totalMessages = 0, maximumSequence = 0;
  const threads = Object.fromEntries(Object.entries(saved.threads).map(([id, source]) => {
    if (!identifier(id) || !/^(incident|job|conversation):/.test(id) || !record(source) || source.id !== id || !boundedText(source.title, 300) || !Array.isArray(source.messages)) throw new Error('Invalid saved thread');
    maximumSequence = Math.max(maximumSequence, Number(id.match(/^conversation:(\d+)$/)?.[1] || 0));
    totalMessages += source.messages.length;
    if (totalMessages > 10000) throw new Error('Saved history exceeds the supported size');
    const context = cleanContext(source.context, currentModel, true);
    if (context ? id !== context.threadId : !id.startsWith('conversation:')) throw new Error('Saved thread scope changed');
    if (source.focusJobId != null && !identifier(source.focusJobId)) throw new Error('Invalid saved job focus');
    if (source.updatedAt != null && !boundedText(source.updatedAt, 100)) throw new Error('Invalid saved update time');
    const messages = source.messages.map(message => {
      if (!record(message) || !identifier(message.id) || messageIds.has(message.id) || !ROLES.has(message.role) || !KINDS.has(message.kind) || !boundedText(message.text ?? '') || message.time != null && !boundedText(message.time, 100) || message.key !== undefined && !boundedText(message.key, 20000)) throw new Error('Invalid saved conversation message');
      messageIds.add(message.id);
      maximumSequence = Math.max(maximumSequence, Number(message.id.match(/:message:(\d+)$/)?.[1] || 0));
      const backendState = cleanBackend(message.backendState);
      const capturedModel = { ...buildQuerySnapshot(backendState), queryBackendState: backendState };
      const decision = message.decision === undefined ? null : cleanOperatorDecision(plainFacts(message.decision), capturedModel);
      if (message.decision !== undefined && !decision || ['decision', 'receipt'].includes(message.kind) && (!decision || message.kind === 'decision' && message.role !== 'user' || message.kind === 'receipt' && message.role !== 'assistant')) throw new Error('Invalid saved operator decision');
      if (decision && (!['decision', 'receipt'].includes(message.kind) || message.time !== decision.time || id !== `${decision.entity.type}:${decision.entity.id}`)) throw new Error('Saved decision scope changed');
      if (decision && (message.kind === 'receipt' && message.text !== decision.receiptText || message.kind === 'decision' && decision.category !== 'permission' && message.text !== decision.userText)) throw new Error('Saved decision text changed');
      const restored = { id: message.id, role: message.role, kind: message.kind, text: message.text || '', time: message.time || null, ...(message.key ? { key: message.key } : {}), ...(message.intent ? { intent: plainFacts(message.intent) } : {}), ...(message.snapshot ? { snapshot: plainFacts(message.snapshot) } : {}), ...(decision ? { decision } : {}) };
      return hydrate ? freeze({ ...restored, model: freeze(capturedModel) }) : { ...restored, backendState };
    });
    const decisions = new Set();
    for (let index = 0; index < messages.length; index++) {
      const message = messages[index];
      if (message.kind === 'decision') {
        const receipt = messages[index + 1];
        if (decisions.has(message.decision.id) || receipt?.kind !== 'receipt' || receipt.decision?.id !== message.decision.id || JSON.stringify(receipt.decision) !== JSON.stringify(message.decision)) throw new Error('Incomplete saved decision pair');
        decisions.add(message.decision.id);
      } else if (message.kind === 'receipt' && (messages[index - 1]?.kind !== 'decision' || messages[index - 1].decision?.id !== message.decision.id)) throw new Error('Orphan saved decision receipt');
    }
    ids.add(id);
    return [id, { id, title: source.title, context, focusJobId: source.focusJobId || null, messages, updatedAt: source.updatedAt || null }];
  }));
  if (saved.sequence < maximumSequence || new Set(saved.order).size !== saved.order.length || saved.order.length !== ids.size || saved.order.some(id => !ids.has(id)) || saved.activeId !== null && !ids.has(saved.activeId)) throw new Error('Invalid saved conversation order');
  return { state, conversations: { activeId: saved.activeId, threads, order: [...saved.order], sequence: saved.sequence }, draft: payload.draft || '', queryContext: cleanContext(payload.queryContext, currentModel), utility: normalizeQueryUtility(payload.utility), generatedPrompt: boundedText(payload.generatedPrompt, 2000) ? payload.generatedPrompt : null, error: null };
}

export function loadConversationWorkspace(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return emptyWorkspace();
    const serialized = storage.getItem(CONVERSATION_STORAGE_KEY);
    if (!serialized) return emptyWorkspace();
    if (typeof serialized !== 'string' || serialized.length > MAX_SERIALIZED) throw new Error('Saved workspace is too large');
    return decodeWorkspace(JSON.parse(serialized), true);
  } catch {
    return emptyWorkspace('Saved conversations could not be loaded.');
  }
}

/** A failed save leaves both in-memory history and the last saved copy intact. */
export function saveConversationWorkspace(storage, { state, conversations, draft = '', queryContext = null, utility = null, generatedPrompt = null } = {}) {
  try {
    if (!storage || typeof storage.setItem !== 'function' || !record(conversations?.threads)) return false;
    const threads = Object.fromEntries(Object.entries(conversations.threads).map(([id, thread]) => [id, { ...thread, messages: thread.messages.map(({ model, ...message }) => ({ ...message, backendState: model?.queryBackendState })) }]));
    const workspace = decodeWorkspace({ version: 1, state, conversations: { ...conversations, threads }, draft, queryContext, utility, generatedPrompt }, false);
    const serialized = JSON.stringify({ version: 1, ...workspace, error: undefined });
    if (serialized.length > MAX_SERIALIZED) return false;
    storage.setItem(CONVERSATION_STORAGE_KEY, serialized);
    return true;
  } catch { return false; }
}
