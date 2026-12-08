import { describeContext } from './conversation-model.js';
import { getQueryIncidentDetail, getQueryIncidents } from './query-home-model.js';

const placeholderNames = ['incident or job', 'time window', 'notification condition', 'comparison baseline', 'watch duration'];
const placeholderPattern = new RegExp(`\\[(?:${placeholderNames.join('|')})\\]`, 'gi');
const periods = { '30': '30 minutes', '120': '2 hours' };
const escape = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const availableModel = model => Boolean(model && Array.isArray(model.jobs) && Array.isArray(model.incidents));

export function hasPromptPlaceholders(query) {
  return new RegExp(placeholderPattern.source, 'i').test(String(query || ''));
}

function resolveTarget(query, context, model) {
  const incidentId = query.match(/\bINC-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/i)?.[0]?.toUpperCase();
  const jobPrefixes = new Set((model?.jobs || []).map(job => job.id.split('-')[0]));
  const jobId = [...query.matchAll(/\b[A-Z][A-Z0-9]*-\d+(?:-[A-Z0-9]+)*\b/gi)].map(match => match[0].toUpperCase()).find(id => !id.startsWith('INC-') && (jobPrefixes.has(id.split('-')[0]) || new RegExp(`\\bjob\\s+${escape(id)}\\b`, 'i').test(query)));
  const typed = incidentId ? { type: 'incident', id: incidentId } : jobId ? { type: 'job', id: jobId } : null;
  if (typed) {
    const known = availableModel(model) ? describeContext(model, typed) : context?.id === typed.id ? context : null;
    return { context: known, label: typed.id, provenance: known ? 'typed' : 'unavailable' };
  }
  const known = availableModel(model) ? describeContext(model, context) : context?.id && ['incident', 'job'].includes(context.type) ? context : null;
  if (known) return { context: known, label: known.id, provenance: 'selected' };
  const group = model?.network?.domains?.find(item => new RegExp(`\\b${escape(item.name)}\\b`, 'i').test(query));
  return group ? { context: null, label: group.name, provenance: 'group' } : { context: null, label: '', provenance: 'missing' };
}

function selectedJobs(model, context) {
  if (!availableModel(model) || !context) return [];
  return context.type === 'job' ? model.jobs.filter(job => job.id === context.id) : getQueryIncidentDetail(model, context.id)?.jobs || [];
}

function recordedFacts(context, facts) {
  const model = facts?.model || facts;
  const jobs = selectedJobs(model, context);
  const window = typeof facts?.observedWindow === 'string' ? facts.observedWindow : jobs.flatMap(job => [job.assessmentPeriod, ...((job.source || '').match(/\b\d{2}:\d{2}(?::\d{2})?\s*[–-]\s*\d{2}:\d{2}(?::\d{2})?\s*UTC\b/g) || [])]).find(Boolean);
  const watch = model?.queryBackendState?.watch;
  const scopedWatch = watch && context && (context.incidentId || context.id) === watch.incidentId ? watch : null;
  return { window: window || null, baselineWindow: scopedWatch?.baselineWindow || window || null, jobs };
}

function explicitPeriod(query, watch = false) {
  const amount = '(\\d+|thirty|two)\\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d)\\b';
  const pattern = watch ? `\\b(?:watch(?:ing)?|monitor(?:ing)?|notify|keep\\s+an?\\s+eye)\\b[\\s\\S]*?\\bfor\\s+${amount}` : `\\b(?:last|past)\\s+${amount}`;
  const match = query.match(new RegExp(pattern, 'i'));
  if (!match) return null;
  const number = ({ thirty: 30, two: 2 })[match[1].toLowerCase()] || Number(match[1]);
  return String(number * (/^(h|hour|hr)/i.test(match[2]) ? 60 : /^(d|day)/i.test(match[2]) ? 1440 : 1));
}

/** Templates describe requested work; recorded windows never become an invented onset. */
export function buildGuidedPrompt(utility, context, facts) {
  const model = facts?.model || facts;
  const selected = availableModel(model) ? describeContext(model, context) : context;
  const scope = selected?.id ? `${selected.id}${selected.title ? ` — ${selected.title}` : ''}` : '[incident or job]';
  const recorded = recordedFacts(selected, facts);
  if (utility?.mode === 'check') {
    const topic = utility.topic === 'capacity' ? 'capacity' : utility.topic === 'reachability' ? 'reachability' : 'configuration changes';
    const comparison = utility.topic === 'configuration' ? 'Compare with approved intent and assess possible contribution; show evidence and uncertainty.' : 'Show recorded findings, open checks and evidence limits.';
    return `Check ${topic} for ${scope} in the last ${periods[utility.window] || '[time window]'}. ${comparison} Read-only.`;
  }
  if (utility?.mode === 'follow' && utility.topic === 'watch') {
    const condition = utility.watchRule === 'decision' ? 'a new decision is ready for review' : utility.watchRule === 'findings' ? 'a new finding or decision is recorded' : utility.watchRule === 'worsening' ? `utilization rises by 5 percentage points in 2 consecutive five-minute windows, compared with ${recorded.baselineWindow ? `the recorded ${recorded.baselineWindow} baseline` : '[comparison baseline]'}` : '[notification condition]';
    return `Watch ${scope} for ${periods[utility.duration] || '[watch duration]'}. Notify me when ${condition}. Read-only.`;
  }
  if (utility?.mode === 'follow') return `Show the progress of ${scope}. List completed checks, running work and what agents are awaiting; keep recovery claims separate.`;
  if (utility?.topic === 'evidence') return `Explain the recorded evidence for ${scope}. Show source observations, their windows and limits.`;
  if (utility?.topic === 'blockers') return `Explain what is blocking ${scope}. Show pending prerequisites, responsible jobs and the next step.`;
  return `Explain ${scope}. Summarize cause, evidence and the next step; make uncertainty clear.`;
}

/** Only literal template provenance permits replacement; custom text remains intact. */
export function syncGuidedPrompt(query, previousGenerated, nextGenerated) {
  return typeof previousGenerated === 'string' && previousGenerated.length > 0 && query === previousGenerated ? nextGenerated : query;
}

/** Attachment suggestions prepare a question; they never authorize or start work. */
export function getContextPromptSuggestions(context, model) {
  const selected = availableModel(model) ? describeContext(model, context) : context;
  if (!selected?.id || !['incident', 'job'].includes(selected.type)) return [];
  const subject = `${selected.type === 'job' ? 'job ' : ''}${selected.id}`;
  return [
    { id: 'attached-summary', label: selected.type === 'job' ? 'Explain findings' : 'What happened?', icon: 'magnifying-glass', prompt: `Explain ${subject}. Summarize the recorded findings, evidence and next step; make uncertainty clear.`, append: 'Include the recorded findings, supporting evidence, uncertainty and next step.' },
    { id: 'attached-progress', label: 'Show progress', icon: 'clock', prompt: `Show the progress of ${subject}. List completed checks, running work and what agents are awaiting.`, append: 'Also show completed checks, running work and what agents are awaiting.' },
    { id: 'attached-evidence', label: 'Review evidence', icon: 'file', prompt: `Explain the recorded evidence for ${subject}. Show source observations, their windows and limits.`, append: 'Include source observations, their recorded windows and evidence limits.' },
  ];
}

/** Only an untouched generated draft can be replaced; custom wording is additive. */
export function applyContextPromptSuggestion(query, generatedPrompt, suggestion) {
  const text = typeof query === 'string' ? query : '';
  if (!suggestion?.prompt) return text;
  if (!text.trim() || generatedPrompt && text === generatedPrompt) return suggestion.prompt;
  return applyPromptSuggestion(text, { append: suggestion.append });
}

/** Apply an additive precision choice, never rewrite the operator's freeform words. */
export function applyPromptSuggestion(query, suggestion) {
  const original = typeof query === 'string' ? query : '';
  if (!suggestion || suggestion.focus) return original;
  if (suggestion.placeholder && placeholderNames.some(name => suggestion.placeholder.toLowerCase() === `[${name}]`) && typeof suggestion.value === 'string') {
    const pattern = new RegExp(escape(suggestion.placeholder), 'gi');
    if (pattern.test(original)) return original.replace(pattern, () => suggestion.value);
  }
  const clause = typeof suggestion.append === 'string' ? suggestion.append : '';
  if (!clause || original.toLowerCase().includes(clause.toLowerCase())) return original;
  return `${original}${original && !/\s$/.test(original) ? ' ' : ''}${clause}`;
}

/** A nudge improves precision; ready is not permission or proof of backend support. */
export function getPromptAssist({ query = '', utility = null, context = null, contextPending = false, model, generatedPrompt = null } = {}) {
  const text = String(query || '');
  const target = resolveTarget(text, context, model);
  const leading = text.replace(/^\s*(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?/i, '');
  const command = /^(?:watch|keep\s+watching|monitor|notify)\b/i.test(leading) ? { mode: 'follow', topic: 'watch' }
    : /^(?:explain|summari[sz]e|why)\b/i.test(leading) ? { mode: 'understand', topic: /\bevidence\b/i.test(text) ? 'evidence' : 'summary' }
      : /^(?:show\s+(?:the\s+)?progress|verify\s+(?:the\s+)?recovery)\b/i.test(leading) ? { mode: 'follow', topic: 'progress' }
        : /^(?:check|compare)\s+(?:the\s+)?(?:configuration|config|changes?|capacity|reachability)\b/i.test(leading) ? { mode: 'check', topic: /^(?:check|compare)\s+(?:the\s+)?capacity\b/i.test(leading) ? 'capacity' : /^(?:check|compare)\s+(?:the\s+)?reachability\b/i.test(leading) ? 'reachability' : 'configuration' } : null;
  const intentConflict = Boolean(utility && command && (utility.mode !== command.mode || ['follow', 'check'].includes(command.mode) && utility.topic !== command.topic));
  const mode = intentConflict ? command.mode : utility?.mode || command?.mode || (/\b(check|compare|assess|drift)\b/i.test(text) ? 'check' : 'understand');
  const topic = intentConflict ? command.topic : utility?.topic || command?.topic || (mode === 'check' ? /\bcapacity\b/i.test(text) ? 'capacity' : /\breachability\b/i.test(text) ? 'reachability' : 'configuration' : 'summary');
  const watch = mode === 'follow' && topic === 'watch';
  const watchCommand = command?.mode === 'follow' && command.topic === 'watch';
  const typedWindow = explicitPeriod(text, watch);
  const selectedWindow = intentConflict ? null : watch ? utility?.duration : mode === 'check' ? utility?.window : null;
  const preciseOutcome = /\b(why|explain|summari[sz]e|cause|impact|evidence|block(?:ed|ing|ers?)|waiting|progress|recovery|recover(?:ed|ing)|configuration|config|changes?|capacity|reachability|findings?)\b|what (?:has |had )?happened/i.test(text);
  const hasOutcome = preciseOutcome || Boolean(utility && !text.trim());
  const notification = text.match(/\b(?:notify|alert)\b[\s\S]*?\b(?:when|if|once)\b([^.;\n]*)/i)?.[1] || '';
  const typedRule = notification ? /\bfindings?\b/i.test(notification) ? 'findings' : /\b(decision|review|approval)\b/i.test(notification) ? 'decision' : /\b5\s+(?:percentage\s+)?points?\b/i.test(notification) && /\b(?:2|two)\s+consecutive\b/i.test(notification) ? 'worsening' : null : null;
  const ruleConflict = Boolean(!intentConflict && utility?.mode === 'follow' && utility.topic === 'watch' && typedRule && typedRule !== utility.watchRule);
  const watchRule = !intentConflict && !ruleConflict && utility?.mode === 'follow' && utility.topic === 'watch' ? utility.watchRule : typedRule;
  const hasCondition = Boolean(watchRule);
  const hasTime = Boolean(typedWindow || selectedWindow || !watch && /\bsince\b|\b\d{2}:\d{2}\b/i.test(text));
  const comparative = !watch && (/\b(compare|configuration|config|changes?|drift)\b/i.test(text) || utility?.mode === 'check' && utility.topic === 'configuration');
  const hasBaseline = /\b(approved|baseline|previous|before|authorized|intended|intent)\b/i.test(text);
  const known = recordedFacts(target.context, model);
  const generated = Boolean(generatedPrompt && text === generatedPrompt);
  const scopeProvenance = generated && target.context?.id && target.context.id === context?.id ? 'selected' : target.provenance;
  const windowProvenance = typedWindow ? generated && typedWindow === selectedWindow ? 'selected' : 'typed' : selectedWindow ? 'selected' : 'missing';
  const provenance = { scope: scopeProvenance, outcome: preciseOutcome ? generated && utility ? 'selected' : 'typed' : utility ? 'selected' : 'missing', window: windowProvenance, baseline: hasBaseline ? 'typed' : known.baselineWindow ? 'recorded' : 'missing', watchCondition: hasCondition ? !intentConflict && !ruleConflict && utility?.watchRule ? 'selected' : 'typed' : 'missing', observationWindow: known.window ? { value: known.window, source: 'recorded' } : null };
  const ruleLabels = { worsening: 'utilization rises', findings: 'new findings or decisions', decision: 'decision ready' };
  const expected = watch ? `Read-only notifications${watchRule ? `: ${ruleLabels[watchRule]}` : ''}` : ({ summary: 'Cause, evidence and next step', evidence: 'Source observations and limits', blockers: 'Prerequisites and next step', configuration: 'Configuration differences and possible contribution', capacity: 'Recorded capacity findings', reachability: 'Recorded reachability findings', progress: 'Job progress and pending work' })[topic] || 'Evidence and next step';
  const summary = [target.label ? `${target.label} (${scopeProvenance})` : 'Scope needed', typedWindow ? `${periods[typedWindow] || `${typedWindow} minutes`} (${windowProvenance})` : selectedWindow && (mode === 'check' || watch) ? `${periods[selectedWindow]} (selected)` : null, expected, mode === 'check' ? 'Read-only' : null, known.window ? `Recorded observation: ${known.window}` : null].filter(Boolean).join(' · ');
  const inferredUtility = !utility && watchCommand && target.context && periods[typedWindow] && typedRule && (typedRule !== 'worsening' || hasBaseline) ? { mode: 'follow', topic: 'watch', window: '30', watchRule: typedRule, duration: typedWindow } : null;
  const result = (suggestion, blocking = false) => ({ summary: !text.trim() && !utility ? '' : summary, provenance, ready: Boolean(text.trim() || utility) && !suggestion && !hasPromptPlaceholders(text), blocking, hasPlaceholders: hasPromptPlaceholders(text), inferredUtility: suggestion ? null : inferredUtility, suggestion });
  const nudge = (kind, title, choices, blocking = false) => result({ id: `prompt-${kind}`, kind, title, choices }, blocking);
  if (!text.trim() && !utility) return result(null);
  if (contextPending && context?.id && ['typed', 'unavailable'].includes(target.provenance) && target.label !== context.id) return nudge('context-conflict', `Your question mentions ${target.label}; ${context.id} is attached.`, [
    { id: 'edit-attached-question', label: 'Edit question', focus: true },
    { id: 'remove-attachment', label: 'Remove attachment', clearContext: true },
  ], true);
  if (target.provenance === 'unavailable') return nudge('scope', `${target.label} is not in the recorded work. Check the identifier.`, [{ id: 'edit-target', label: 'Edit target', focus: true }], watchCommand);
  if (!target.label || /\[incident or job\]/i.test(text) || watchCommand && !target.context) {
    const contexts = availableModel(model) ? getQueryIncidents(model).slice(0, 3).map(record => describeContext(model, { type: 'incident', id: record.id })).filter(Boolean) : [];
    return nudge('scope', 'Which incident or job should this use?', contexts.length ? contexts.map(item => ({ id: `scope-${item.id}`, label: item.id, contextId: item.id, placeholder: '[incident or job]', value: item.id, append: `Scope: ${item.id}.` })) : [{ id: 'add-scope', label: 'Add incident or job', focus: true }], watchCommand);
  }
  if (intentConflict) return nudge('intent-conflict', 'The question and selected request type do not match.', [
    { id: 'align-intent', label: command.topic === 'watch' ? 'Use Watch' : command.mode === 'understand' ? 'Explain the issue' : command.mode === 'check' ? `Check ${{ configuration: 'configuration', capacity: 'capacity', reachability: 'reachability' }[command.topic]}` : 'Show progress', utilityPatch: { ...command, ...(command.topic === 'watch' && periods[typedWindow] ? { duration: typedWindow } : {}), ...(command.topic === 'watch' && typedRule ? { watchRule: typedRule } : {}) } },
    { id: 'freeform', label: 'Use question only', clearUtility: true },
  ], true);
  if (ruleConflict) return nudge('intent-conflict', 'The typed notification condition and selected watch condition do not match.', [
    { id: 'align-watch-rule', label: `Use ${ruleLabels[typedRule]}`, utilityPatch: { watchRule: typedRule, ...(periods[typedWindow] ? { duration: typedWindow } : {}) } },
    { id: 'freeform', label: 'Use question only', clearUtility: true },
  ], true);
  if (!hasOutcome && !watch) return nudge('outcome', 'What would you like to learn?', [
    { id: 'cause', label: 'Find cause', append: 'Explain the likely cause, supporting evidence and uncertainty.', utilityPatch: { mode: 'understand', topic: 'summary' } },
    { id: 'impact', label: 'Assess impact', append: 'Assess the affected scope using recorded evidence; state what impact is unconfirmed.', utilityPatch: { mode: 'understand', topic: 'evidence' } },
    { id: 'recovery', label: 'Verify recovery', append: 'Show which recovery checks have passed and which remain open.', utilityPatch: { mode: 'follow', topic: 'progress' } },
  ]);
  if (typedWindow && selectedWindow && typedWindow !== selectedWindow && periods[typedWindow]) return nudge('time', 'The typed period and selected time do not match.', [{ id: 'match-time', label: `Use ${periods[typedWindow]}`, utilityPatch: { [watch ? 'duration' : 'window']: typedWindow } }], true);
  if (typedWindow && !periods[typedWindow] && (mode === 'check' || watch)) return nudge('time', 'This sample supports 30 minutes or 2 hours. Edit the typed period.', [{ id: 'edit-time', label: 'Edit time', focus: true }], Boolean(utility || watchCommand));
  if ((mode === 'check' || watch) && (!hasTime || /\[(?:time window|watch duration)\]/i.test(text))) return nudge('time', watch ? 'How long should the watch run?' : 'Which observation window should this cover?', ['30', '120'].map(value => ({ id: `time-${value}`, label: periods[value], placeholder: watch ? '[watch duration]' : '[time window]', value: periods[value], append: watch ? `Watch for ${periods[value]}.` : `Use the last ${periods[value]}.`, ...(utility ? { utilityPatch: { [watch ? 'duration' : 'window']: value } } : {}) })), watchCommand);
  if ((comparative || watch && (watchRule === 'worsening' || /\b(rises?|worsen|increase)\b/i.test(text))) && (!hasBaseline || /\[comparison baseline\]/i.test(text))) return nudge('baseline', 'What should the observations be compared with?', comparative ? [{ id: 'approved', label: 'Approved intent', append: 'Compare against approved intent and authorized change records; keep this read-only.' }] : known.baselineWindow ? [{ id: 'recorded-baseline', label: 'Recorded observation', placeholder: '[comparison baseline]', value: `the recorded ${known.baselineWindow} baseline`, append: `Compare against the recorded ${known.baselineWindow} baseline.` }] : [{ id: 'add-baseline', label: 'Add baseline', focus: true }], watchCommand && !utility);
  if (watch && (!hasCondition || /\[notification condition\]/i.test(text))) return nudge('watch-condition', 'What should trigger a notification?', [
    { id: 'decision', label: 'Decision ready', placeholder: '[notification condition]', value: 'a new decision is ready for review', append: 'Notify me when a new decision is ready for review.', utilityPatch: { mode: 'follow', topic: 'watch', watchRule: 'decision', ...(periods[typedWindow] ? { duration: typedWindow } : {}) } },
    { id: 'finding', label: 'New finding', placeholder: '[notification condition]', value: 'a new finding or decision is recorded', append: 'Notify me when a new finding or decision is recorded.', utilityPatch: { mode: 'follow', topic: 'watch', watchRule: 'findings', ...(periods[typedWindow] ? { duration: typedWindow } : {}) } },
  ], watchCommand);
  if (utility?.mode === 'understand' && text.trim() && !/\b(cause|why|evidence|source|impact|uncertain|next|blocked|blocking|prerequisite|limits?)\b/i.test(text)) return nudge('outcome', 'What should the answer include?', [{ id: 'answer-shape', label: 'Evidence and next step', append: 'Include supporting evidence, uncertainty and the next step.' }]);
  return result(null);
}
