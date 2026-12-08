import QueryIcon, { queryAgentIcon } from './query-icons.jsx';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { EXPLORATION_OPTIONS, explorationLabel } from '../explorations/options.js';
import JobsManager from '../agent-centric/JobsManager.jsx';
import { getWorkGroups } from '../agent-centric/agent-job-groups.js';
import { summarizeJobs, jobCategory } from '../agent-centric/agent-scale-model.js';
import { buildJobsPath, parseJobsQuery, selectManagerJobs } from '../agent-centric/jobs-navigation.js';
import { createQueryState, queryReducer, buildQuerySnapshot, getQueryIncidents, getQueryIncidentDetail } from './query-home-model.js';
import { CANVAS_CONTEXT_MIME, conversationReducer, describeContext, parseCanvasContext, resolveConversationRequest } from './conversation-model.js';
import { loadConversationWorkspace, saveConversationWorkspace } from './conversation-storage.js';
import { buildUtilityRequest } from './query-utilities.js';
import { getPromptAssist, hasPromptPlaceholders } from './prompt-assist.js';
import { buildOperatorDecision } from './decision-records.js';
import QueryComposer from './QueryComposer.jsx';
import QueryAttention, { AttentionCue } from './QueryAttention.jsx';
import ConversationChat, { NewThreadControl } from './ConversationChat.jsx';
import QueryExperienceOverview from './overview/QueryExperienceOverview.jsx';
import pauseIcon from '../../../vendor/harbor-elements/dist/harbor-elements/icons/cohesion/svg/pause-circle.svg?raw';
import playIcon from '../../../vendor/harbor-elements/dist/harbor-elements/icons/cohesion/svg/play-circle.svg?raw';
import './query-home.css';
import './conversation-canvas.css';
import './query-utilities.css';
import './prompt-assist.css';
import './figma-surfaces.css';
import './figma-response-surfaces.css';
import './conversation-framing.css';

const HOME = '/network-monitoring?exploration=query-based';
const motionAllowed = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const modelFor = state => ({ ...buildQuerySnapshot(state), queryBackendState: state });
const localStore = () => { try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; } };
export const queryJobsPath = query => buildJobsPath(query).replace('exploration=agent-centric', 'exploration=query-based');
const inputValue = event => event.target.value;

function Status({ state, children }) { return <span className="query-status" data-state={state}><i aria-hidden="true"/>{children}</span>; }
function Stages({ progress = [] }) { return <div className="query-incident-stage" aria-label={progress.map(item => `${item.title}: ${item.label}`).join(', ')}>{progress.map(stage => <span key={stage.id} data-state={stage.state}><i/><small>{stage.title}</small></span>)}</div>; }

function PreviewControls({ visible, setVisible, onSwitch, onAdvance, onReset, canAdvance, playing, setPlaying, watch, onWatchEvent, onOpenOverview, overviewTriggerRef }) {
  return createPortal(visible ? <div className="wan-review-controller query-preview-controls" data-preview-controls="true" data-iteration-cue="05" aria-label="Preview controls. Viewing 05 · Query-based">
    <span className="query-select-affordance"><span>05 · Query-based</span><QueryIcon name="caret-down" /><select aria-label="Switch exploration" value="query-based" onChange={event => onSwitch(inputValue(event))}>{EXPLORATION_OPTIONS.map(option => <option key={option.id} value={option.id}>{explorationLabel(option)}</option>)}</select></span>
    <span className="wan-review-label">Simulated</span><hbr-button variant="text" size="small" disabled={!canAdvance} onClick={() => setPlaying(value => !value)}>{playing ? 'Pause story' : 'Play story'}</hbr-button><hbr-button variant="outline" size="small" disabled={!canAdvance} onClick={onAdvance}>Next update</hbr-button>
    <hbr-button ref={overviewTriggerRef} class="wan-overview-launch" size="small" variant="outline" onClick={onOpenOverview}>Experience overview</hbr-button>
    {watch && !['paused', 'expired'].includes(watch.status) && <select aria-label="Replay watch event" value="" onChange={event => { if (inputValue(event)) onWatchEvent(inputValue(event)); }}><option value="">Watch event</option><option value="observe">Fresh observation</option><option value="gap">Telemetry unavailable</option><option value="expire">Watch expires</option></select>}
    <hbr-button variant="text" size="small" onClick={onReset}>Reset</hbr-button><hbr-button variant="text" size="small" onClick={() => setVisible(false)}>Hide</hbr-button>
  </div> : <hbr-button className="wan-review-reopen query-preview-reopen" size="small" variant="outline" onClick={() => setVisible(true)} arialabel="Open preview controls. Viewing 05 · Query-based">Preview · 05 · Query-based</hbr-button>, document.body);
}

function IncidentFeed({ incidents, model, onAttach, onDrag, dragging, feedTick, paused, setPaused, setReading, page, setPage, attentionCue, attentionPanel, selectedId }) {
  const size = 4, pages = Math.max(1, Math.ceil(incidents.length / size)), currentPage = Math.min(page, pages - 1);
  return <aside className="query-incident-rail" aria-label="Incident context" onMouseEnter={() => setReading(true)} onMouseLeave={() => setReading(false)} onFocusCapture={() => setReading(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setReading(false); }}>
    <header className="query-rail-header"><div className="query-rail-heading"><h2>Incidents <span>{incidents.length}</span></h2>{attentionCue}</div><hbr-button size="small" variant="text" onClick={() => setPaused(value => !value)} arialabel={paused ? 'Resume incident feed' : 'Pause incident feed'}><span className="query-feed-transport" aria-hidden="true" dangerouslySetInnerHTML={{ __html: paused ? playIcon : pauseIcon }}/></hbr-button></header>
    {attentionPanel}
    <div className="query-incident-list">{incidents.slice(currentPage * size, (currentPage + 1) * size).map(incident => {
      const detail = getQueryIncidentDetail(model, incident.id), jobs = detail?.jobs || [], active = jobs.filter(job => jobCategory(job) !== 'completed');
      const members = active.length ? active : jobs, job = members[feedTick % Math.max(1, members.length)];
      return <button type="button" className="query-incident-card" key={incident.id} data-work-state={incident.state} data-current={incident.current !== false} data-selected={incident.id === selectedId} data-needs-input={Boolean(detail?.actionRequired)} aria-current={incident.id === selectedId ? "true" : undefined} draggable onDragStart={event => onDrag(event, { type: 'incident', id: incident.id })} data-dragging={dragging?.type === 'incident' && dragging.id === incident.id} onClick={() => onAttach({ type: 'incident', id: incident.id })} aria-label={`Attach incident ${incident.id}: ${incident.displayTitle}`} title="Drag to the query or select to attach context">
        <div className="query-incident-meta"><div><span className="query-drag-grip" aria-hidden="true"/><span>{incident.id} · {incident.displayScope}</span></div><QueryIcon name="arrow-right" /></div>
        <div className="query-incident-title"><h3>{incident.displayTitle}</h3><Status state={incident.state}>{incident.displayStateLabel}</Status></div><Stages progress={detail?.progress}/>
        {job && <div className="query-incident-activity" title={`${job.id} · ${job.checkpoint}`}><span className="query-live-dot" data-paused={paused || jobCategory(job) === 'completed'}/><span className="query-feed-update" key={job.id}>{job.title}</span><small>{jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</small></div>}
      </button>;
    })}</div>
    {!incidents.length && <div className="query-empty"><QueryIcon name="check-circle"/><h3>No active incidents</h3><p>Agent work remains available in Jobs.</p></div>}
    {pages > 1 && <div className="query-feed-pagination"><small>{currentPage * size + 1}–{Math.min((currentPage + 1) * size, incidents.length)} of {incidents.length}</small><div><hbr-button variant="text" size="small" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} arialabel="Previous incidents"><QueryIcon name="arrow-left" /></hbr-button><hbr-button variant="text" size="small" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)} arialabel="Next incidents"><QueryIcon name="arrow-right" /></hbr-button></div></div>}
    <p className="query-readonly">Sample activity · UTC</p>
  </aside>;
}

function ThreadsPanel({ threads, activeId, onSelect, onClose }) {
  return <aside id="query-thread-panel" className="query-threads-panel" aria-labelledby="query-threads-title" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <header className="query-threads-header"><h2 id="query-threads-title" tabIndex={-1}>Threads</h2><button type="button" className="query-threads-close" onClick={onClose} aria-label="Close Threads"><QueryIcon name="x" /></button></header>
    <div className="query-threads-list">{threads.map(thread => <button type="button" key={thread.id} data-active={thread.id === activeId} aria-current={thread.id === activeId ? 'page' : undefined} onClick={() => onSelect(thread.id)} title={thread.title}><strong className="query-threads-title">{thread.title}</strong>{thread.context && <small>{[thread.context.id, thread.context.displayScope || thread.context.scope].filter(Boolean).join(' · ')}</small>}</button>)}</div>
    {!threads.length && <p className="query-threads-empty">No threads yet. Send a question or choose Open thread on an attachment.</p>}
  </aside>;
}

function JobsLaunch({ groups, model, onOpen, onContext, onDrag, dragging }) {
  const [expanded, setExpanded] = useState(false), [task, setTask] = useState('all'), [page, setPage] = useState(0);
  const counts = summarizeJobs(model.jobs);
  const members = task === 'all' ? model.jobs : groups.find(group => group.id === task)?.jobs || [];
  const ordered = [...members].sort((a, b) => Number(b.incidentId === 'INC-317') - Number(a.incidentId === 'INC-317') || Number(jobCategory(a) === 'completed') - Number(jobCategory(b) === 'completed'));
  const size = 12, pages = Math.max(1, Math.ceil(ordered.length / size)), currentPage = Math.min(page, pages - 1);
  const pageStart = Math.max(0, Math.min(currentPage - 1, pages - 4));
  const pageNumbers = [...new Set([0, ...Array.from({ length: Math.min(4, pages) }, (_, index) => pageStart + index), pages - 1])].sort((a, b) => a - b);
  return <section className="query-jobs-launch query-jobs-strip" aria-labelledby="query-jobs-title"><header><div className="query-jobs-strip-title"><QueryIcon name="stack-simple" size={20} /><h2 id="query-jobs-title">Jobs <span>{model.jobs.length}</span></h2></div><div className="query-jobs-status"><Status state="running">{counts.running} running</Status>{counts.review > 0 && <Status state="review">{counts.review} need review</Status>}</div><div className="query-jobs-links"><button type="button" className="query-work-tray-toggle" aria-expanded={expanded} aria-controls="query-work-tray" onClick={() => setExpanded(value => !value)}>{expanded ? 'Hide jobs' : 'Bring a job'}<QueryIcon name={expanded ? 'caret-up' : 'caret-down'} /></button><Link to={queryJobsPath()} onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey) { event.preventDefault(); onOpen({}); } }}>All jobs<QueryIcon name="arrow-right" /></Link></div></header>
    {expanded && <div id="query-work-tray" className="query-work-tray"><div className="query-work-tray-header"><span>Drag a job into the query, or select to attach.</span><select aria-label="Filter available jobs by task" value={task} onChange={event => { setTask(inputValue(event)); setPage(0); }}><option value="all">All tasks</option>{groups.map(group => <option key={group.id} value={group.id}>{group.title} · {group.count}</option>)}</select></div><div className="query-work-tray-list">{ordered.slice(currentPage * size, (currentPage + 1) * size).map(job => <button type="button" className="query-work-card" key={job.id} data-work-state={jobCategory(job)} data-current={model.sourceState === "current" && job.current !== false} data-needs-input={Boolean(job.canReview || /^Needs input$/i.test(job.status))} draggable data-dragging={dragging?.type === 'job' && dragging.id === job.id} onDragStart={event => onDrag(event, { type: 'job', id: job.id })} onClick={() => onContext({ type: 'job', id: job.id })} aria-label={`Attach job ${job.id}: ${job.title}`}><QueryIcon name={queryAgentIcon(job.agentId)} size={20} /><span><strong>{job.title}</strong><small>{job.id} · {job.domainName || job.scope}</small><Status state={jobCategory(job)}>{job.status}</Status></span><span className="query-drag-grip" aria-hidden="true"/></button>)}</div><div className="query-work-tray-pagination"><small>{currentPage * size + 1}–{Math.min((currentPage + 1) * size, ordered.length)} of {ordered.length} jobs</small><div className="query-jobs-pages" role="navigation" aria-label="Job pages"><button type="button" className="query-jobs-page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} aria-label="Previous job page"><QueryIcon name="arrow-left" /></button>{pageNumbers.map((number, index) => <span key={number}>{index > 0 && number - pageNumbers[index - 1] > 1 && <span className="query-jobs-page-gap" aria-hidden="true">…</span>}<button type="button" className="query-jobs-page" data-selected={currentPage === number} aria-current={currentPage === number ? 'page' : undefined} aria-label={`Job page ${number + 1}`} onClick={() => setPage(number)}>{number + 1}</button></span>)}<button type="button" className="query-jobs-page" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)} aria-label="Next job page"><QueryIcon name="arrow-right" /></button></div></div></div>}
  </section>;
}

export default function QueryHome({ active = true, page = 'home', routeSearch = '', onNavigate, onSwitchExploration }) {
  const [restored] = useState(() => loadConversationWorkspace(localStore()));
  const [state, dispatchBackend] = useReducer(queryReducer, restored.state || createQueryState());
  const [conversations, dispatchConversation] = useReducer(conversationReducer, restored.conversations);
  const [query, setQuery] = useState(restored.draft || ''), [queryContext, setQueryContext] = useState(restored.queryContext || null);
  const [utility, setUtility] = useState(restored.utility || null), [threadsOpen, setThreadsOpen] = useState(false);
  const [generatedPrompt, setGeneratedPrompt] = useState(restored.generatedPrompt || null);
  const threadsToggle = useRef(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const overviewTriggerRef = useRef(null);
  const [previewVisible, setPreviewVisible] = useState(false), [playing, setPlaying] = useState(false), [feedTick, setFeedTick] = useState(0), [feedPaused, setFeedPaused] = useState(false), [feedReading, setFeedReading] = useState(false), [incidentPage, setIncidentPage] = useState(0);
  const [attentionOpen, setAttentionOpen] = useState(false), [metroWindow, setMetroWindow] = useState('30'), [dragging, setDragging] = useState(null), [over, setOver] = useState(false), [notice, setNotice] = useState(restored.error || '');
  const input = useRef(null), mainCanvas = useRef(null), saveWorkspace = useRef(null), stateRef = useRef(state), dragDepth = useRef(0), storageReady = useRef(!restored.error), storageNotice = useRef(false);
  stateRef.current = state;
  const model = useMemo(() => modelFor(state), [state]);
  const incidents = useMemo(() => getQueryIncidents(model), [model]);
  const groups = useMemo(() => getWorkGroups(model.jobs, model.issues).allGroups, [model]);
  const managerQuery = useMemo(() => parseJobsQuery(routeSearch), [routeSearch]);
  const activeThread = conversations.threads[conversations.activeId] || null;
  const threads = conversations.order.map(id => conversations.threads[id]).filter(Boolean);
  const context = queryContext ? describeContext(model, queryContext) : null;
  const conversationContext = activeThread?.focusJobId ? describeContext(model, { type: 'job', id: activeThread.focusJobId }) : activeThread?.context ? describeContext(model, activeThread.context) : null;
  const focusedIncidentId = context?.incidentId || (context?.type === "incident" ? context.id : null) || conversationContext?.incidentId || (conversationContext?.type === "incident" ? conversationContext.id : null);
  const decisions = model.jobs.filter(job => job.canReview);
  const watchAlert = state.watch?.status === 'degraded' || (state.watch?.status === 'watching' && state.watch?.rule === 'worsening' && state.watch?.consecutive >= 2);
  const needsInput = decisions.length + Number(state.metroNeedsScope) + Number(Boolean(watchAlert));
  const canAdvance = ['monitoring', 'approved', 'executing'].includes(state.phase) || state.assessment === 'running';

  saveWorkspace.current = { state, conversations, draft: query, queryContext, utility, generatedPrompt };
  useEffect(() => {
    if (!active || !storageReady.current) return;
    const timer = setTimeout(() => {
      const saved = saveConversationWorkspace(localStore(), saveWorkspace.current);
      if (!saved && !storageNotice.current) { storageNotice.current = true; setNotice('History is available for this session; local saving is unavailable.'); }
    }, 250);
    return () => clearTimeout(timer);
  }, [active, state, conversations, query, queryContext, utility, generatedPrompt]);
  useEffect(() => {
    const flush = () => { if (storageReady.current && saveWorkspace.current) saveConversationWorkspace(localStore(), saveWorkspace.current); };
    window.addEventListener('pagehide', flush); return () => window.removeEventListener('pagehide', flush);
  }, []);
  useEffect(() => {
    if (!active || overviewOpen || page !== 'home' || feedPaused || feedReading || dragging || !motionAllowed()) return;
    const timer = setInterval(() => { if (!document.hidden) setFeedTick(value => value + 1); }, 6800);
    return () => clearInterval(timer);
  }, [active, overviewOpen, page, feedPaused, feedReading, dragging]);
  useEffect(() => {
    if (!active || overviewOpen || !playing || !canAdvance) return;
    const timer = setTimeout(() => { if (!document.hidden) runAction({ type: 'ADVANCE' }, true); }, state.phase === 'approved' ? 3000 : 6200);
    return () => clearTimeout(timer);
  }, [active, overviewOpen, playing, canAdvance, state.phase, state.assessment]);
  useEffect(() => { if (!canAdvance) setPlaying(false); }, [canAdvance]);
  useEffect(() => { if (!active || page !== 'jobs') return; const frame = requestAnimationFrame(() => document.getElementById('agent-jobs-manager-title')?.focus()); return () => cancelAnimationFrame(frame); }, [active, page]);

  useEffect(() => {
    if (active && page === 'jobs' && managerQuery.jobId && selectManagerJobs(model, managerQuery).some(job => job.id === managerQuery.jobId)) openContext({ type: 'job', id: managerQuery.jobId }, { replace: true });
  }, [active, page, routeSearch]);

  function openJobs(values) { onNavigate(queryJobsPath(values)); }
  function newConversation() { dispatchConversation({ type: 'NEW' }); setQueryContext(null); setUtility(null); setGeneratedPrompt(null); setNotice(''); requestAnimationFrame(() => input.current?.focus()); }
  function attachContext(entity) {
    const descriptor = describeContext(model, entity);
    if (!descriptor) { setNotice('This work record is not available.'); return; }
    setQueryContext({ type: descriptor.type, id: descriptor.id });
    setGeneratedPrompt(null);
    setNotice(''); setDragging(null); setOver(false); setFeedReading(false);
    requestAnimationFrame(() => input.current?.focus());
  }
  function openContext(entity, { replace = false } = {}) {
    const descriptor = describeContext(model, entity);
    if (!descriptor) { setNotice('This work record is not available.'); return; }
    dispatchConversation({ type: 'OPEN', model, entity });
    setQueryContext(null); setNotice(''); setDragging(null); setOver(false); setFeedReading(false);
    if (page !== 'home') onNavigate(HOME, { replace });
    requestAnimationFrame(() => { mainCanvas.current?.scrollIntoView({ block: 'start', behavior: 'instant' }); mainCanvas.current?.querySelector('.conversation-heading h2')?.focus({ preventScroll: true }); });
  }
  function chooseContext(id) {
    if (!id) { clearContext(); return; }
    const entity = model.incidents.some(item => item.id === id) ? { type: 'incident', id } : { type: 'job', id };
    attachContext(entity);
  }
  function clearContext() {
    setQueryContext(null);
    setNotice('');
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }
  function selectThread(id) {
    const thread = conversations.threads[id];
    if (!thread) return;
    dispatchConversation({ type: 'SELECT', id }); setQueryContext(null); setNotice('');
  }
  function applyBackend(action) {
    const next = queryReducer(stateRef.current, action);
    stateRef.current = next; dispatchBackend(action);
    return modelFor(next);
  }
  function runAction(action, background = false, targetEntity) {
    const before = stateRef.current;
    const after = queryReducer(before, action);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const beforeModel = modelFor(before);
    const projectedModel = modelFor(after);
    if (['AUTHORIZE', 'HOLD', 'METRO_SCOPE', 'START_WATCH'].includes(action.type)) {
      const decision = buildOperatorDecision(beforeModel, projectedModel, action);
      if (!decision) return;
      const nextModel = applyBackend(action);
      dispatchConversation({ type: 'RECORD_DECISION', beforeModel, model: nextModel, action, activate: !background });
      if (!background) {
        setQueryContext(null);
        setNotice('');
        if (page !== 'home') onNavigate(HOME);
      }
      return;
    }
    const nextModel = applyBackend(action);
    const intent = ['ASSESS', 'TOGGLE_ASSESSMENT'].includes(action.type) ? { intent: 'config', incidentId: 'INC-317' }
      : ['START_WATCH', 'TOGGLE_WATCH', 'WATCH_EVENT'].includes(action.type) ? { intent: 'watch', incidentId: 'INC-317' }
        : ['AUTHORIZE', 'HOLD'].includes(action.type) ? { intent: 'review', incidentId: 'INC-317' }
          : action.type === 'METRO_SCOPE' ? { intent: 'job', jobId: 'REACH-319' }
            : { intent: nextModel.queryPhase === 'review' ? 'review' : 'incident', incidentId: 'INC-317' };
    const fallback = ['TOGGLE_WATCH', 'WATCH_EVENT'].includes(action.type) ? after.watch?.notice : after.message;
    if (targetEntity) {
      dispatchConversation({ type: 'OPEN', model: nextModel, entity: targetEntity });
      setQueryContext(null);
    }
    dispatchConversation({ type: 'RECORD', model: nextModel, text: after.message !== before.message ? after.message : fallback || after.watch?.notice || 'The current work record changed.', kind: background ? 'milestone' : 'action', intent, ...(targetEntity ? { entity: targetEntity } : background ? { incidentId: 'INC-317' } : { threadId: conversations.activeId }), key: JSON.stringify([action.type, after]) });
  }
  function submit(value) {
    const draft = String(value ?? query).trim(); if (!draft && !utility) return;
    const scope = context || conversationContext;
    const assist = getPromptAssist({ query: draft, utility, context: scope, contextPending: Boolean(queryContext), model, generatedPrompt });
    if (hasPromptPlaceholders(draft) || assist.blocking) {
      setNotice(assist.suggestion?.title || 'Complete the highlighted detail before sending.');
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
      return;
    }
    const requestUtility = utility || assist.inferredUtility || null;
    const prepared = requestUtility ? buildUtilityRequest(model, requestUtility, scope, draft) : { request: draft, ...resolveConversationRequest(model, draft, scope) };
    const { request, intent, entity } = prepared;
    const backendAction = requestUtility ? prepared.backendAction : ['clarify', 'job'].includes(intent.intent) ? null : { type: 'QUERY', query: request, incidentId: intent.incidentId };
    const beforeModel = modelFor(stateRef.current);
    const nextModel = backendAction ? applyBackend(backendAction) : model;
    const decision = backendAction ? buildOperatorDecision(beforeModel, nextModel, backendAction) : null;
    const text = [...new Set([prepared.notice, backendAction ? nextModel.queryBackendState.message : null].filter(Boolean))].join(' ');
    dispatchConversation({ type: 'SEND', model: nextModel, request, intent, entity, ...(decision ? { decision } : {}), ...(text ? { text } : {}) });
    if (intent.intent !== 'clarify') setQueryContext(null);
    if (intent.intent !== 'clarify' || !requestUtility) { setQuery(''); setGeneratedPrompt(null); }
    setNotice(''); if (intent.intent !== 'clarify') setUtility(null);
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }
  function startDrag(event, entity) {
    const descriptor = describeContext(model, entity); if (!descriptor) { event.preventDefault(); return; }
    event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData(CANVAS_CONTEXT_MIME, JSON.stringify({ type: entity.type, id: entity.id, version: 1 }));
    setDragging(descriptor); setNotice('');
  }
  function dragEnd() { setDragging(null); setOver(false); dragDepth.current = 0; }
  function dragOver(event) { event.preventDefault(); if (Array.from(event.dataTransfer.types).includes(CANVAS_CONTEXT_MIME)) { event.dataTransfer.dropEffect = 'copy'; setOver(true); } else event.dataTransfer.dropEffect = 'none'; }
  function drop(event) {
    event.preventDefault(); const descriptor = parseCanvasContext(model, event.dataTransfer.getData(CANVAS_CONTEXT_MIME));
    dragEnd(); if (descriptor) attachContext({ type: descriptor.type, id: descriptor.id }); else setNotice('Choose an incident or job from this workspace to add context.');
  }
  function reset() {
    storageReady.current = true; storageNotice.current = false; dispatchBackend({ type: 'RESET' }); stateRef.current = createQueryState(); dispatchConversation({ type: 'RESET' }); setQuery(''); setQueryContext(null); setUtility(null); setGeneratedPrompt(null); setNotice(''); setPlaying(false); setAttentionOpen(false); dragEnd(); if (page !== 'home') onNavigate(HOME);
  }

  if (!active) return null;
  const composer = <div className="query-drop-target" data-over={over} aria-label="Query context drop area" onDragOver={dragOver} onDragEnter={event => { if (Array.from(event.dataTransfer.types).includes(CANVAS_CONTEXT_MIME)) { event.preventDefault(); dragDepth.current++; setOver(true); } }} onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setOver(false); }} onDrop={drop}>
    {dragging && <div className="query-drop-preview" aria-live="polite"><QueryIcon name="paperclip" />Attach {dragging.id}<small>Add context to your next question</small></div>}
    <QueryComposer query={query} onChange={setQuery} onSubmit={() => submit()} context={context} contextPending={Boolean(queryContext)} conversationContext={conversationContext} contexts={incidents} onContextChange={chooseContext} onClearContext={clearContext} onOpenThread={openContext} utility={utility} watch={state.watch} assessment={state.assessment} assessmentWindow={state.assessmentWindow} onUtilityChange={next => { setUtility(next); setNotice(''); }} model={model} generatedPrompt={generatedPrompt} onGeneratedPromptChange={setGeneratedPrompt} inputRef={input} compact={Boolean(activeThread)}/>
  </div>;
  const attentionCue = <AttentionCue count={needsInput} open={attentionOpen} onToggle={() => setAttentionOpen(value => !value)}/>;
  const attentionPanel = <QueryAttention open={attentionOpen} needsInput={needsInput} metroNeedsScope={state.metroNeedsScope} metroWindow={metroWindow} onWindow={setMetroWindow} onContinue={() => runAction({ type: 'METRO_SCOPE', value: metroWindow }, false, { type: 'job', id: 'REACH-319' })} decisions={decisions} onReview={job => { openContext(job.incidentId ? { type: 'incident', id: job.incidentId } : { type: 'job', id: job.id }); dispatchConversation({ type: 'SEND', model, request: `Review ${job.id}.`, text: 'Review the scope, evidence and rollback before authorizing this change.', intent: { intent: 'review', incidentId: job.incidentId }, entity: job.incidentId ? { type: 'incident', id: job.incidentId } : { type: 'job', id: job.id } }); }} watchAlert={watchAlert} watch={state.watch} onInspectWatch={() => openContext({ type: 'incident', id: 'INC-317' })} onAllReviews={() => openJobs({ status: 'review' })}/>;

  const closeThreads = () => { setThreadsOpen(false); requestAnimationFrame(() => threadsToggle.current?.focus({ preventScroll: true })); };
  const threadControl = <button type="button" className="query-threads-toggle" ref={threadsToggle} aria-expanded={threadsOpen} aria-controls="query-thread-panel" onClick={() => { setThreadsOpen(value => !value); if (!threadsOpen) requestAnimationFrame(() => document.getElementById('query-threads-title')?.focus({ preventScroll: true })); }}><QueryIcon name="list"/>Threads</button>;

  return <section className="query-home hbr-mode-dark" data-theme="onecd" data-threads-open={threadsOpen} data-canvas="true" data-dragging={Boolean(dragging)} data-has-conversation={Boolean(activeThread)} data-feed-paused={overviewOpen || feedPaused || feedReading || Boolean(dragging)} aria-label="Crosswork AI conversation canvas" onDragEnd={dragEnd}>
    {page === 'jobs' ? <JobsManager model={model} query={managerQuery} onQueryChange={openJobs} onInspect={job => openContext({ type: 'job', id: job.id })} onHome={() => onNavigate(HOME)} homePath={HOME} buildPath={queryJobsPath} onStartJob={() => { newConversation(); onNavigate(HOME); }}/> : <div className="query-canvas-layout"><div className="query-page-workspace"><div className="query-product-workspace"><div className="query-canvas-main" ref={mainCanvas}>
      {!activeThread && <div className="query-thread-launch">{threadControl}<NewThreadControl onNew={newConversation}/></div>}
      {activeThread ? <ConversationChat thread={activeThread} model={model} state={state} composer={composer} onAction={action => runAction(action)} onOpenContext={openContext} onOpenJobs={openJobs} onNew={newConversation} onSelectThread={selectThread} threads={threads} threadControl={threadControl} onDragContext={startDrag}/> : composer}
      {notice && <div className="query-toast" role="status">{notice}</div>}
      <JobsLaunch groups={groups} model={model} onOpen={openJobs} onContext={attachContext} onDrag={startDrag} dragging={dragging}/>
    </div></div>{threadsOpen && <ThreadsPanel threads={threads} activeId={conversations.activeId} onSelect={selectThread} onClose={closeThreads}/>}</div><IncidentFeed selectedId={focusedIncidentId} incidents={incidents} model={model} onAttach={attachContext} onDrag={startDrag} dragging={dragging} feedTick={feedTick} paused={feedPaused} setPaused={setFeedPaused} setReading={setFeedReading} page={incidentPage} setPage={setIncidentPage} attentionCue={attentionCue} attentionPanel={attentionPanel}/></div>}
    <PreviewControls visible={previewVisible} setVisible={setPreviewVisible} onSwitch={onSwitchExploration} onAdvance={() => runAction({ type: 'ADVANCE' }, true)} onReset={reset} canAdvance={canAdvance} playing={playing} setPlaying={setPlaying} watch={state.watch} onWatchEvent={event => runAction({ type: 'WATCH_EVENT', event }, true)} onOpenOverview={() => setOverviewOpen(true)} overviewTriggerRef={overviewTriggerRef}/>
    {overviewOpen && <QueryExperienceOverview onClose={() => { setOverviewOpen(false); requestAnimationFrame(() => overviewTriggerRef.current?.setFocus()); }}/>}
  </section>;
}
