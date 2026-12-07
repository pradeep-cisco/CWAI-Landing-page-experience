import { useState } from 'react';

/** Suggestions prepare an editable request; only Send or Enter submits it. */
export default function QueryComposer({ query, onChange, onSubmit, context, contexts = [], onContextChange, onClearContext, inputRef, compact = false, phase = 'monitoring' }) {
  const [prepared, setPrepared] = useState(null);
  const [starterGroup, setStarterGroup] = useState('understand');
  const [tipsOpen, setTipsOpen] = useState(false);
  const incident = context?.id || 'INC-317';
  const west = incident === 'INC-317';
  const explanation = { id: 'explain', icon: 'nav-investigate', label: 'Explain an incident', example: west ? 'What explains West–Core capacity pressure?' : `What is happening with ${incident}?`, query: west ? 'Explain West–Core capacity pressure for INC-317.' : `Explain ${incident}.`, contextId: incident };
  const changes = { id: 'config', icon: 'nav-configuration', label: 'Compare configurations', example: 'Check recent changes against approved intent.', query: 'Check recent configuration changes for INC-317 in the last 30 minutes.', contextId: 'INC-317' };
  const attention = { id: 'attention', icon: 'nav-alerts', label: 'Find what needs me', example: 'Which work is waiting for my input?', query: 'What needs my review?', contextId: null };
  const progress = { id: 'progress', icon: 'nav-workflows', label: 'Follow an incident', example: `Where does ${incident} stand now?`, query: `Explain the current progress of ${incident}.`, contextId: incident };
  const suggestions = {
    understand: [explanation, west ? { id: 'findings', icon: 'nav-insight', label: 'Understand a finding', example: 'What did the configuration checks find?', query: 'What did the configuration checks find for INC-317?', contextId: incident } : { ...progress, label: 'Inspect recorded progress' }],
    check: [west ? changes : { ...explanation, label: 'Inspect incident findings', example: 'Review what the existing jobs have established.' }, west && phase === 'review' ? { id: 'review', icon: 'nav-workflows', label: 'Review a proposed change', example: 'Inspect the path adjustment before deciding.', query: 'Review proposal R-41 for INC-317.', contextId: incident } : attention],
    follow: [progress, west ? { id: 'watch', icon: 'clock', label: 'Set a watch', example: 'Notify me when conditions change.', query: 'Keep watching INC-317 for 2 hours.', contextId: incident } : { id: 'jobs', icon: 'nav-workflows', label: 'View linked jobs', example: `Follow the work contributing to ${incident}.`, query: `Show jobs for ${incident}.`, contextId: incident }],
  }[starterGroup];
  const builder = prepared === 'config' && /recent configuration changes for INC-317 in the last (30 minutes|2 hours)/i.test(query);
  const assessmentWindow = /last 2 hours/i.test(query) ? '120' : '30';
  const focusInput = () => requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(inputRef.current.value.length, inputRef.current.value.length); });
  const prepare = suggestion => {
    setPrepared(suggestion.id);
    setTipsOpen(false);
    onContextChange(suggestion.contextId);
    onChange(suggestion.query);
    focusInput();
  };
  const submit = () => { if (query.trim()) { setPrepared(null); onSubmit(); } };

  return <section className="query-entry" data-compact={compact} aria-labelledby="query-entry-title">
    <header className="query-entry-heading"><span className="query-entry-symbol" aria-hidden="true"><hbr-icon name="nav-agents" size="25px"/></span><h1 id="query-entry-title">Ask about <span>your network.</span></h1></header>
    <div className="query-composer" data-has-draft={Boolean(query.trim())}>
      <label className="query-sr-only" htmlFor="query-composer">Ask Crosswork AI</label>
      <textarea id="query-composer" ref={inputRef} value={query} rows={compact ? 2 : 4} maxLength={2000} placeholder={context ? `Ask a follow-up about ${context.id}…` : 'Describe an issue, explore a finding, or ask for the next step…'} onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }}/>
      {builder && <div className="query-prompt-builder"><span>Compare changes over the</span><select className="query-inline-choice" aria-label="Assessment time window" value={assessmentWindow} onChange={event => { onChange(query.replace(/last (30 minutes|2 hours)/i, event.target.value === '120' ? 'last 2 hours' : 'last 30 minutes')); }}><option value="30">last 30 minutes</option><option value="120">last 2 hours</option></select></div>}
      <footer>
        <div className="query-composer-tools"><span className="query-select-affordance"><hbr-icon name="nav-alerts" size="14px"/><span>Context</span><hbr-icon name="caret-down" size="10px"/><select aria-label="Choose query context" value={context?.id || 'network'} onChange={event => onContextChange(event.target.value === 'network' ? null : event.target.value)}><option value="network">Network context</option>{contexts.map(item => <option key={item.id} value={item.id}>{item.id} · {item.displayScope}</option>)}</select></span>{context && <span className="query-context-chip"><span>{context.id}</span><button type="button" aria-label="Remove incident context" title="Remove incident context" onClick={onClearContext}><hbr-icon name="x" size="12px"/></button></span>}<button type="button" className="query-tool-button" aria-expanded={tipsOpen} aria-controls="query-prompt-tips" onClick={() => setTipsOpen(value => !value)}><hbr-icon name="question" size="14px"/>Prompt tips</button></div>
        <hbr-button size="small" disabled={!query.trim()} onClick={submit} arialabel="Send request"><hbr-icon name="arrow-up" size="18px"/></hbr-button>
      </footer>
      {tipsOpen && <div id="query-prompt-tips" className="query-prompt-tips" role="note"><strong>A useful request has a little context.</strong><p>Describe what to check, name an incident or device, and add a time window when it matters.</p><small>For example: Check configuration changes for INC-317 in the last 30 minutes.</small></div>}
    </div>
    {query.trim() ? <div className="query-draft-actions"><button type="button" onClick={() => { onChange(''); setPrepared(null); inputRef.current?.focus(); }}>Clear draft</button><small className="query-keyboard-hint">Enter to send · Shift+Enter for a new line</small></div> : <div className="query-starter-area"><div className="query-starter-tabs" role="group" aria-label="Explore query starters">{[['understand', 'Understand'], ['check', 'Check'], ['follow', 'Follow']].map(([id, label]) => <button type="button" key={id} aria-pressed={starterGroup === id} onClick={() => setStarterGroup(id)}>{label}</button>)}</div><div className="query-starter-grid" key={starterGroup} aria-label={`${starterGroup} query starters`}>{suggestions.map(suggestion => <button className="query-starter-card" key={suggestion.id} type="button" onClick={() => prepare(suggestion)}><span className="query-starter-icon" aria-hidden="true"><hbr-icon name={suggestion.icon} size="18px"/></span><span><span className="query-starter-label">{suggestion.label}</span><small>{suggestion.example}</small></span><hbr-icon class="query-starter-arrow" name="arrow-right" size="14px"/></button>)}</div></div>}
  </section>;
}
