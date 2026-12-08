import QueryIcon, { queryAgentIcon } from './query-icons.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getQueryIncidentDetail, queryTime } from './query-home-model.js';
import { getThreadCurrentWork } from './conversation-model.js';
import { jobCategory } from '../agent-centric/agent-scale-model.js';
import { getTaskId, JOB_TASKS } from '../agent-centric/agent-job-tasks.js';
import { utilityOptions } from './query-utilities.js';
import assistantSymbol from './assets/cisco-ai-assistant-symbol.svg';

const plain = value => typeof value === 'string' ? value : value?.text || value?.detail || value?.title || '';
const timeLabel = value => typeof value === 'number' ? `${queryTime(value)} UTC` : value || '';
const incidentFor = thread => thread?.context?.incidentId || (thread?.context?.type === 'incident' ? thread.context.id : null);
const isCurrent = model => model?.sourceState === 'current';

function RequestChoices({ intent }) {
  const utility = typeof intent === 'object' && intent?.utility;
  if (!utility) return null;
  const mode = { understand: 'Understand', check: 'Check', follow: 'Follow' }[utility.mode];
  const topic = utilityOptions[utility.mode]?.find(option => option.id === utility.topic)?.label;
  const period = value => value === '120' ? '2 hours' : '30 minutes';
  const choices = [mode, topic, intent.jobId || intent.incidentId, utility.mode === 'check' ? `Last ${period(utility.window)}` : utility.mode === 'follow' && utility.topic === 'watch' ? `${period(utility.duration)} · ${({ worsening: 'Utilization rises', findings: 'New findings or decisions', decision: 'Decision needed' })[utility.watchRule]}` : null].filter(Boolean);
  return <div className="conversation-request-choices" aria-label="Request choices">{choices.map((choice, index) => <span key={`${choice}-${index}`}>{choice}</span>)}</div>;
}

function Status({ state, children }) {
  return <span className="chat-response-status" data-state={state}><i aria-hidden="true"/>{children}</span>;
}

function MessageIdentity({ user, activity }) {
  return <span className="conversation-identity">
    {user ? <hbr-avatar class="conversation-user-avatar" size="small" shape="circle" aria-hidden="true"/> : <img className="conversation-assistant-avatar" src={assistantSymbol} width="24" height="24" alt=""/>}
    <span>{user ? 'You' : activity ? 'Recorded agent activity' : 'Crosswork AI'}</span>
  </span>;
}

/** A receipt describes the decision as recorded, independent of later execution. */
export function DecisionReceipt({ decision }) {
  if (!decision) return null;
  const outcome = { approved: 'Approved', held: 'Held', provided: 'Recorded', enabled: 'Enabled' }[decision.outcome] || 'Recorded';
  return <section className="conversation-decision-receipt" data-decision-category={decision.category} aria-label={`${decision.title} · ${outcome}`}>
    <div className="conversation-receipt-heading"><span><QueryIcon name={decision.category === 'hold' ? 'clock' : 'check-circle'}/><strong>{decision.title}</strong></span><span className="conversation-receipt-outcome">{outcome}</span></div>
    <p className="conversation-receipt-scope">{decision.scope}</p>
    <p className="conversation-receipt-summary">{decision.receiptText}</p>
    <details className="conversation-receipt-details"><summary>Decision details</summary><dl>
      <div><dt>Recorded by</dt><dd>{decision.actor}</dd></div>
      <div><dt>Recorded at</dt><dd>{timeLabel(decision.time)}</dd></div>
      {decision.details?.map((detail, index) => <div key={`${detail.label}-${index}`}><dt>{detail.label}</dt><dd>{detail.value}</dd></div>)}
      <div><dt>Record</dt><dd>{decision.id}</dd></div>
    </dl></details>
  </section>;
}

function JobRows({ jobs = [], model, onOpenContext, onDragContext, focusedJobId, limit = 6 }) {
  return <div className="chat-response-jobs">{jobs.slice(0, limit).map(job => <div key={job.id} className="chat-response-job" data-focused={job.id === focusedJobId} data-chat-job-id={job.id} draggable={Boolean(onDragContext)} onDragStart={event => onDragContext?.(event, { type: 'job', id: job.id })}>
    <span className="chat-response-job-icon" aria-hidden="true"><QueryIcon name={queryAgentIcon(job.agentId)} size={20} /></span>
    <div><button type="button" className="chat-response-job-title" onClick={() => onOpenContext({ type: 'job', id: job.id })}>{job.title}</button><small>{job.id} · {model.agents?.[job.agentId]?.shortName || job.agent}</small></div>
    <Status state={jobCategory(job)}>{job.status}</Status>
  </div>)}</div>;
}

function SourceRecords({ jobs = [], actions = [], label = 'Evidence and sources' }) {
  const sources = [...new Set(jobs.map(job => job.source).filter(Boolean))];
  if (!sources.length && !actions.length) return null;
  return <details className="chat-response-evidence"><summary>{label}</summary>
    {sources.map((source, index) => <div key={`${source}-${index}`} className="chat-response-source"><QueryIcon name="file" /><span>{source}</span></div>)}
    {actions.map((action, index) => <div className="chat-response-source" key={action.id || index}><QueryIcon name="check-circle" /><span><strong>{action.title || action.label || action.id}</strong>{action.time && <small>{action.time}</small>}{action.detail && <p>{action.detail}</p>}<small>{action.source || action.record}</small></span></div>)}
  </details>;
}

function IncidentCard({ detail, model, thread, onOpenContext, onDragContext, recorded = false }) {
  if (!detail) return null;
  const visibleJobs = thread?.focusJobId ? [...detail.jobs].sort((a, b) => Number(b.id === thread.focusJobId) - Number(a.id === thread.focusJobId)) : detail.jobs;
  return <hbr-card class="chat-response-card chat-response-incident">
    <div className="chat-response-heading"><span><QueryIcon name="bell" />{detail.id} · {detail.displayScope}</span><Status state={detail.state}>{detail.displayStateLabel}</Status></div>
    <h3>{detail.displayTitle}</h3><p className="chat-response-summary">{detail.now || detail.finding?.text}</p>
    {detail.metric ? <div className="chat-response-metric"><strong>{detail.metric.before}% <span>→</span> {detail.metric.after}%</strong><span>Comparable five-minute means</span><small>{detail.metric.afterWindow} · {detail.metric.jobId}</small></div> : detail.id === 'INC-317' ? <div className="chat-response-metric"><strong>92<span>%</span></strong><span>Recorded five-minute mean utilization</span><small>08:00–08:05 UTC · C-21</small></div> : detail.finding?.text && <p className="chat-response-finding">{detail.finding.text}</p>}
    <div className="chat-response-stages" aria-label={detail.progress.map(stage => `${stage.title}: ${stage.label}`).join(', ')}>{detail.progress.map(stage => <div key={stage.id} data-state={stage.state}><i/><span>{stage.title}</span><small>{stage.label}</small></div>)}</div>
    {!recorded && <details className="chat-response-activity" open={Boolean(thread?.focusJobId)}><summary>Linked work · {detail.jobs.length} {detail.jobs.length === 1 ? 'job' : 'jobs'}</summary><JobRows jobs={visibleJobs} model={model} onOpenContext={onOpenContext} onDragContext={onDragContext} focusedJobId={thread?.focusJobId} limit={20}/></details>}
    {!recorded && <SourceRecords jobs={detail.jobs}/>}
  </hbr-card>;
}

function FocusedJobCard({ job, model, onOpenContext, onDragContext }) {
  if (!job) return null;
  return <hbr-card class="chat-response-card chat-response-focused-job"><div className="chat-response-heading"><span><QueryIcon name={queryAgentIcon(job.agentId)} size={20} />{job.id}</span><Status state={jobCategory(job)}>{job.status}</Status></div><h3>{job.title}</h3><p className="chat-response-summary">{job.checkpoint || job.finding}</p><small>{job.scope}</small>{job.nextStep && <div className="chat-response-request"><strong>Next step</strong><p>{plain(job.nextStep)}</p></div>}<JobRows jobs={[job]} model={model} onOpenContext={onOpenContext} onDragContext={onDragContext} focusedJobId={job.id}/><SourceRecords jobs={[job]}/></hbr-card>;
}

function ProposalCard({ model, state, live, onAction }) {
  const job = model.jobs?.find(item => item.id === 'R-41');
  const proposal = job?.proposal;
  if (!proposal) return null;
  const currentJob = job.current !== false && isCurrent(model);
  const reviewable = live && currentJob && state.phase === 'review' && !state.held && job.canReview && proposal.available && proposal.reviewable !== false && model.permissions?.reviewChange !== false;
  return <hbr-card class="chat-response-card chat-response-review"><div className="chat-response-heading"><span><QueryIcon name="stack-simple" />R-41 · Version {proposal.version}</span><Status state={reviewable ? 'review' : jobCategory(job)}>{reviewable ? 'Needs your review' : job.status}</Status></div><h3>{reviewable ? 'Review path adjustment' : state.phase === 'approved' ? 'Change authorized' : state.phase === 'executing' ? 'Authorized change in progress' : state.phase === 'verifying' ? 'Change completed' : state.held ? 'Change held' : 'Proposed path adjustment'}</h3><p className="chat-response-summary">{proposal.intent}</p>
    <dl className="chat-response-review-grid"><div><dt>Target</dt><dd>{proposal.targets?.join(', ')}</dd></div><div><dt>Policy</dt><dd>WAN-WEST-PRIMARY</dd></div><div><dt>Limit</dt><dd>1 policy on 1 router</dd></div><div><dt>Authority</dt><dd>{proposal.authority}</dd></div></dl>
    <details className="chat-response-evidence"><summary>Change, validation and rollback</summary><div className="chat-response-diff"><pre>{proposal.changeFrom}</pre><QueryIcon name="arrow-right" /><pre>{proposal.changeTo}</pre></div><ul>{proposal.validation?.map(item => <li key={item}>{item}</li>)}</ul><p>Rollback restores the previous candidate path under the applicable change authority.</p><p>{proposal.validity}</p></details>
    {reviewable ? <div className="chat-response-actions"><hbr-button size="small" onClick={() => onAction({ type: 'AUTHORIZE' })}>Authorize R-41</hbr-button><hbr-button variant="outline" size="small" onClick={() => onAction({ type: 'HOLD' })}>Hold change</hbr-button></div> : <p className="chat-response-record-note">{!live ? 'Recorded proposal. Current work appears above the conversation.' : state.phase === 'approved' ? 'Authorization is effective. No controller operation has been issued.' : state.phase === 'executing' ? 'OP-317 is executing. Completion and recovery remain unconfirmed.' : state.phase === 'verifying' ? 'OP-317 completed. Required verification remains open.' : state.held ? 'This change is held and remains unissued.' : 'This proposal is not available for a decision.'}</p>}
  </hbr-card>;
}

function ConfigurationCard({ model, state, live, onAction, assessmentWindow }) {
  const jobs = model.jobs?.filter(job => ['CFG-402', 'DNT-403'].includes(job.id)) || [];
  return <hbr-card class="chat-response-card"><div className="chat-response-heading"><span><QueryIcon name="gear-six" />Configuration checks</span><small>{jobs[0]?.assessmentPeriod || (assessmentWindow === '120' ? 'Last 2 hours' : 'Last 30 minutes')}</small></div>
    <h3>{jobs.length ? jobs.every(job => jobCategory(job) === 'completed') ? 'A difference is recorded' : state.assessment === 'paused' ? 'Checks paused' : 'Checking approved intent' : 'Gather configuration evidence'}</h3><p className="chat-response-summary">{jobs.length ? jobs[0].checkpoint : 'A read-only comparison can check current configuration against approved intent and authorized change records.'}</p>
    {jobs.length > 0 && <div className="chat-response-jobs">{jobs.map(job => <div className="chat-response-job" key={job.id}><span className="chat-response-job-icon"><QueryIcon name={queryAgentIcon(job.agentId)} size={20} /></span><div><strong>{job.title}</strong><small>{job.id}</small></div><Status state={jobCategory(job)}>{job.status}</Status></div>)}</div>}
    {live && <div className="chat-response-actions">{!jobs.length ? <hbr-button size="small" variant="outline" onClick={() => onAction({ type: 'ASSESS', window: assessmentWindow })}>Start read-only checks</hbr-button> : ['running', 'paused'].includes(state.assessment) && <hbr-button variant="outline" size="small" onClick={() => onAction({ type: 'TOGGLE_ASSESSMENT' })}>{state.assessment === 'paused' ? 'Resume checks' : 'Pause checks'}</hbr-button>}</div>}
    <SourceRecords jobs={jobs}/>
  </hbr-card>;
}

function WatchCard({ state, live, onAction }) {
  const [rule, setRule] = useState('worsening');
  const [duration, setDuration] = useState('120');
  const watch = state.watch;
  const ruleCopy = { worsening: 'Utilization rises by 5 points in 2 consecutive windows', findings: 'A new finding or decision is recorded', decision: 'A new decision is ready' };
  if (watch) return <hbr-card class="chat-response-card chat-response-watch"><div className="chat-response-heading"><span><QueryIcon name="clock" />{watch.id || 'W-08'} · {watch.incidentId || 'INC-317'}</span><Status state={watch.status === 'watching' ? 'running' : 'waiting'}>{({ watching: 'Watching', paused: 'Paused', degraded: 'Telemetry unavailable', expired: 'Expired' })[watch.status] || watch.status}</Status></div><h3>Watch West–Core</h3><p>{watch.notice}</p><dl className="chat-response-review-grid"><div><dt>Notify when</dt><dd>{ruleCopy[watch.rule] || watch.rule}</dd></div><div><dt>Watch window</dt><dd>{watch.expiresAt - watch.startedAt === 30 ? '30 minutes' : '2 hours'} · {queryTime(watch.startedAt)}–{queryTime(watch.expiresAt)} UTC</dd></div></dl><small>Read-only · Telemetry gaps are surfaced separately.</small>{watch.lastWindow && <div className="chat-response-metric"><strong>{watch.lastValue}%</strong><small>Last observation · {watch.lastWindow}</small></div>}{live && watch.status !== 'expired' && <div className="chat-response-actions"><hbr-button variant="outline" size="small" onClick={() => onAction({ type: 'TOGGLE_WATCH' })}>{watch.status === 'paused' ? 'Resume watch' : 'Pause watch'}</hbr-button></div>}</hbr-card>;
  return <hbr-card class="chat-response-card chat-response-watch"><div className="chat-response-heading"><span><QueryIcon name="clock" />Read-only watch</span></div><h3>What should trigger a notification?</h3><p className="chat-response-summary">Choose a condition and duration. Other agent work continues.</p><label className="chat-response-native-field">Notify when<select value={rule} onChange={event => setRule(event.target.value)} disabled={!live}>{Object.entries(ruleCopy).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="chat-response-native-field">Watch for<select value={duration} onChange={event => setDuration(event.target.value)} disabled={!live}><option value="30">30 minutes</option><option value="120">2 hours</option></select></label><small>Telemetry gaps are also surfaced. A watch grants no production-change authority.</small>{live && <div className="chat-response-actions"><hbr-button size="small" onClick={() => onAction({ type: 'START_WATCH', rule, duration })}>Start {duration === '30' ? '30-minute' : '2-hour'} watch</hbr-button></div>}</hbr-card>;
}

function UtilityResponse({ intent, detail, model, onOpenContext, onOpenJobs, onDragContext }) {
  const utility = intent.utility;
  if (!utility) return null;
  const jobs = Array.isArray(intent.jobIds) ? (model.jobs || []).filter(job => intent.jobIds.includes(job.id)) : intent.jobId ? (model.jobs || []).filter(job => job.id === intent.jobId) : detail?.jobs || [];
  const scope = intent.jobId || detail?.id || intent.incidentId;
  const current = intent.current !== false && isCurrent(model);
  const linkedJobs = <JobRows jobs={jobs} model={model} onOpenContext={onOpenContext} onDragContext={onDragContext} limit={6}/>;
  const allJobs = jobs.length > 6 && <div className="chat-response-actions"><hbr-button size="small" variant="text" onClick={() => onOpenJobs({ query: scope })}>View all {jobs.length} jobs<QueryIcon name="arrow-right" slot="suffix" /></hbr-button></div>;
  if (utility.mode === 'check' && ['capacity', 'reachability'].includes(utility.topic)) return <hbr-card class="chat-response-card"><div className="chat-response-heading"><span><QueryIcon name="magnifying-glass" />{scope} · {utility.topic === 'capacity' ? 'Capacity' : 'Reachability'}</span><Status state="waiting">Window unconfirmed</Status></div><h3>{current ? 'Recorded checks' : 'Last-confirmed checks'}</h3><p className="chat-response-summary">The requested {intent.requestedWindow === '120' ? '2 hours' : '30 minutes'} has not been newly assessed. These jobs retain their recorded scope and prerequisites.</p><div className="chat-response-window"><strong>Recorded windows</strong>{intent.recordedWindows?.length ? <span>{intent.recordedWindows.join(' · ')}</span> : <span>No observation window is recorded.</span>}</div>{linkedJobs}{allJobs}<SourceRecords jobs={jobs}/></hbr-card>;
  if (utility.mode === 'understand' && utility.topic === 'evidence') {
    const records = jobs.flatMap(job => (job.observations || []).map(observation => ({ ...observation, jobId: job.id })));
    return <hbr-card class="chat-response-card"><div className="chat-response-heading"><span><QueryIcon name="file" />{scope} · Evidence</span><small>{current ? 'Recorded observations' : 'Last-confirmed observations'}</small></div><h3>{records.length ? 'What the sources show' : 'Available source records'}</h3><div className="chat-response-observations">{records.slice(0, 6).map((record, index) => <div className="chat-response-request" key={record.id || `${record.jobId}-${index}`}><strong>{record.label || 'Recorded observation'}</strong><p>{plain(record)}</p><small>{[record.jobId, record.time, record.source].filter(Boolean).join(' · ')}</small></div>)}</div>{!records.length && <p className="chat-response-summary">No individual observation is recorded here. Linked jobs and source references remain available below.</p>}<details className="chat-response-activity"><summary>Linked work · {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</summary>{linkedJobs}{allJobs}</details><SourceRecords jobs={jobs}/></hbr-card>;
  }
  if (utility.mode === 'understand' && utility.topic === 'blockers') {
    const blockers = jobs.filter(job => ['waiting', 'review'].includes(jobCategory(job)) || /paused|held|needs input|source access/i.test(job.status));
    return <hbr-card class="chat-response-card"><div className="chat-response-heading"><span><QueryIcon name="clock" />{scope} · Blockers</span><small>{current ? 'Current work' : 'Last-confirmed work'}</small></div><h3>{blockers.length ? `${blockers.length} ${blockers.length === 1 ? 'job needs' : 'jobs need'} a prerequisite` : 'No blocker is recorded'}</h3>{!blockers.length && <p className="chat-response-summary">This does not confirm the incident is resolved. Required checks can still be running.</p>}{blockers.slice(0, 6).map(job => <div className="chat-response-request" key={job.id}><div className="chat-response-heading"><strong>{job.id} · {job.title}</strong><Status state={jobCategory(job)}>{job.status}</Status></div><p>{job.checkpoint || job.finding}</p>{job.nextStep && <small>Next: {plain(job.nextStep)}</small>}</div>)}<SourceRecords jobs={blockers}/></hbr-card>;
  }
  if (utility.mode === 'follow' && utility.topic === 'progress') {
    const counts = jobs.reduce((result, job) => { const category = jobCategory(job); result[category] = (result[category] || 0) + 1; return result; }, {});
    const labels = { running: 'Running', waiting: 'Waiting', review: 'Review', completed: 'Complete' };
    const nextSteps = jobs.filter(job => jobCategory(job) !== 'completed' && job.nextStep).slice(0, 3);
    return <hbr-card class="chat-response-card"><div className="chat-response-heading"><span><QueryIcon name="stack-simple" />{scope} · Next steps</span><small>{current ? 'Current work' : 'Last-confirmed work'}</small></div><h3>What happens next</h3><div className="chat-response-counts">{Object.entries(counts).map(([category, count]) => <Status key={category} state={category}>{count} {labels[category] || category}</Status>)}</div>{nextSteps.map(job => <div className="chat-response-request" key={job.id}><strong>{job.id} · {job.title}</strong><p>{plain(job.nextStep)}</p></div>)}{!nextSteps.length && <p className="chat-response-summary">No next step is recorded. Inspect linked work for its latest checkpoint.</p>}<details className="chat-response-activity"><summary>Linked work · {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</summary>{linkedJobs}{allJobs}</details><SourceRecords jobs={jobs}/></hbr-card>;
  }
  return null;
}

function AttentionCard({ model, state, live, onAction, onOpenContext }) {
  const [window, setWindow] = useState(state.metroWindow || '30');
  const jobs = model.jobs?.filter(job => job.canReview) || [];
  const metro = model.jobs?.find(job => job.id === 'REACH-319' && job.status === 'Needs input');
  const watchAlert = live && state.watch?.status === 'degraded';
  return <hbr-card class="chat-response-card"><div className="chat-response-heading"><span><QueryIcon name="bell" />Needs input</span></div><h3>{jobs.length || metro || watchAlert ? 'A few things need your input' : 'No input is currently requested'}</h3>
    {metro && <div className="chat-response-request"><strong>Choose an assessment window</strong><small>Metro East · REACH-319</small><p>Archived-source access remains a separate prerequisite.</p>{live && <><label className="chat-response-native-field">Time window<select value={window} onChange={event => setWindow(event.target.value)}><option value="30">Last 30 minutes</option><option value="120">Last 2 hours</option></select></label><hbr-button variant="outline" size="small" onClick={() => onAction({ type: 'METRO_SCOPE', value: window })}>Continue assessment</hbr-button></>}</div>}
    {jobs.slice(0, 3).map(job => <div className="chat-response-request" key={job.id}><strong>{job.title}</strong><small>{job.incidentId || job.scope}</small>{live && <hbr-button size="small" variant="outline" onClick={() => onOpenContext({ type: 'job', id: job.id })}>Open review context</hbr-button>}</div>)}
    {watchAlert && <div className="chat-response-request"><strong>Watch needs fresh observations</strong><p>{state.watch.notice}</p></div>}
    {!jobs.length && !metro && !watchAlert && <p className="chat-response-summary">Agents continue the work that is already permitted.</p>}
  </hbr-card>;
}

function JobsCard({ model, incidentId, onOpenContext, onOpenJobs, onDragContext }) {
  const [page, setPage] = useState(0), [task, setTask] = useState('all');
  const jobs = (model.jobs || []).filter(job => (!incidentId || job.incidentId === incidentId) && (task === 'all' || getTaskId(job) === task));
  const pages = Math.max(1, Math.ceil(jobs.length / 6)), currentPage = Math.min(page, pages - 1);
  return <hbr-card class="chat-response-card"><div className="chat-response-heading"><span><QueryIcon name="stack-simple" />{incidentId ? `${incidentId} · Linked jobs` : 'Agent jobs'}</span><small>{jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</small></div><label className="chat-response-native-field">Task<select value={task} onChange={event => { setTask(event.target.value); setPage(0); }}><option value="all">All tasks</option>{JOB_TASKS.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    <div className="chat-response-table-wrap"><table className="chat-response-table"><thead><tr><th>Job</th><th>Agent</th><th>Status</th></tr></thead><tbody>{jobs.slice(currentPage * 6, (currentPage + 1) * 6).map(job => <tr key={job.id} draggable={Boolean(onDragContext)} onDragStart={event => onDragContext?.(event, { type: 'job', id: job.id })}><td><button type="button" onClick={() => onOpenContext({ type: 'job', id: job.id })}>{job.title}</button><small>{job.id} · {job.incidentId || job.domainName}</small></td><td>{model.agents?.[job.agentId]?.shortName || job.agent}</td><td><Status state={jobCategory(job)}>{job.status}</Status></td></tr>)}</tbody></table></div>
    {!jobs.length && <p className="chat-response-summary">No recorded jobs match this task.</p>}
    <div className="chat-response-actions"><hbr-button size="small" variant="text" onClick={() => onOpenJobs({ ...(incidentId ? { query: incidentId } : {}), ...(task !== 'all' ? { groupId: task } : {}) })}>Open Jobs manager<QueryIcon name="arrow-right" slot="suffix" /></hbr-button>{pages > 1 && <span className="chat-response-pagination"><hbr-button variant="text" size="small" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} arialabel="Previous jobs">Previous</hbr-button><small>{currentPage + 1} / {pages}</small><hbr-button variant="text" size="small" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)} arialabel="Next jobs">Next</hbr-button></span>}</div>
  </hbr-card>;
}

function RecordedActivity({ model, thread, onOpenContext, onDragContext }) {
  const incidentId = incidentFor(thread);
  const jobs = incidentId ? model.jobs?.filter(job => job.incidentId === incidentId) || [] : model.jobs?.filter(job => job.id === thread.context?.id) || [];
  const jobIds = new Set(jobs.map(job => job.id));
  const actions = (model.actions || []).filter(action => jobIds.has(action.jobId || action.job) || incidentId && action.incidentId === incidentId);
  return <details className="chat-response-activity"><summary>Recorded agent activity · {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</summary><p className="chat-response-summary">These are recorded jobs and source observations, rather than earlier operator messages.</p><JobRows jobs={jobs} model={model} onOpenContext={onOpenContext} onDragContext={onDragContext} limit={30}/><SourceRecords jobs={jobs} actions={actions} label="Source and action records"/></details>;
}

function RichResponse({ message, thread, model, state, live, onAction, onOpenContext, onOpenJobs, onDragContext }) {
  const intent = typeof message.intent === 'string' ? { intent: message.intent } : message.intent || { intent: 'incident' };
  const incidentId = intent.incidentId || incidentFor(thread);
  const detail = incidentId ? getQueryIncidentDetail(model, incidentId) : null;
  const focusedId = intent.jobId || intent.focusJobId || thread.focusJobId || (!incidentId ? thread.context?.id : null);
  const focusedJob = model.jobs?.find(job => job.id === focusedId);
  const showFocusedJob = Boolean(focusedJob && (message.kind === 'context' || message.role === 'activity' || intent.focusJobId || intent.jobId));
  const incidentThread = showFocusedJob ? thread : { ...thread, focusJobId: null };
  if (intent.intent === 'clarify') {
    const messages = {
      'assessment-window': ['Choose time window', 'Choose the last 30 minutes or 2 hours.'],
      scope: ['Choose incident', `Add a recorded incident for ${intent.scope}.`],
      'unavailable-incident': ['Incident not found', `${intent.scope || intent.incidentId} is not available in the sample records. Choose another incident.`],
      'unavailable-job': ['Job not found', `${intent.scope} is not available in the sample records. Choose another job.`],
      'no-linked-incident': ['No linked incident', `${intent.scope} has no recorded incident link. Inspect the job or choose an incident.`],
      'unsupported-action': ['Check available work', 'Inspect the recorded jobs and next step. This sample has no supported change or watch for that scope.'],
      'utility-scope': ['Choose an incident or job', 'Add an incident or job to set the request scope. Your draft and choices are retained.'],
      'utility-options': ['Check request choices', 'Choose a supported request type, time window and watch condition.'],
      'utility-window-conflict': ['Check time window', 'Choose one time window for the request. Your draft and choices are retained.'],
      'no-recorded-check': ['No matching check is recorded', 'No new check has been started. Choose another incident or job to inspect its recorded work.'],
      'stale-context': ['Fresh observations are needed', 'Current scope and source observations must be confirmed before this read-only work can start.'],
      'read-only-permission': ['Read-only work is not permitted', 'This scope does not currently allow a new read-only job. Existing recorded work remains available.'],
    };
    const [title, description] = messages[intent.reason] || ['Add context', 'Add an incident or job to continue.'];
    const alreadyExplained = message.text && ['utility-scope', 'utility-options', 'utility-window-conflict', 'no-recorded-check', 'stale-context', 'read-only-permission'].includes(intent.reason);
    return <hbr-card class="chat-response-card"><h3>{title}</h3>{!alreadyExplained && <p className="chat-response-summary">{description}</p>}</hbr-card>;
  }
  const utilityResponse = UtilityResponse({ intent, detail, model, onOpenContext, onOpenJobs, onDragContext });
  if (utilityResponse) return utilityResponse;
  if (intent.intent === 'job') return focusedJob ? <FocusedJobCard job={focusedJob} model={model} onOpenContext={onOpenContext} onDragContext={onDragContext}/> : <hbr-card class="chat-response-card"><h3>Job unavailable</h3><p>The recorded context could not be found. Choose a job from the canvas.</p></hbr-card>;
  if (intent.intent === 'attention') return <AttentionCard model={model} state={state} live={live} onAction={onAction} onOpenContext={onOpenContext}/>;
  if (intent.intent === 'jobs') return <JobsCard model={model} incidentId={intent.incidentId} onOpenContext={onOpenContext} onOpenJobs={onOpenJobs} onDragContext={onDragContext}/>;
  if (intent.intent === 'config') return <ConfigurationCard model={model} state={state} live={live} onAction={onAction} assessmentWindow={intent.assessmentWindow}/>;
  if (intent.intent === 'review') return model.jobs?.some(job => job.id === 'R-41') ? <ProposalCard model={model} state={state} live={live} onAction={onAction}/> : <IncidentCard detail={detail} model={model} thread={thread} onOpenContext={onOpenContext} onDragContext={onDragContext}/>;
  if (intent.intent === 'watch') return <WatchCard state={state} live={live} onAction={onAction}/>;
  return <>
    {showFocusedJob && <FocusedJobCard job={focusedJob} model={model} onOpenContext={onOpenContext} onDragContext={onDragContext}/>}
    {detail && <IncidentCard detail={detail} model={model} thread={incidentThread} onOpenContext={onOpenContext} onDragContext={onDragContext} recorded={message.kind === 'context' || message.role === 'activity'}/>}
    {detail?.id === 'INC-317' && state.phase === 'review' && (message.kind === 'context' || message.role === 'activity') && model.jobs?.some(job => job.id === 'R-41') && <ProposalCard model={model} state={state} live={live} onAction={onAction}/>}
    {!detail && !focusedJob && <JobsCard model={model} onOpenContext={onOpenContext} onOpenJobs={onOpenJobs} onDragContext={onDragContext}/>}
    {message.kind === 'context' || message.role === 'activity' ? <RecordedActivity model={model} thread={thread} onOpenContext={onOpenContext} onDragContext={onDragContext}/> : null}
  </>;
}

/** Only actual requests are user messages. Recorded agent work is explicitly labeled. */
export function NewThreadControl({ onNew }) {
  return <hbr-button class="query-new-thread" size="small" variant="outline" onClick={onNew} arialabel="New thread" tooltip="New thread"><QueryIcon name="plus" size={20}/></hbr-button>;
}

export default function ConversationChat({ thread, model, state, composer, onAction, onOpenContext, onOpenJobs, onNew, onSelectThread, threads = [], threadControl, onDragContext }) {
  const scroll = useRef(null), messagesRef = useRef(null), bottom = useRef(null), nearBottom = useRef(true), previousThread = useRef(null);
  const [newActivity, setNewActivity] = useState(false), [showEarlier, setShowEarlier] = useState(false);
  const messages = thread?.messages || [];
  const renderedMessages = useRef({ threadId: thread?.id, ids: new Set(messages.map(message => message.id)) });
  const lastId = messages.at(-1)?.id;
  const latestAssistant = messages.findLastIndex(message => message.role !== 'user');
  const latestResponse = messages[latestAssistant];
  const currentWatch = state.watch?.incidentId === incidentFor(thread) ? state.watch : null;
  const showWatchControls = currentWatch && !(latestResponse?.intent?.intent === 'watch' && latestResponse?.kind !== 'receipt');
  const current = useMemo(() => getThreadCurrentWork(model, thread), [model, thread]);
  const visibleMessages = showEarlier || messages.length <= 8 ? messages : messages.slice(-6);
  const earlierCount = messages.length - visibleMessages.length;
  const toLatest = (smooth = false) => {
    const element = scroll.current;
    if (!element) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollTo({ top: element.scrollHeight, behavior: smooth && !reduced ? 'smooth' : 'instant' });
    nearBottom.current = true; setNewActivity(false);
  };
  useEffect(() => {
    renderedMessages.current = { threadId: thread?.id, ids: new Set(messages.map(message => message.id)) };
  }, [thread?.id, lastId]);
  useEffect(() => {
    const changed = previousThread.current !== thread?.id;
    previousThread.current = thread?.id;
    if (changed) { nearBottom.current = true; setShowEarlier(false); }
    if (changed || nearBottom.current) { const frame = requestAnimationFrame(() => toLatest()); return () => cancelAnimationFrame(frame); }
    setNewActivity(true);
  }, [thread?.id, lastId]);
  useEffect(() => {
    const element = messagesRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (!nearBottom.current) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (nearBottom.current) toLatest(); });
    });
    observer.observe(element);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [thread?.id]);
  if (!thread) return null;

  return <section className="conversation-workspace" aria-label="Crosswork AI conversation">
    <header className="conversation-header"><div className="conversation-heading"><span className="conversation-kicker">Conversation{thread.context?.id && <> · {thread.context.id}</>}{thread.focusJobId && thread.focusJobId !== thread.context?.id && <hbr-tag class="conversation-focus-job" sentiment="info" size="small">Job {thread.focusJobId}</hbr-tag>}</span><h2 id="conversation-title" tabIndex={-1}>{thread.title}</h2></div><div className="conversation-header-actions">{threadControl}<NewThreadControl onNew={onNew}/></div></header>
    {current && <div className="conversation-current-work" data-state={current.state} role="status"><span className="conversation-current-icon"><QueryIcon name={current.state === 'review' ? 'bell' : current.state === 'waiting' ? 'clock' : current.state === 'completed' ? 'check-circle' : 'arrows-clockwise'} /></span><div><small>{current.awaiting === 'you' ? 'Awaiting your input' : current.awaiting === 'information' ? 'Awaiting information' : current.state === 'completed' ? 'Recorded outcome' : 'Agents working'}</small><strong>{current.title}</strong><span>{current.detail}</span></div>{Number.isFinite(current.jobCount) && <small>{current.jobCount} {current.jobCount === 1 ? 'job' : 'jobs'}</small>}</div>}
    {showWatchControls && <div className="conversation-live-watch" aria-label="Current watch"><QueryIcon name="clock"/><span>Watch {currentWatch.id} · {({ watching: 'Watching', paused: 'Paused', degraded: 'Telemetry unavailable', expired: 'Expired' })[currentWatch.status] || currentWatch.status}</span><small>Until {queryTime(currentWatch.expiresAt)} UTC</small>{currentWatch.status !== 'expired' && <hbr-button variant="text" size="small" onClick={() => onAction({ type: 'TOGGLE_WATCH' })}>{currentWatch.status === 'paused' ? 'Resume watch' : 'Pause watch'}</hbr-button>}</div>}
    <div ref={scroll} className="conversation-scroll" aria-label="Conversation messages" onScroll={() => { const element = scroll.current; nearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100; if (nearBottom.current) setNewActivity(false); }}>
      {earlierCount > 0 && <div className="conversation-earlier"><hbr-button variant="text" size="small" onClick={() => { const before = scroll.current?.scrollHeight || 0; setShowEarlier(true); requestAnimationFrame(() => { if (scroll.current) scroll.current.scrollTop += scroll.current.scrollHeight - before; }); }}>Show {earlierCount} earlier {earlierCount === 1 ? 'message' : 'messages'}</hbr-button></div>}
      <div ref={messagesRef} className="conversation-messages">{visibleMessages.map(message => {
        const receipt = message.kind === 'receipt' && Boolean(message.decision);
        const index = messages.indexOf(message), live = index === latestAssistant && !receipt;
        const captured = message.model || model;
        const responseModel = live ? model : captured;
        const responseThread = live ? thread : { ...thread, focusJobId: message.snapshot?.focusJobId || null };
        const responseState = live ? state : message.state || captured.queryBackendState || { ...state, phase: captured.queryPhase || 'monitoring', held: Boolean(captured.queryHeld), assessment: captured.jobs?.some(job => job.id === 'CFG-402') ? 'complete' : 'none', watch: message.state?.watch || null };
        const activity = message.role === 'activity';
        const recordedSeed = activity && message.kind === 'context' && !live;
        const rich = message.role !== 'user' && (receipt ? <DecisionReceipt decision={message.decision}/> : <RichResponse message={message} thread={responseThread} model={responseModel} state={responseState} live={live} onAction={onAction} onOpenContext={onOpenContext} onOpenJobs={onOpenJobs} onDragContext={onDragContext}/>);
        const recordedJobCount = message.snapshot?.jobs?.length || 0;
        return <article key={message.id} className="conversation-message" aria-label={message.role === 'user' ? message.kind === 'decision' ? 'Your decision' : 'Your message' : activity ? 'Recorded agent activity' : receipt ? 'Decision recorded by Crosswork AI' : 'Crosswork AI response'} data-role={message.role} data-kind={message.kind} data-enter={renderedMessages.current.threadId === thread.id && !renderedMessages.current.ids.has(message.id)}>
          <div className="conversation-meta"><MessageIdentity user={message.role === 'user'} activity={activity}/>{message.kind === 'decision' ? <small className="conversation-turn-note">Decision</small> : receipt ? <small className="conversation-turn-note">Decision recorded</small> : message.role !== 'user' && !live ? <small className="conversation-turn-note">Recorded</small> : null}<time>{timeLabel(message.time || captured.observedAt)}</time></div>
          <hbr-chat-message variant={message.role === 'user' ? 'user' : 'assistant'}><div className="conversation-message-content">{message.text && !(activity && message.text === 'Recorded agent activity') && !(receipt && message.text === message.decision.receiptText) && <p className="conversation-message-text">{message.text}</p>}{message.role === 'user' && <RequestChoices intent={message.intent}/>}{recordedSeed ? <details className="conversation-recorded-history chat-response-activity"><summary>Recorded agent activity · {recordedJobCount} {recordedJobCount === 1 ? 'job' : 'jobs'}</summary>{rich}</details> : rich}</div></hbr-chat-message>
        </article>;
      })}</div><div ref={bottom} className="conversation-bottom"/>
    </div>
    {newActivity && <div className="conversation-new-activity"><hbr-button size="small" variant="outline" onClick={() => toLatest(true)}>New activity<QueryIcon name="arrow-down" slot="suffix"/></hbr-button></div>}
    <div className="conversation-composer"><span className="conversation-composer-label">Your message</span>{composer}</div>
  </section>;
}
