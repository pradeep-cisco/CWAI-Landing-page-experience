import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { EXPLORATION_OPTIONS, explorationLabel } from '../explorations/options.js';
import JobsManager from '../agent-centric/JobsManager.jsx';
import AgentJobInspector from '../agent-centric/AgentJobInspector.jsx';
import { getWorkGroups } from '../agent-centric/agent-job-groups.js';
import { summarizeJobs, jobCategory } from '../agent-centric/agent-scale-model.js';
import { buildJobsPath, parseJobsQuery } from '../agent-centric/jobs-navigation.js';
import { createQueryState, queryReducer, buildQuerySnapshot, getQueryIncidents, getQueryIncidentDetail, resolveQuery } from './query-home-model.js';
import QueryComposer from './QueryComposer.jsx';
import QueryAttention, { AttentionCue } from './QueryAttention.jsx';
import pauseIcon from '../../../vendor/harbor-elements/dist/harbor-elements/icons/cohesion/svg/pause-circle.svg?raw';
import playIcon from '../../../vendor/harbor-elements/dist/harbor-elements/icons/cohesion/svg/play-circle.svg?raw';
import './query-home.css';

const HOME = '/network-monitoring?exploration=query-based';
const num = value => Number(value || 0).toLocaleString('en-US');
const clock = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const motionAllowed = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const queryJobsPath = query => buildJobsPath(query).replace('exploration=agent-centric', 'exploration=query-based');

function Status({ state, children }) { return <span className="query-status" data-state={state}><i aria-hidden="true"/>{children}</span>; }
function Stages({ progress = [] }) { return <div className="query-incident-stage" aria-label={progress.map(item => `${item.title}: ${item.label}`).join(', ')}>{progress.map(stage => <span key={stage.id} data-state={stage.state} title={`${stage.title}: ${stage.label}`}><i/><small>{stage.title}</small></span>)}</div>; }

function PreviewControls({ visible, setVisible, onSwitch, onAdvance, onReset, canAdvance, playing, setPlaying, watch, onWatchEvent }) {
  return createPortal(visible ? <div className="wan-review-controller query-preview-controls" data-preview-controls="true" data-iteration-cue="05" aria-label="Preview controls. Viewing 05 · Query-based">
    <hbr-dropdown hoist menu placement="top-start" distance="12"><hbr-button slot="trigger" variant="outline" size="small" caret arialabel="Switch exploration">05 · Query-based</hbr-button><hbr-menu onhbr-select={event => onSwitch(event.detail?.item?.value || event.detail?.item?.getAttribute?.('value'))}>{EXPLORATION_OPTIONS.map(option => <hbr-menu-item key={option.id} value={option.id}>{explorationLabel(option)}</hbr-menu-item>)}</hbr-menu></hbr-dropdown>
    <span className="wan-review-label">Simulated</span><hbr-button variant="text" size="small" disabled={!canAdvance} onClick={() => setPlaying(value => !value)}>{playing ? 'Pause story' : 'Play story'}</hbr-button><hbr-button variant="outline" size="small" disabled={!canAdvance} onClick={onAdvance}>Next update</hbr-button>{watch && !['paused', 'expired'].includes(watch.status) && <hbr-dropdown hoist menu placement="top-start"><hbr-button slot="trigger" variant="text" size="small" caret>Watch event</hbr-button><hbr-menu onhbr-select={event => onWatchEvent(event.detail?.item?.value || event.detail?.item?.getAttribute?.('value'))}><hbr-menu-item value="observe">Fresh observation</hbr-menu-item><hbr-menu-item value="gap">Telemetry unavailable</hbr-menu-item><hbr-menu-item value="expire">Watch expires</hbr-menu-item></hbr-menu></hbr-dropdown>}<hbr-button variant="text" size="small" onClick={onReset}>Reset</hbr-button><hbr-button variant="text" size="small" onClick={() => setVisible(false)}>Hide</hbr-button>
  </div> : <hbr-button className="wan-review-reopen query-preview-reopen" size="small" variant="outline" onClick={() => setVisible(true)} arialabel="Open preview controls. Viewing 05 · Query-based">Preview · 05 · Query-based</hbr-button>, document.body);
}

function IncidentFeed({ incidents, model, onSelect, feedTick, paused, setPaused, reading, setReading, page, setPage, attentionCue, attentionPanel }) {
  const size = 4, pages = Math.max(1, Math.ceil(incidents.length / size));
  const currentPage = Math.min(page, pages - 1);
  return <aside className="query-incident-rail" aria-label="Active incidents" onMouseEnter={() => setReading(true)} onMouseLeave={() => setReading(false)} onFocusCapture={() => setReading(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setReading(false); }}>
    <header className="query-rail-header"><div className="query-rail-heading"><h2>Incidents <span>{incidents.length}</span></h2>{attentionCue}</div><hbr-button size="small" variant="text" onClick={() => setPaused(value => !value)} arialabel={paused ? 'Resume incident feed' : 'Pause incident feed'}><span className="query-feed-transport" aria-hidden="true" dangerouslySetInnerHTML={{ __html: paused ? playIcon : pauseIcon }}/></hbr-button></header>
    {attentionPanel}
    <div className="query-incident-list">{incidents.slice(currentPage * size, (currentPage + 1) * size).map(incident => {
      const detail = getQueryIncidentDetail(model, incident.id);
      const jobs = detail?.jobs || [];
      const activeJobs = jobs.filter(job => jobCategory(job) !== 'completed');
      const members = activeJobs.length ? activeJobs : jobs;
      const job = members[feedTick % Math.max(1, members.length)];
      return <button className="query-incident-card" key={incident.id} onClick={() => onSelect(incident.id)} aria-label={`Open ${incident.id}: ${incident.displayTitle}`} data-attention={incident.actionRequired}>
        <div className="query-incident-meta"><span>{incident.id} · {incident.displayScope}</span><hbr-icon name="arrow-right" size="14px"/></div>
        <div className="query-incident-title"><h3>{incident.displayTitle}</h3><Status state={incident.state}>{incident.displayStateLabel}</Status></div>
        <Stages progress={detail?.progress}/>
        {job && <div className="query-incident-activity" title={`${job.id} · ${job.checkpoint}`}><span className="query-live-dot" data-paused={paused || reading || jobCategory(job) === 'completed'}/><span className="query-feed-update" key={job.id}>{job.title}</span><small>{jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</small></div>}
      </button>;
    })}</div>
    {!incidents.length && <div className="query-empty"><hbr-icon name="check-circle" size="24px"/><h3>No active incidents</h3><p>Agent work remains available in Jobs.</p></div>}
    {pages > 1 && <div className="query-feed-pagination"><small>{currentPage * size + 1}–{Math.min((currentPage + 1) * size, incidents.length)} of {incidents.length}</small><div><hbr-button variant="text" size="small" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} arialabel="Previous incidents"><hbr-icon name="arrow-left" size="14px"/></hbr-button><hbr-button variant="text" size="small" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)} arialabel="Next incidents"><hbr-icon name="arrow-right" size="14px"/></hbr-button></div></div>}
    <p className="query-readonly">Sample activity · UTC</p>
  </aside>;
}

function Watch({ watch, setup, setSetup, dispatch }) {
  const [rule, setRule] = useState('worsening');
  if (!watch && !setup) return null;
  if (watch) return <section className="query-watch query-detail-section"><div className="query-answer-top"><h3>Watch</h3><Status state={watch.status === 'watching' ? 'running' : 'waiting'}>{({ watching: 'Watching', paused: 'Paused', degraded: 'Telemetry unavailable', expired: 'Expired' })[watch.status]}</Status></div><p>{watch.notice || 'Awaiting fresh observations.'}</p><small>W-08 · Until {clock(watch.expiresAt)} UTC</small>{watch.lastWindow && <small>Last observation: {watch.lastValue}% · {watch.lastWindow}</small>}{watch.status !== 'expired' && <div className="query-response-actions"><hbr-button variant="text" size="small" onClick={() => dispatch({ type: 'TOGGLE_WATCH' })}>{watch.status === 'paused' ? 'Resume watch' : 'Pause watch'}</hbr-button></div>}</section>;
  return <section className="query-watch query-detail-section"><h3>Watch for 2 hours</h3><p>Notify when conditions change. Other agent work continues.</p><hbr-select label="Notify when" size="small" value={rule} onhbr-change={event => setRule(event.currentTarget.value)}><hbr-option value="worsening">Utilization rises by 5 points in 2 windows</hbr-option><hbr-option value="findings">New finding or decision</hbr-option></hbr-select><small>Also notify when fresh telemetry is unavailable.</small><div className="query-response-actions"><hbr-button size="small" onClick={() => { dispatch({ type: 'START_WATCH', rule }); setSetup(false); }}>Start watch</hbr-button><hbr-button variant="text" size="small" onClick={() => setSetup(false)}>Cancel</hbr-button></div></section>;
}

function IncidentDetail({ detail, state, model, dispatch, onClose, onJob, onAsk, reviewOpen, setReviewOpen, watchSetup, setWatchSetup, incidentIds, onSelect, attentionCue, attentionPanel }) {
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [detail?.id]);
  if (!detail) return null;
  const west = detail.id === 'INC-317';
  const proposal = detail.jobs.find(job => job.id === 'R-41')?.proposal;
  const index = incidentIds.indexOf(detail.id);
  return <aside className="query-incident-rail query-incident-detail" aria-label={`${detail.id} incident details`}>
    <header className="query-detail-header"><div className="query-rail-heading"><hbr-button variant="text" size="small" onClick={onClose}><hbr-icon name="arrow-left" slot="prefix" size="14px"/>Incidents</hbr-button>{attentionCue}</div><div><hbr-button size="small" variant="text" disabled={index <= 0} onClick={() => onSelect(incidentIds[index - 1])} arialabel="Previous incident"><hbr-icon name="arrow-left" size="14px"/></hbr-button><hbr-button size="small" variant="text" disabled={index < 0 || index >= incidentIds.length - 1} onClick={() => onSelect(incidentIds[index + 1])} arialabel="Next incident"><hbr-icon name="arrow-right" size="14px"/></hbr-button><hbr-button size="small" variant="text" onClick={onClose} arialabel="Close incident details"><hbr-icon name="x" size="16px"/></hbr-button></div></header>
    {attentionPanel}
    <div className="query-detail-scroll"><div className="query-detail-summary"><span className="query-kicker">{detail.id} · {detail.displayScope}</span><h2 ref={heading} tabIndex={-1}>{detail.displayTitle}</h2><Status state={detail.state}>{detail.displayStateLabel}</Status><p>{detail.finding?.text || detail.now}</p><small>{detail.finding?.source || detail.observedAt}</small></div>
      <Stages progress={detail.progress}/>
      {west && state.phase === 'review' && <section className="query-detail-section query-review"><div className="query-answer-top"><h3>{state.held ? 'Change held' : 'Review path adjustment'}</h3><hbr-icon name="nav-workflows" size="20px"/></div><p>R-41 · Version 1 · Production change</p>{!reviewOpen ? <hbr-button variant="outline" size="small" onClick={() => setReviewOpen(true)}>Review proposal</hbr-button> : <><dl className="query-review-grid"><div><dt>Target</dt><dd>XR-WEST-0129</dd></div><div><dt>Policy</dt><dd>WAN-WEST-PRIMARY</dd></div><div><dt>Change</dt><dd>Prefer validated alternate path</dd></div><div><dt>Limit</dt><dd>1 policy on 1 router</dd></div></dl><details><summary>Evidence and rollback</summary><p>{proposal?.validation?.join(' ') || 'C-21, C-22 and C-23 support this bounded path adjustment.'}</p><p>Restore the previous candidate path under the applicable change authority.</p></details><p className="query-detail-note">Approval applies only to R-41 version 1 and its stated target.</p><div className="query-response-actions"><hbr-button size="small" disabled={state.held} onClick={() => dispatch({ type: 'AUTHORIZE' })}>Authorize R-41</hbr-button><hbr-button variant="outline" size="small" disabled={state.held} onClick={() => dispatch({ type: 'HOLD' })}>Hold change</hbr-button></div></>}</section>}
      {west && ['approved', 'executing', 'verifying'].includes(state.phase) && <div className="query-detail-note"><hbr-icon name={state.phase === 'approved' ? 'clock' : 'check-circle'} size="18px"/><span>{state.phase === 'approved' ? 'R-41 v1 authorized. No controller operation issued yet.' : state.phase === 'executing' ? 'OP-317 is executing. Recovery remains unverified.' : 'OP-317 complete. Routing stability still needs verification.'}</span></div>}
      <section className="query-detail-section"><div className="query-answer-top"><h3>Linked jobs</h3><span>{detail.jobs.length}</span></div><div className="query-detail-jobs">{detail.jobs.map(job => <button className="query-detail-job" key={job.id} onClick={() => onJob(job)}><span className="query-task-icon"><hbr-icon name={model.agents[job.agentId]?.icon || 'nav-workflows'} size="17px"/></span><span><strong>{job.title}</strong><small>{job.id} · {model.agents[job.agentId]?.shortName || job.agent}</small></span><Status state={jobCategory(job)}>{job.status}</Status></button>)}</div></section>
      {west && <Watch watch={state.watch} setup={watchSetup} setSetup={setWatchSetup} dispatch={dispatch}/>}
      <div className="query-response-actions"><hbr-button variant="outline" size="small" onClick={() => onAsk(detail.id)}>Ask about incident</hbr-button>{west && !state.watch && !watchSetup && <hbr-button variant="text" size="small" onClick={() => setWatchSetup(true)}>Keep watching</hbr-button>}</div>
      <p className="query-readonly">Incident stays open until its resolution criteria are met.</p>
    </div>
  </aside>;
}

function JobsLaunch({ groups, counts, onOpen }) {
  return <section className="query-jobs-launch query-jobs-strip" aria-labelledby="query-jobs-title"><header><div className="query-jobs-strip-title"><hbr-icon name="nav-workflows" size="18px"/><h2 id="query-jobs-title">Jobs <span>{num(counts.total)}</span></h2></div><div className="query-jobs-status">{counts.running > 0 && <Status state="running">{counts.running} running</Status>}{counts.review > 0 && <Status state="review">{counts.review} need review</Status>}</div><div className="query-jobs-links"><span className="query-select-affordance"><span>Browse tasks</span><hbr-icon name="caret-down" size="10px"/><select aria-label="Browse Jobs by task" value="" onChange={event => { if (event.target.value) onOpen({ groupId: event.target.value }); }}><option value="">Browse tasks</option>{groups.map(group => <option key={group.id} value={group.id}>{group.title} · {group.count}</option>)}</select></span><Link to={queryJobsPath()} onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey) { event.preventDefault(); onOpen({}); } }}>All jobs<hbr-icon name="arrow-right" size="14px"/></Link></div></header></section>;
}

export default function QueryHome({ active = true, page = 'home', routeSearch = '', onNavigate, onSwitchExploration }) {
  const [state, dispatch] = useReducer(queryReducer, undefined, createQueryState);
  const [query, setQuery] = useState(''), [response, setResponse] = useState(null), [selectedId, setSelectedId] = useState(null), [queryContextId, setQueryContextId] = useState(null);
  const [reviewOpen, setReviewOpen] = useState(false), [watchSetup, setWatchSetup] = useState(false), [previewVisible, setPreviewVisible] = useState(false), [playing, setPlaying] = useState(false);
  const [feedTick, setFeedTick] = useState(0), [feedPaused, setFeedPaused] = useState(false), [feedReading, setFeedReading] = useState(false), [incidentPage, setIncidentPage] = useState(0), [attentionOpen, setAttentionOpen] = useState(false), [metroWindow, setMetroWindow] = useState('30');
  const input = useRef(null), result = useRef(null), incidentOrder = useRef([]);
  const model = useMemo(() => buildQuerySnapshot(state), [state]);
  const incidents = useMemo(() => {
    const records = getQueryIncidents(model);
    if (!incidentOrder.current.length) incidentOrder.current = records.map(incident => incident.id);
    return [...records].sort((a, b) => incidentOrder.current.indexOf(a.id) - incidentOrder.current.indexOf(b.id));
  }, [model]);
  const groups = useMemo(() => getWorkGroups(model.jobs, model.issues).allGroups, [model]);
  const counts = summarizeJobs(model.jobs);
  const detail = selectedId ? getQueryIncidentDetail(model, selectedId) : null;
  const managerQuery = useMemo(() => parseJobsQuery(routeSearch), [routeSearch]);
  const selectedJob = page === 'jobs' && managerQuery.jobId ? model.jobs.find(job => job.id === managerQuery.jobId) : null;
  const decisions = model.jobs.filter(job => job.canReview);
  const watchAlert = state.watch?.status === 'degraded' || (state.watch?.status === 'watching' && state.watch?.rule === 'worsening' && state.watch?.consecutive >= 2);
  const needsInput = decisions.length + Number(state.metroNeedsScope) + Number(Boolean(watchAlert));
  const canAdvance = ['monitoring', 'approved', 'executing'].includes(state.phase) || state.assessment === 'running';

  useEffect(() => {
    if (!active || page !== 'home' || feedPaused || feedReading || !motionAllowed()) return;
    const timer = setInterval(() => { if (!document.hidden) setFeedTick(tick => tick + 1); }, 6800);
    return () => clearInterval(timer);
  }, [active, page, feedPaused, feedReading]);
  useEffect(() => {
    if (!active || !playing || !canAdvance || document.hidden) return;
    const timer = setTimeout(() => dispatch({ type: 'ADVANCE' }), state.phase === 'approved' ? 3000 : 6200);
    return () => clearTimeout(timer);
  }, [active, playing, canAdvance, state.phase, state.assessment]);
  useEffect(() => { if (!canAdvance) setPlaying(false); }, [canAdvance]);
  useEffect(() => {
    if (!active || page !== 'jobs') return;
    const frame = requestAnimationFrame(() => { const title = document.getElementById('agent-jobs-manager-title'); title?.focus({ preventScroll: true }); title?.scrollIntoView({ block: 'start' }); });
    return () => cancelAnimationFrame(frame);
  }, [active, page]);
  useEffect(() => { if (active && response && result.current && motionAllowed()) { const animation = result.current.animate([{ opacity: .45, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 240, easing: 'ease-out' }); return () => animation.cancel(); } }, [response, active]);
  useEffect(() => {
    if (!active || !selectedId) return;
    const escape = event => { if (event.key === 'Escape' && !event.defaultPrevented) { setSelectedId(null); requestAnimationFrame(() => document.getElementById('query-composer')?.focus()); } };
    window.addEventListener('keydown', escape); return () => window.removeEventListener('keydown', escape);
  }, [active, selectedId]);

  if (!active) return null;
  const openJobs = values => onNavigate(queryJobsPath(values));
  const openIncident = id => { setQueryContextId(id); setSelectedId(id); setReviewOpen(false); setFeedReading(false); };
  const submit = value => {
    const request = String(value ?? query).trim();
    if (!request) return;
    let intent = resolveQuery(request, queryContextId);
    if (intent.incidentId && !model.incidents.some(incident => incident.id === intent.incidentId)) intent = { intent: 'clarify', reason: 'unavailable-incident', scope: intent.incidentId };
    dispatch({ type: 'QUERY', query: request, incidentId: intent.incidentId || queryContextId });
    setQuery('');
    if (intent.intent === 'jobs') { openJobs(intent.incidentId ? { query: intent.incidentId } : {}); return; }
    if (intent.intent === 'attention') setAttentionOpen(true);
    if (intent.intent !== 'clarify' && (intent.incidentId || ['config', 'watch', 'review'].includes(intent.intent))) openIncident(intent.incidentId || queryContextId || 'INC-317');
    if (intent.intent === 'review') setReviewOpen(true);
    if (intent.intent === 'watch') setWatchSetup(true);
    setResponse({ ...intent, request });
  };
  const responseIncident = getQueryIncidentDetail(model, response?.incidentId || selectedId || 'INC-317');
  const assessmentRunning = ['running', 'paused'].includes(state.assessment);
  const goHome = () => onNavigate(HOME);
  const reset = () => { if (page === 'jobs') goHome(); setFeedTick(0); setFeedReading(false); setFeedPaused(false); setIncidentPage(0); setMetroWindow('30'); dispatch({ type: 'RESET' }); setResponse(null); setSelectedId(null); setQueryContextId(null); setAttentionOpen(false); setWatchSetup(false); setReviewOpen(false); setPlaying(false); setQuery(''); };

  const attentionCue = <AttentionCue count={needsInput} open={attentionOpen} onToggle={() => setAttentionOpen(value => !value)}/>;
  const attentionPanel = <QueryAttention open={attentionOpen} needsInput={needsInput} metroNeedsScope={state.metroNeedsScope} metroWindow={metroWindow} onWindow={setMetroWindow} onContinue={() => dispatch({ type: 'METRO_SCOPE', value: metroWindow })} decisions={decisions} onReview={job => { if (job.id === 'R-41') { openIncident('INC-317'); setReviewOpen(true); } else openJobs({ jobId: job.id }); }} watchAlert={watchAlert} watch={state.watch} onInspectWatch={() => openIncident('INC-317')} onAllReviews={() => openJobs({ status: 'review' })}/>;

  return <section className="query-home" data-detail-open={Boolean(detail || selectedJob)} data-has-response={Boolean(response)} data-feed-paused={feedPaused || feedReading} aria-label="Query-based Crosswork AI home">
    {page === 'jobs' ? <div className="query-home-layout query-manager-layout"><div className="query-home-main"><JobsManager model={model} query={managerQuery} onQueryChange={openJobs} onInspect={job => openJobs({ ...managerQuery, jobId: job.id })} onHome={goHome} homePath={HOME} buildPath={queryJobsPath} selectedJobId={selectedJob?.id} onStartJob={() => { goHome(); setResponse(null); setSelectedId(null); setQueryContextId(null); requestAnimationFrame(() => input.current?.focus()); }}/></div>{selectedJob && <aside className="query-incident-rail query-job-dock"><header className="query-detail-header"><h2>Job details</h2><hbr-button size="small" variant="text" onClick={() => openJobs({ ...managerQuery, jobId: '' })} arialabel="Close job details"><hbr-icon name="x"/></hbr-button></header><AgentJobInspector job={selectedJob} model={model} onOpenIncident={id => { goHome(); openIncident(typeof id === 'string' ? id : selectedJob.incidentId); }} onReview={selectedJob.id === 'R-41' ? () => { goHome(); openIncident('INC-317'); setReviewOpen(true); } : undefined}/></aside>}</div> : <>
      <div className="query-home-layout"><div className="query-home-main">
        <QueryComposer query={query} onChange={setQuery} onSubmit={() => submit()} context={queryContextId ? getQueryIncidentDetail(model, queryContextId) : null} contexts={incidents} onContextChange={setQueryContextId} onClearContext={() => setQueryContextId(null)} inputRef={input} compact={Boolean(response)} phase={state.phase}/>
        {response && <section ref={result} className="query-answer" aria-label="Crosswork AI response"><div className="query-answer-top"><span className="query-request">{response.request}</span><hbr-button variant="text" size="small" onClick={() => { setResponse(null); setSelectedId(null); setQueryContextId(null); setWatchSetup(false); }} arialabel="Return to query home"><hbr-icon name="x" size="15px"/></hbr-button></div><hbr-chat-message variant="assistant"><div className="query-answer-content"><div className="query-answer-title"><hbr-icon name="sparkle" size="20px"/><strong>Crosswork AI</strong><span>{['attention', 'clarify'].includes(response.intent) ? 'Ongoing work' : responseIncident?.id || 'Ongoing work'}</span></div>
          {response.intent === 'clarify' ? <><h2>Which work should this use?</h2><p>{response.reason === 'assessment-window' ? 'Choose a 30-minute or 2-hour window for these configuration checks.' : response.reason === 'scope' ? `Select a recorded incident for ${response.scope}. This sample won't apply West–Core findings to another scope.` : response.reason === 'unavailable-incident' ? `${response.scope} isn't available in these sample records. Choose a listed incident to continue.` : response.reason === 'unsupported-action' ? 'Inspect the selected incident’s linked jobs for its recorded scope and next step.' : 'Choose an incident to set the scope for this sample experience.'}</p><hbr-button variant="outline" size="small" onClick={() => submit('Explain INC-317')}>West–Core · INC-317</hbr-button></> : response.intent === 'attention' ? <><h2>{needsInput ? 'A few things need your input' : 'No decisions waiting'}</h2><p>{needsInput ? 'Review the requests beside Incidents. Agents continue the work that is already permitted.' : 'Existing investigations continue. Follow them from Incidents or Jobs.'}</p></> : <>
            <h2>{responseIncident?.displayTitle || 'Follow ongoing work'}</h2><p>{response.intent === 'config' ? state.assessment === 'none' ? 'No configuration assessment is linked yet. Start a read-only comparison.' : state.assessment === 'complete' ? 'A configuration difference was found. Its contribution to this incident remains unconfirmed.' : state.assessment === 'paused' ? 'The additional configuration assessment is paused. Existing capacity checks continue.' : 'Configuration checks are linked to the same incident. Existing checks are reused.' : response.intent === 'watch' ? state.watch ? `A read-only watch follows INC-317 until ${clock(state.watch.expiresAt)} UTC. Its observations appear in the incident panel.` : 'Choose what should trigger a notification in the incident panel.' : state.phase === 'verifying' && responseIncident?.id === 'INC-317' ? 'Utilization improved after the change. Routing-stability verification is still running.' : responseIncident?.finding?.text || responseIncident?.now}</p>
            {responseIncident?.id === 'INC-317' && <div className="query-evidence-mini"><div><span className="query-metric">{state.phase === 'verifying' ? '68%' : '92%'}</span><small>{state.phase === 'verifying' ? 'Post-change mean' : 'Observed utilization'}</small></div><div><strong>{state.phase === 'verifying' ? 'Verification continues' : 'Cause not established'}</strong><small>{state.phase === 'verifying' ? `${responseIncident.metric?.afterWindow || 'Post-change observations'} · V-51` : '08:00–08:05 UTC · C-21'}</small></div></div>}
            <div className="query-response-actions">{responseIncident && selectedId !== responseIncident.id && <hbr-button size="small" variant="outline" onClick={() => openIncident(responseIncident?.id || 'INC-317')}>View incident</hbr-button>}{selectedId !== 'INC-317' && responseIncident?.id === 'INC-317' && state.phase === 'review' && !state.held && <hbr-button size="small" onClick={() => { openIncident('INC-317'); setReviewOpen(true); }}>Review proposal</hbr-button>}{response.intent === 'config' && state.assessment === 'none' && <hbr-button size="small" onClick={() => dispatch({ type: 'ASSESS', window: response.assessmentWindow })}>Start checks</hbr-button>}{response.intent === 'config' && assessmentRunning && <hbr-button variant="text" size="small" onClick={() => dispatch({ type: 'TOGGLE_ASSESSMENT' })}>{state.assessment === 'paused' ? 'Resume checks' : 'Pause checks'}</hbr-button>}</div>
          </>}
        </div></hbr-chat-message>{state.message && <div className="query-toast" role="status">{state.message}</div>}</section>}
        {!response && state.message && <div className="query-toast" role="status">{state.message}</div>}
        <JobsLaunch groups={groups} counts={{ ...counts, total: model.jobs.length }} onOpen={openJobs}/>
      </div>{detail ? <IncidentDetail key={detail.id} detail={detail} state={state} model={model} dispatch={dispatch} onClose={() => setSelectedId(null)} onJob={job => openJobs({ jobId: job.id })} onAsk={id => { setQueryContextId(id); setQuery(`Explain ${id}`); requestAnimationFrame(() => input.current?.focus()); }} reviewOpen={reviewOpen} setReviewOpen={setReviewOpen} watchSetup={watchSetup} setWatchSetup={setWatchSetup} incidentIds={incidents.map(incident => incident.id)} onSelect={openIncident} attentionCue={attentionCue} attentionPanel={attentionPanel}/> : <IncidentFeed incidents={incidents} model={model} onSelect={openIncident} feedTick={feedTick} paused={feedPaused} setPaused={setFeedPaused} reading={feedReading} setReading={setFeedReading} page={incidentPage} setPage={setIncidentPage} attentionCue={attentionCue} attentionPanel={attentionPanel}/>}</div>
    </>}
    <PreviewControls visible={previewVisible} setVisible={setPreviewVisible} onSwitch={onSwitchExploration} onAdvance={() => dispatch({ type: 'ADVANCE' })} onReset={reset} canAdvance={canAdvance} playing={playing} setPlaying={setPlaying} watch={state.watch} onWatchEvent={event => dispatch({ type: 'WATCH_EVENT', event })}/>
  </section>;
}
