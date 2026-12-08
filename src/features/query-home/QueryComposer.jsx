import QueryIcon from './query-icons.jsx';
import { useEffect, useState } from 'react';
import { createQueryUtilityState } from './query-utilities.js';
import { applyContextPromptSuggestion, applyPromptSuggestion, buildGuidedPrompt, getContextPromptSuggestions, getPromptAssist, syncGuidedPrompt } from './prompt-assist.js';

const starters = [
  { id: 'explain', label: 'Explain an issue', icon: 'magnifying-glass', mode: 'understand', topic: 'summary' },
  { id: 'check', label: 'Check a change', icon: 'gear-six', mode: 'check', topic: 'configuration' },
  { id: 'watch', label: 'Watch an incident', icon: 'clock', mode: 'follow', topic: 'watch' },
];
const scopeLabel = context => [context?.id, context?.displayScope || context?.scope].filter(Boolean).join(' · ');

/** Guidance writes an editable request. Only Send submits it. */
export default function QueryComposer({ query, onChange, onSubmit, context, conversationContext, contextPending = false, onOpenThread, contexts = [], onContextChange, onClearContext, utility = null, onUtilityChange, model, generatedPrompt = null, onGeneratedPromptChange, inputRef, compact = false }) {
  const effectiveContext = context || conversationContext;
  const [dismissedSuggestion, setDismissedSuggestion] = useState(null);
  const hasDraft = Boolean(query.trim());
  const assist = getPromptAssist({ query, utility, context: effectiveContext, contextPending, model, generatedPrompt });
  const pendingContext = contextPending && context;
  const attachmentSuggestions = pendingContext ? getContextPromptSuggestions(context, model) : [];
  const nextGenerated = utility ? buildGuidedPrompt(utility, effectiveContext, { model }) : null;
  const canSubmit = hasDraft && !assist.hasPlaceholders && !assist.blocking;
  const attachedContext = context && (!conversationContext || context.id !== conversationContext.id);
  const showInterpretation = !compact && Boolean(assist.summary);
  const listedContexts = contexts.filter(item => item.id !== effectiveContext?.id);
  const suggestionKey = assist.suggestion ? `${assist.suggestion.id}:${effectiveContext?.id || 'network'}:${utility?.mode || 'freeform'}:${utility?.topic || ''}` : null;
  const suggestion = assist.blocking || suggestionKey !== dismissedSuggestion ? assist.suggestion : null;

  useEffect(() => {
    if (!generatedPrompt || !nextGenerated || query !== generatedPrompt) return;
    const updated = syncGuidedPrompt(query, generatedPrompt, nextGenerated);
    if (updated !== query) {
      onChange(updated);
      onGeneratedPromptChange?.(updated);
    }
  }, [query, generatedPrompt, nextGenerated, onChange, onGeneratedPromptChange]);

  const focusInput = (value = query, selectPlaceholder = false) => requestAnimationFrame(() => {
    const element = inputRef.current;
    if (!element) return;
    element.focus();
    const placeholder = selectPlaceholder ? value.indexOf('[incident or job]') : -1;
    element.setSelectionRange(placeholder >= 0 ? placeholder : value.length, placeholder >= 0 ? placeholder + '[incident or job]'.length : value.length);
  });
  const start = starter => {
    const nextUtility = { ...createQueryUtilityState(starter.mode), ...(utility ? { window: utility.window, watchRule: utility.watchRule, duration: utility.duration } : {}), topic: starter.topic };
    onUtilityChange?.(nextUtility);
    setDismissedSuggestion(null);
    if (!hasDraft) {
      const prepared = buildGuidedPrompt(nextUtility, effectiveContext, { model });
      onChange(prepared);
      onGeneratedPromptChange?.(prepared);
      focusInput(prepared, true);
    } else {
      onGeneratedPromptChange?.(null);
      focusInput();
    }
  };
  const editQuery = value => {
    if (generatedPrompt && value !== generatedPrompt) onGeneratedPromptChange?.(null);
    onChange(value);
  };
  const updateUtility = patch => { onUtilityChange?.({ ...utility, ...patch }); setDismissedSuggestion(null); };
  const improve = choice => {
    const updated = applyPromptSuggestion(query, choice);
    if (updated !== query) onChange(updated);
    if (choice.clearUtility) onUtilityChange?.(null);
    else if (choice.utilityPatch && (utility || choice.utilityPatch.mode)) onUtilityChange?.({ ...createQueryUtilityState(choice.utilityPatch.mode || utility.mode), ...utility, ...choice.utilityPatch });
    if (choice.contextId) onContextChange(choice.contextId);
    if (choice.clearContext) onClearContext();
    onGeneratedPromptChange?.(null);
    setDismissedSuggestion(null);
    focusInput(updated);
  };
  const useAttachmentSuggestion = choice => {
    const replacing = !query.trim() || Boolean(generatedPrompt && query === generatedPrompt);
    const updated = applyContextPromptSuggestion(query, generatedPrompt, choice);
    if (updated !== query) onChange(updated);
    onUtilityChange?.(null);
    onGeneratedPromptChange?.(replacing ? updated : null);
    setDismissedSuggestion(null);
    focusInput(updated);
  };
  const submit = () => { if (canSubmit) onSubmit(); };
  const clear = () => { onChange(''); onUtilityChange?.(null); onGeneratedPromptChange?.(null); setDismissedSuggestion(null); focusInput(''); };

  return <section className="query-entry prompt-precision" data-compact={compact} aria-labelledby="query-entry-title">
    <header className="query-entry-heading"><h1 id="query-entry-title">Ask about <span>your network</span></h1></header>
    <p className="query-drop-instruction" id="query-context-guidance"><QueryIcon name="paperclip" aria-hidden="true"/><span><strong>Drag an incident or job here</strong><span>{compact ? ', or ask a follow-up.' : ', or ask a question.'}</span></span></p>
    <div className="query-composer" data-has-draft={hasDraft} data-has-utility={Boolean(utility)}>
      {pendingContext && <div className="prompt-attached-context" aria-label={`Attached ${context.type} ${context.id}`}><QueryIcon name="paperclip"/><div className="prompt-attached-label"><small>Attached · {context.type === 'job' ? 'Job' : 'Incident'} {context.id}</small><strong>{context.title || context.displayTitle || context.id}</strong></div><div className="prompt-attached-actions">{onOpenThread && <button type="button" className="prompt-open-thread" onClick={() => onOpenThread({ type: context.type, id: context.id })}>Open thread<QueryIcon name="arrow-right" size={14}/></button>}<button type="button" className="prompt-remove-attachment" aria-label={`Remove attached ${context.type} ${context.id}`} onClick={onClearContext}><QueryIcon name="x"/></button></div></div>}
      {pendingContext ? <div className="prompt-starters prompt-context-suggestions" role="group" aria-label={`Editable questions for ${context.id}`}>{attachmentSuggestions.map(choice => <button className="prompt-starter" type="button" key={choice.id} onClick={() => useAttachmentSuggestion(choice)}><QueryIcon name={choice.icon}/>{choice.label}</button>)}</div> : <div className="prompt-starters" role="group" aria-label="Start an editable question">{starters.map(starter => <button className="prompt-starter" type="button" key={starter.id} data-selected={utility?.mode === starter.mode && utility?.topic === starter.topic} onClick={() => start(starter)}><QueryIcon name={starter.icon} aria-hidden="true"/>{starter.label}</button>)}</div>}
      <label className="query-sr-only" htmlFor="query-composer">Ask Crosswork AI</label>
      <textarea id="query-composer" aria-describedby={`query-context-guidance${showInterpretation ? ' prompt-interpretation' : ''}`} ref={inputRef} value={query} rows={compact ? 2 : 4} maxLength={2000} placeholder={effectiveContext ? `What would you like to know about ${effectiveContext.id}?` : 'Describe what you need to understand, check or follow…'} onChange={event => editQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }}/>
      {utility?.mode === 'check' && <div className="prompt-parameters"><label className="prompt-parameter"><span>Look back</span><select aria-label="Change-record time window" value={utility.window} onChange={event => updateUtility({ window: event.target.value })}><option value="30">Last 30 minutes</option><option value="120">Last 2 hours</option></select></label></div>}
      {utility?.mode === 'follow' && utility.topic === 'watch' && <div className="prompt-parameters"><label className="prompt-parameter"><span>Notify on</span><select value={utility.watchRule} onChange={event => updateUtility({ watchRule: event.target.value })}><option value="worsening">Utilization rises</option><option value="findings">A finding or decision</option><option value="decision">A decision is needed</option></select></label><label className="prompt-parameter"><span>For</span><select aria-label="Watch duration" value={utility.duration} onChange={event => updateUtility({ duration: event.target.value })}><option value="30">30 minutes</option><option value="120">2 hours</option></select></label></div>}
      {suggestion && <div className="prompt-assist" key={suggestion.id} data-kind={suggestion.kind}><div className="prompt-assist-header"><p className="prompt-assist-question">{suggestion.title}</p>{!assist.blocking && <button className="prompt-assist-dismiss" type="button" aria-label="Dismiss this suggestion" onClick={() => { setDismissedSuggestion(suggestionKey); focusInput(); }}><QueryIcon name="x" /></button>}</div><div className="prompt-assist-choices">{suggestion.choices.slice(0, 3).map(choice => <button className="prompt-assist-choice" key={choice.id} type="button" onClick={() => improve(choice)}>{choice.label}</button>)}</div></div>}
      {showInterpretation && <p className="prompt-interpretation" id="prompt-interpretation" role="status"><QueryIcon name="info" aria-hidden="true"/><span>{assist.summary}</span></p>}
      <footer>
        <div className="query-composer-tools">{!compact && !pendingContext && <span className="query-select-affordance"><QueryIcon name="paperclip" /><span>Scope</span><QueryIcon name="caret-down" /><select aria-label="Request scope" value={effectiveContext?.id || 'network'} onChange={event => onContextChange(event.target.value === 'network' ? null : event.target.value)}>{!conversationContext && <option value="network">{utility ? 'Choose incident or job' : 'All network records'}</option>}{effectiveContext && <option value={effectiveContext.id}>{scopeLabel(effectiveContext)}</option>}{listedContexts.map(item => <option key={item.id} value={item.id}>{scopeLabel(item)}</option>)}</select></span>}{effectiveContext && !pendingContext && (!compact || attachedContext) && <span className="query-context-chip"><span>{effectiveContext.id}</span>{attachedContext && <button type="button" aria-label={`Remove added context ${context.id}`} title="Remove added context" onClick={onClearContext}><QueryIcon name="x" /></button>}</span>}</div>
        <hbr-button class="query-submit" size="small" disabled={!canSubmit} onClick={submit} arialabel="Send request">Send<QueryIcon name="arrow-up" slot="suffix" /></hbr-button>
      </footer>
    </div>
    {hasDraft && <div className="query-draft-actions"><button type="button" onClick={clear}>Clear draft</button><small className="query-keyboard-hint">Enter to send · Shift+Enter for a new line</small></div>}
  </section>;
}
