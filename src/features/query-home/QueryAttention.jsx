import QueryIcon from './query-icons.jsx';
export function AttentionCue({ count, open, onToggle }) {
  if (!count) return null;
  return <button className="query-rail-attention" type="button" aria-expanded={open} aria-controls="query-attention-requests" aria-label={`${open ? 'Hide' : 'View'} ${count} ${count === 1 ? 'item' : 'items'} needing your input`} onClick={onToggle}><QueryIcon name="bell" /><span>Needs input</span><strong>{count}</strong></button>;
}

export default function QueryAttention({ open, needsInput, metroNeedsScope, metroWindow, onWindow, onContinue, decisions, onReview, watchAlert, watch, onInspectWatch, onAllReviews }) {
  if (!open || !needsInput) return null;
  return <section id="query-attention-requests" className="query-attention-list" data-rail="true" aria-label="Work needing your input">
    {metroNeedsScope && <div className="query-attention-item"><div><strong>Choose an assessment window</strong><small>Metro East · Reachability investigation</small></div><hbr-select label="Time window" size="small" value={metroWindow} onhbr-change={event => onWindow(event.currentTarget.value)}><hbr-option value="30">Last 30 minutes</hbr-option><hbr-option value="120">Last 2 hours</hbr-option></hbr-select><hbr-button variant="outline" size="small" onClick={onContinue}>Continue</hbr-button></div>}
    {decisions.slice(0, 2).map(job => <div key={job.id} className="query-attention-item"><div><strong>{job.title}</strong><small>{job.incidentId || job.scope} · Review required</small></div><hbr-button size="small" variant="outline" onClick={() => onReview(job)}>Review</hbr-button></div>)}
    {watchAlert && <div className="query-attention-item"><div><strong>{watch?.status === 'degraded' ? 'Watch needs fresh observations' : 'Watch detected sustained worsening'}</strong><small>W-08 · INC-317</small></div><hbr-button variant="text" size="small" onClick={onInspectWatch}>Inspect watch</hbr-button></div>}
    {decisions.length > 2 && <hbr-button variant="text" size="small" onClick={onAllReviews}>View all reviews</hbr-button>}
    {!needsInput && <div className="query-attention-item"><div><strong>No input needed</strong><small>Agents continue their permitted work.</small></div></div>}
  </section>;
}
