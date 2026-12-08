import test from 'node:test';
import assert from 'node:assert/strict';
import { applyContextPromptSuggestion, buildGuidedPrompt, getContextPromptSuggestions, getPromptAssist, applyPromptSuggestion, syncGuidedPrompt, hasPromptPlaceholders } from '../src/features/query-home/prompt-assist.js';
import { buildQuerySnapshot, createQueryState } from '../src/features/query-home/query-home-model.js';
import { describeContext } from '../src/features/query-home/conversation-model.js';
import { createQueryUtilityState } from '../src/features/query-home/query-utilities.js';

const state = createQueryState();
const model = { ...buildQuerySnapshot(state), queryBackendState: state };
const incident = describeContext(model, { type: 'incident', id: 'INC-317' });
const other = describeContext(model, { type: 'incident', id: 'INC-CORR-1019' });
const job = describeContext(model, { type: 'job', id: 'REACH-319' });
const utility = (mode, topic, fields = {}) => ({ ...createQueryUtilityState(mode), topic, ...fields });

test('attached incident and exact job suggestions prepare scoped questions without mutating work', () => {
  const before = JSON.stringify(model);
  const attachedIncident = getContextPromptSuggestions(incident, model);
  const exactJob = getContextPromptSuggestions({ type: 'job', id: 'C-22' }, model);
  assert.deepEqual(attachedIncident.map(choice => choice.label), ['What happened?', 'Show progress', 'Review evidence']);
  assert.deepEqual(exactJob.map(choice => choice.label), ['Explain findings', 'Show progress', 'Review evidence']);
  for (const choice of attachedIncident) assert.match(choice.prompt, /INC-317/);
  for (const choice of exactJob) {
    assert.match(choice.prompt, /job C-22/);
    assert.doesNotMatch(choice.prompt, /INC-317|REACH-319/);
  }
  assert.deepEqual(getContextPromptSuggestions({ type: 'job', id: 'C-99999' }, model), []);
  assert.deepEqual(getContextPromptSuggestions(null, model), []);
  assert.equal(JSON.stringify(model), before);
});

test('attachment choices replace only empty or untouched generated text and preserve custom words', () => {
  const [summary, progress] = getContextPromptSuggestions(incident, model);
  assert.equal(applyContextPromptSuggestion('', null, summary), summary.prompt);
  assert.equal(applyContextPromptSuggestion(summary.prompt, summary.prompt, progress), progress.prompt);
  const custom = '  Explain the recent packet loss.\nKeep the maintenance boundary in mind.  ';
  const improved = applyContextPromptSuggestion(custom, null, progress);
  assert.ok(improved.startsWith(custom));
  assert.ok(improved.endsWith(progress.append));
  assert.doesNotMatch(improved, /INC-317/);
  assert.equal(applyContextPromptSuggestion(improved, null, progress), improved);
  assert.equal(applyContextPromptSuggestion(custom, null, null), custom);
});

test('pending attachment conflicts stop Send until the exact scope mismatch is addressed', () => {
  const query = 'Explain the evidence for INC-CORR-1019.';
  const pending = getPromptAssist({ query, context: incident, contextPending: true, model });
  assert.equal(pending.blocking, true);
  assert.equal(pending.suggestion.kind, 'context-conflict');
  assert.match(pending.suggestion.title, /INC-CORR-1019.*INC-317/);
  assert.deepEqual(pending.suggestion.choices.map(choice => choice.label), ['Edit question', 'Remove attachment']);
  assert.equal(pending.suggestion.choices[1].clearContext, true);
  assert.equal(applyPromptSuggestion(query, pending.suggestion.choices[0]), query);
  assert.equal(getPromptAssist({ query, context: incident, model }).blocking, false);
  for (const selected of [incident, job]) {
    for (const choice of getContextPromptSuggestions(selected, model)) {
      const ready = getPromptAssist({ query: choice.prompt, context: selected, contextPending: true, model });
      assert.equal(ready.blocking, false);
      assert.equal(ready.suggestion, null);
      assert.equal(ready.ready, true);
    }
  }
});

test('guided starters create editable precise questions with explicit scope and honest observed-window provenance', () => {
  const explain = buildGuidedPrompt(utility('understand', 'summary'), incident, model);
  assert.match(explain, /INC-317/);
  assert.ok(explain.includes(incident.title));
  assert.doesNotMatch(explain, /08:00–08:05 UTC|began|started at/);
  const interpretation = getPromptAssist({ query: explain, utility: utility('understand', 'summary'), context: incident, model });
  assert.match(interpretation.summary, /Recorded observation: 08:00–08:05 UTC/);
  assert.deepEqual(interpretation.provenance.observationWindow, { value: '08:00–08:05 UTC', source: 'recorded' });
  const check = buildGuidedPrompt(utility('check', 'configuration', { window: '120' }), incident, { model });
  assert.match(check, /last 2 hours/);
  assert.match(check, /approved intent/);
  assert.match(check, /Read-only/);
  assert.ok(check.length < 300);
  const watch = buildGuidedPrompt(utility('follow', 'watch', { watchRule: 'decision', duration: '30' }), incident, model);
  assert.match(watch, /for 30 minutes/);
  assert.match(watch, /new decision is ready for review/);
  assert.match(watch, /Read-only/);
});

test('missing scope uses only known template placeholders and never invents incident or source dates', () => {
  const prompt = buildGuidedPrompt(utility('check', 'configuration'), null);
  assert.match(prompt, /\[incident or job\]/);
  assert.doesNotMatch(prompt, /INC-317|08:00|started at|began at/);
  assert.equal(hasPromptPlaceholders(prompt), true);
  assert.equal(hasPromptPlaceholders('Check IPv6 [2001:db8::1] and [fe80::2].'), false);
  assert.equal(hasPromptPlaceholders('Notify when [notification condition].'), true);
  assert.equal(hasPromptPlaceholders('Use [time window].'), true);
});

test('generated templates sync only while the entire query still equals their exact prior version', () => {
  const previous = buildGuidedPrompt(utility('understand', 'summary'), null);
  const next = buildGuidedPrompt(utility('understand', 'summary'), incident, model);
  assert.equal(syncGuidedPrompt(previous, previous, next), next);
  const custom = `${previous}\nAlso consider the maintenance boundary.`;
  assert.equal(syncGuidedPrompt(custom, previous, next), custom);
  assert.equal(syncGuidedPrompt('Explain my custom question.', null, next), 'Explain my custom question.');
});

test('additive choices preserve all operator wording, whitespace and literal non-template brackets', () => {
  const original = '  Check West.\nRetain every source caveat.  ';
  const choice = { append: 'Explain the likely cause and uncertainty.' };
  const updated = applyPromptSuggestion(original, choice);
  assert.ok(updated.startsWith(original));
  assert.ok(updated.endsWith(choice.append));
  assert.equal(applyPromptSuggestion(updated, choice), updated);
  assert.equal(applyPromptSuggestion('Inspect [incident or job]; keep [2001:db8::1].', { placeholder: '[incident or job]', value: 'INC-317' }), 'Inspect INC-317; keep [2001:db8::1].');
  assert.equal(applyPromptSuggestion('Explain INC-999.', { focus: true }), 'Explain INC-999.');
  assert.equal(applyPromptSuggestion('Use [2001:db8::1].', { placeholder: '[2001:db8::1]', value: 'INC-317' }), 'Use [2001:db8::1].');
});

test('blank initial state stays quiet and unresolved guided scope produces one actionable nudge', () => {
  const blank = getPromptAssist({ model });
  assert.equal(blank.suggestion, null);
  assert.equal(blank.ready, false);
  assert.equal(blank.summary, '');
  const prompt = buildGuidedPrompt(utility('understand', 'summary'), null);
  const assist = getPromptAssist({ query: prompt, utility: utility('understand', 'summary'), model });
  assert.equal(assist.suggestion.kind, 'scope');
  assert.equal(assist.suggestion.choices[0].contextId, 'INC-317');
  assert.ok(assist.suggestion.choices.every(choice => model.incidents.some(record => record.id === choice.contextId)));
  const filled = applyPromptSuggestion(prompt, assist.suggestion.choices[0]);
  assert.equal(hasPromptPlaceholders(filled), false);
});

test('typed explicit identifiers take precedence over selected and dropped contexts', () => {
  const explicit = getPromptAssist({ query: 'Explain the evidence for INC-CORR-1019.', context: incident, model });
  assert.match(explicit.summary, /INC-CORR-1019/);
  assert.doesNotMatch(explicit.summary, /INC-317/);
  assert.equal(explicit.provenance.scope, 'typed');
  assert.equal(explicit.ready, true);
  const dropped = getPromptAssist({ query: 'Explain the evidence and its limits.', context: other, model });
  assert.match(dropped.summary, /INC-CORR-1019/);
  assert.equal(dropped.provenance.scope, 'selected');
  const explicitJob = getPromptAssist({ query: 'Explain job REACH-319 and what it is awaiting.', context: incident, model });
  assert.match(explicitJob.summary, /REACH-319/);
  assert.equal(explicitJob.ready, true);
});

test('unknown explicit targets require an identifier edit and never fall back to the selected incident', () => {
  for (const query of ['Explain INC-99999.', 'Explain job C-99999.']) {
    const assist = getPromptAssist({ query, context: incident, model });
    assert.equal(assist.provenance.scope, 'unavailable');
    assert.equal(assist.suggestion.kind, 'scope');
    assert.deepEqual(assist.suggestion.choices, [{ id: 'edit-target', label: 'Edit target', focus: true }]);
    assert.doesNotMatch(assist.summary, /INC-317/);
    assert.equal(applyPromptSuggestion(query, assist.suggestion.choices[0]), query);
  }
});

test('a vague known device group gets one outcome question without inventing an incident association', () => {
  const assist = getPromptAssist({ query: 'Check West.', model });
  assert.equal(assist.suggestion.kind, 'outcome');
  assert.deepEqual(assist.suggestion.choices.map(choice => choice.label), ['Find cause', 'Assess impact', 'Verify recovery']);
  assert.match(assist.summary, /West/);
  assert.doesNotMatch(assist.summary, /INC-317/);
  const choice = assist.suggestion.choices[2];
  assert.deepEqual(choice.utilityPatch, { mode: 'follow', topic: 'progress' });
  assert.ok(applyPromptSuggestion('Check West.', choice).startsWith('Check West.'));
});

test('specific complete requests are ready with no forced prompt-building steps', () => {
  for (const query of [
    'Why did INC-317 meet its capacity criterion, and what evidence supports that?',
    'Compare configuration changes for INC-317 in the last 30 minutes against approved intent; report differences and uncertainty.',
    'Watch INC-317 for 30 minutes and notify me when a new decision is ready for review.',
  ]) {
    const assist = getPromptAssist({ query, model });
    assert.equal(assist.suggestion, null, query);
    assert.equal(assist.ready, true, query);
  }
});

test('a missing time window yields only one nudge before comparison baseline guidance', () => {
  const query = 'Check configuration for INC-317.';
  const assist = getPromptAssist({ query, model });
  assert.equal(assist.suggestion.kind, 'time');
  assert.equal(assist.suggestion.choices.length, 2);
  const withTime = applyPromptSuggestion(query, assist.suggestion.choices[0]);
  assert.ok(withTime.startsWith(query));
  assert.equal(getPromptAssist({ query: withTime, model }).suggestion.kind, 'baseline');
});

test('watch duration and purpose become useful additive choices with no automatic work', () => {
  const duration = getPromptAssist({ query: 'Watch INC-317.', model });
  assert.equal(duration.suggestion.kind, 'time');
  const query = applyPromptSuggestion('Watch INC-317.', duration.suggestion.choices[0]);
  const condition = getPromptAssist({ query, model });
  assert.equal(condition.suggestion.kind, 'watch-condition');
  const complete = applyPromptSuggestion(query, condition.suggestion.choices[0]);
  assert.equal(getPromptAssist({ query: complete, model }).ready, true);
  assert.equal(model.queryBackendState.watch, null);
});

test('time conflicts propose matching controls while preserving every typed word', () => {
  const query = 'Check configuration for INC-317 in the last 2 hours against approved intent.';
  const assist = getPromptAssist({ query, utility: utility('check', 'configuration'), context: incident, model });
  assert.equal(assist.suggestion.kind, 'time');
  assert.equal(assist.blocking, true);
  assert.deepEqual(assist.suggestion.choices[0].utilityPatch, { window: '120' });
  assert.equal(applyPromptSuggestion(query, assist.suggestion.choices[0]), query);
  const matched = getPromptAssist({ query, utility: utility('check', 'configuration', { window: '120' }), context: incident, model });
  assert.equal(matched.suggestion, null);
});

test('an unambiguous manual intent change blocks stale selected utilities without rewriting custom text', () => {
  const query = 'Watch INC-317 for 2 hours and notify me when a new decision is ready.';
  const assist = getPromptAssist({ query, utility: utility('check', 'configuration'), context: incident, model });
  assert.equal(assist.blocking, true);
  assert.equal(assist.suggestion.kind, 'intent-conflict');
  assert.deepEqual(assist.suggestion.choices[0].utilityPatch, { mode: 'follow', topic: 'watch', duration: '120', watchRule: 'decision' });
  assert.equal(assist.suggestion.choices[1].clearUtility, true);
  assert.match(assist.summary, /Read-only notifications/);
  assert.doesNotMatch(assist.summary, /Configuration differences/);
  assert.equal(applyPromptSuggestion(query, assist.suggestion.choices[0]), query);
  const explain = getPromptAssist({ query: 'Explain the evidence for INC-317.', utility: utility('follow', 'watch'), context: incident, model });
  assert.equal(explain.suggestion.kind, 'intent-conflict');
  assert.equal(explain.blocking, true);
  const generated = buildGuidedPrompt(utility('check', 'configuration'), incident, model);
  const detailed = getPromptAssist({ query: `${generated} Explain whether the recent maintenance contributed.`, utility: utility('check', 'configuration'), context: incident, model });
  assert.notEqual(detailed.suggestion?.kind, 'intent-conflict');
  assert.equal(detailed.blocking, false);
});

test('a complete imperative freeform watch exposes a structured request only after scope, duration and condition are known', () => {
  const query = 'Watch INC-317 for 30 minutes and notify me when a new decision is ready.';
  const assist = getPromptAssist({ query, model });
  assert.equal(assist.suggestion, null);
  assert.equal(assist.ready, true);
  assert.equal(assist.blocking, false);
  assert.deepEqual(assist.inferredUtility, utility('follow', 'watch', { duration: '30', watchRule: 'decision' }));
  assert.equal(model.queryBackendState.watch, null);
  for (const incomplete of ['Watch INC-317.', 'Watch INC-317 for 30 minutes.', 'Watch INC-99999 for 30 minutes and notify me when a decision is ready.']) {
    const result = getPromptAssist({ query: incomplete, model });
    assert.equal(result.blocking, true, incomplete);
    assert.equal(result.inferredUtility, null);
  }
  const question = getPromptAssist({ query: 'Explain the watch for INC-317 and its current evidence.', model });
  assert.equal(question.inferredUtility, null);
  assert.equal(question.blocking, false);
});

test('current configuration freshness is not a substitute for an explicit change-record lookback', () => {
  const assist = getPromptAssist({ query: 'Check current configuration for INC-317 against approved intent.', model });
  assert.equal(assist.suggestion.kind, 'time');
  assert.equal(assist.provenance.window, 'missing');
  assert.ok(assist.suggestion.choices.every(choice => !choice.utilityPatch));
});

test('explicit Check topic changes cannot execute a different selected assessment', () => {
  const query = 'Check capacity for INC-317 in the last 30 minutes.';
  const assist = getPromptAssist({ query, utility: utility('check', 'configuration'), context: incident, model });
  assert.equal(assist.suggestion.kind, 'intent-conflict');
  assert.equal(assist.blocking, true);
  assert.deepEqual(assist.suggestion.choices[0].utilityPatch, { mode: 'check', topic: 'capacity' });
  assert.match(assist.summary, /Recorded capacity findings/);
  assert.equal(applyPromptSuggestion(query, assist.suggestion.choices[0]), query);
});

test('explicit notification changes align the rule rather than inheriting a stale selected watch condition', () => {
  const selection = utility('follow', 'watch', { watchRule: 'worsening', duration: '30' });
  const query = 'Watch INC-317 for 30 minutes. Notify me when a new decision is ready.';
  const assist = getPromptAssist({ query, utility: selection, context: incident, model });
  assert.equal(assist.suggestion.kind, 'intent-conflict');
  assert.equal(assist.blocking, true);
  assert.deepEqual(assist.suggestion.choices[0].utilityPatch, { watchRule: 'decision', duration: '30' });
  assert.match(assist.summary, /decision ready/);
  const generated = buildGuidedPrompt(selection, incident, model);
  assert.equal(getPromptAssist({ query: generated, utility: selection, context: incident, model }).suggestion, null);
  const withReviewContext = 'Watch INC-317 for 30 minutes. Notify me when utilization rises by 5 percentage points in 2 consecutive five-minute windows against the recorded baseline. Review historical alerts separately.';
  const inferred = getPromptAssist({ query: withReviewContext, context: incident, model });
  assert.equal(inferred.inferredUtility.watchRule, 'worsening');
});

test('ordinary explanatory questions with short historical periods are not blocked as watch or check commands', () => {
  const assist = getPromptAssist({ query: 'Explain the evidence for INC-317 in the last 15 minutes.', model });
  assert.equal(assist.blocking, false);
  assert.equal(assist.suggestion, null);
  assert.equal(assist.inferredUtility, null);
  const structured = getPromptAssist({ query: 'Check configuration for INC-317 in the last 15 minutes.', utility: utility('check', 'configuration'), context: incident, model });
  assert.equal(structured.blocking, true);
  assert.equal(structured.suggestion.kind, 'time');
});

test('untouched generated scope and time are selected values, while edited text regains typed precedence', () => {
  const selection = utility('check', 'configuration');
  const generatedPrompt = buildGuidedPrompt(selection, incident, model);
  const untouched = getPromptAssist({ query: generatedPrompt, generatedPrompt, utility: selection, context: incident, model });
  assert.equal(untouched.provenance.scope, 'selected');
  assert.equal(untouched.provenance.window, 'selected');
  assert.match(untouched.summary, /INC-317 \(selected\)/);
  assert.match(untouched.summary, /30 minutes \(selected\)/);
  const edited = getPromptAssist({ query: `${generatedPrompt} Keep the evidence visible.`, generatedPrompt, utility: selection, context: incident, model });
  assert.equal(edited.provenance.scope, 'typed');
  assert.equal(edited.provenance.window, 'typed');
  const changedTarget = getPromptAssist({ query: 'Explain INC-CORR-1019 and its evidence.', generatedPrompt, utility: utility('understand', 'summary'), context: incident, model });
  assert.equal(changedTarget.provenance.scope, 'typed');
  assert.match(changedTarget.summary, /INC-CORR-1019/);
});

test('prompt helpers remain pure and tolerate model-free initial renders', () => {
  const before = JSON.stringify(model);
  const selection = utility('follow', 'watch');
  buildGuidedPrompt(selection, incident, model);
  getPromptAssist({ query: 'Watch INC-317.', utility: selection, context: incident, model });
  assert.equal(JSON.stringify(model), before);
  assert.equal(getPromptAssist({}).suggestion, null);
  assert.doesNotThrow(() => buildGuidedPrompt(selection, null));
  assert.doesNotThrow(() => getPromptAssist({ query: 'Explain something.' }));
});
