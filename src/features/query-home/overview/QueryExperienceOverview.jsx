import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import assistantSymbol from '../assets/cisco-ai-assistant-symbol.svg';
import QueryIcon from '../query-icons.jsx';
import '../../agent-centric/overview/agent-experience-overview.css';
import '../../agent-centric/overview/experience-narrative.css';
import './query-experience-overview.css';

export const QUERY_PRESENTATION_SCREENS = Object.freeze([
  { id: 'purpose', label: 'Purpose and personas' },
  { id: 'model', label: 'Working model' },
  { id: 'story', label: 'Query journey' },
  { id: 'layout', label: 'Landing layout' },
  { id: 'value', label: 'Operator value' },
].map(Object.freeze));

export const QUERY_STORY_MOMENTS = Object.freeze([
  { id: 'prepare', label: 'Prepare', summary: 'Attach the issue. Shape the question before sending.' },
  { id: 'converse', label: 'Converse', summary: 'Send turns context into an inspectable response.' },
  { id: 'supervise', label: 'Supervise', summary: 'Human judgment enters at the scoped decision.' },
].map(Object.freeze));

const QUESTION = 'Explain INC-317. What do we know, and what are agents awaiting?';
const REGIONS = [
  { id: 1, title: 'Query', text: 'One place to ask, clarify and follow up.', detail: 'Prepare an editable question, then Send.' },
  { id: 2, title: 'Incidents', text: 'Bring a network issue and its connected work into the question.', detail: 'Drop or select to attach. Open thread resumes history.' },
  { id: 3, title: 'Jobs', text: 'Inspect exact work or open the Jobs manager by task.', detail: 'Bring a job to attach a record.' },
  { id: 4, title: 'Threads', text: 'Resume questions, evidence and recorded decisions.', detail: 'History stays separate from a new request.' },
  { id: 5, title: 'Conversation', text: 'Rich evidence and current work unfold as assistant responses.', detail: 'Approvals, execution and verification stay distinct.', tone: 'review' },
];
const VALUES = [
  ['Start with the question', 'Ask directly or bring an incident or job. There is no need to reconstruct the context.'],
  ['Follow connected work', 'See how agent jobs contribute to one issue and what they are awaiting.'],
  ['Focus human judgment', 'Review the exact scope when a decision needs your authority. Agents continue the routine work their permissions allow.'],
  ['Continue with confidence', 'Resume the evidence and decision history while keeping current progress and verified outcomes distinct.'],
];

function Marker({ number, tone = 'work' }) {
  return <span className="agent-exp-marker" data-tone={tone} aria-hidden="true">{number}</span>;
}

function Skeleton({ width = '100%' }) {
  return <span className="hbr-css__skeleton hbr-css__skeleton-custom agent-exp-skeleton" style={{ width }} aria-hidden="true"/>;
}

export function QueryPurpose() {
  return <>
    <header className="agent-exp-purpose-heading"><h2 tabIndex={-1}>Why this landing page exists</h2><p>An operator arrives to network issues and agent work already underway. They need a clear starting point to ask, understand the response and make the decisions that require their authority.</p></header>
    <div className="agent-exp-personas">
      <article><h3>NOC operator</h3><blockquote>“What happened, what are agents doing, and where do I need to act?”</blockquote></article>
      <article><h3>AI governance operator</h3><blockquote>“Is agent work within its permitted scope, and what needs my review?”</blockquote></article>
    </div>
    <dl className="agent-exp-questions"><div><dt>What happened?</dt><dd>Understand findings and uncertainty</dd></div><div><dt>What can I do?</dt><dd>Ask a precise, scoped question</dd></div><div><dt>What should I do next?</dt><dd>Follow progress or make a required decision</dd></div></dl>
  </>;
}

export function QueryWorkModel() {
  return <>
    <header className="agent-exp-chapter-heading"><h2 tabIndex={-1}>Working model</h2></header>
    <div className="agent-exp-terms">
      <article><span className="agent-exp-term-index">01</span><h3>Job</h3><p>One scoped execution of an agent task, with its own owner, status and evidence.</p><footer>Makes the agent’s work inspectable.</footer></article>
      <article><span className="agent-exp-term-index">02</span><h3>Task category</h3><p>Jobs grouped by the kind of work they perform.</p><footer>Makes ongoing work scannable.</footer></article>
      <article><span className="agent-exp-term-index">03</span><h3>Incident</h3><p>A network condition, its evidence and the jobs responding to it.</p><footer>Preserves the issue’s context across agents.</footer></article>
    </div>
    <div className="query-exp-thread-model"><div><span>Question</span><b aria-hidden="true">+</b><span>Incident or job</span><b aria-hidden="true">→</b><strong>Conversation thread</strong></div><p>Questions, evidence, progress and decisions stay together.</p></div>
    <div className="agent-exp-two-lenses query-exp-two-lenses"><p><strong>The Jobs view organises the work.</strong> Task categories keep the full set of jobs available.</p><p><strong>The conversation explains the response.</strong> One issue can connect jobs across several task categories.</p></div>
  </>;
}

function AttachedExample({ compact = false }) {
  return <div className={`query-exp-attached${compact ? ' query-exp-attached-small' : ''}`}><span className="query-exp-paperclip" aria-hidden="true"><QueryIcon name="paperclip" size={compact ? 14 : 18}/></span><div><small>Attached incident INC-317</small><strong>Capacity pressure</strong></div><span className="query-exp-open-thread">Open thread <QueryIcon name="arrow-right" size={compact ? 10 : 14}/></span></div>;
}

function PromptExample({ compact = false }) {
  return <div className={`query-exp-composer${compact ? ' query-exp-composer-small' : ''}`}>
    <AttachedExample compact={compact}/>
    <div className="query-exp-prompt-choices" aria-label="Illustrative editable prompt suggestions"><span>What happened?</span><span>Show progress</span><span>Review evidence</span></div>
    <p className="query-exp-draft">{QUESTION}<span className="query-exp-caret" aria-hidden="true"/></p>
    <div className="query-exp-composer-footer"><small>Editable question</small><span className="query-exp-send">Send <span aria-hidden="true">↑</span></span></div>
  </div>;
}

function Identity({ user = false, children, time }) {
  return <div className="query-exp-identity">{user ? <span className="query-exp-user-avatar" aria-hidden="true"><QueryIcon name="user" size={14}/></span> : <img src={assistantSymbol} width="22" height="22" alt=""/>}<strong>{user ? 'You' : 'Crosswork AI'}</strong>{children && <small>{children}</small>}{time && <time>{time} UTC</time>}</div>;
}

function StoryJob({ id, title, state, status }) {
  return <div className="query-exp-linked-job" data-state={state}><span>{id}</span><strong>{title}</strong><small>{status}</small></div>;
}

function ConverseExample() {
  return <div className="query-exp-transcript" aria-label="Illustrative conversation after Send">
    <div className="query-exp-current-work"><span className="query-exp-status-dot" aria-hidden="true"/><strong>Agents working</strong><span>Checking capacity</span></div>
    <article className="query-exp-turn"><Identity user time="08:05"/><p>{QUESTION}</p></article>
    <article className="query-exp-turn"><Identity time="08:05"/><p>Utilization reached 92% over the recorded five-minute window. Alternate-path checks are still running.</p>
      <div className="query-exp-response-card"><div className="query-exp-response-heading"><strong>INC-317</strong><span>Checking capacity</span></div><small className="query-exp-source-window">C-21 observation, 08:00–08:05 UTC</small><div className="query-exp-linked-jobs"><StoryJob id="C-21" title="Measure utilization" state="complete" status="Complete"/><StoryJob id="C-22" title="Check alternate-path headroom" state="running" status="Running"/><StoryJob id="C-23" title="Check Core-ingress conditions" state="running" status="Running"/></div></div>
    </article>
  </div>;
}

function SuperviseExample() {
  return <div className="query-exp-transcript query-exp-review-transcript" aria-label="Illustrative scoped approval and later execution update">
    <article className="query-exp-turn"><Identity time="08:11"/><div className="query-exp-response-card query-exp-proposal"><div className="query-exp-response-heading"><strong>R-41 version 1</strong><span>Needs review</span></div><h4>Path adjustment</h4><p>One policy on one router</p><dl><div><dt>Router</dt><dd>XR-WEST-0129</dd></div><div><dt>Policy</dt><dd>WAN-WEST-PRIMARY</dd></div></dl></div></article>
    <article className="query-exp-turn"><Identity user time="08:12"/><p>Approved R-41 version 1 for XR-WEST-0129.</p></article>
    <article className="query-exp-turn"><Identity time="08:12">Decision recorded</Identity><div className="query-exp-receipt"><strong>Approval recorded</strong><span>This proposal version and target only</span><small>No controller operation issued at approval.</small></div></article>
    <div className="query-exp-later-update"><time>08:14 UTC</time><strong>OP-317 executing</strong><span>Recovery not yet verified</span></div>
  </div>;
}

export function QueryJourney() {
  const [moment, setMoment] = useState('prepare');
  const selected = QUERY_STORY_MOMENTS.find(item => item.id === moment);
  return <>
    <header className="agent-exp-chapter-heading"><h2 tabIndex={-1}>One question, connected work</h2></header>
    <div className="agent-exp-story-selector query-exp-moments" role="group" aria-label="Illustrative query moments">{QUERY_STORY_MOMENTS.map((item,index) => <button type="button" key={item.id} aria-pressed={moment === item.id} onClick={() => setMoment(item.id)}><span>{String(index + 1).padStart(2,'0')}</span>{item.label}</button>)}</div>
    <div className="query-exp-story" data-query-moment={moment}>
      <div className="query-exp-story-context"><div><small>INC-317, West–Core</small><h3>Capacity pressure</h3></div><span className="agent-exp-incident-open">Incident open</span></div>
      <p className="query-exp-story-summary" aria-live="polite">{selected.summary}</p>
      <div className="query-exp-story-example" key={moment}>{moment === 'prepare' ? <div className="query-exp-prepare-example"><PromptExample/><div className="query-exp-prepare-boundary"><span>Drop attaches context</span><span>Send begins the conversation</span></div></div> : moment === 'converse' ? <ConverseExample/> : <SuperviseExample/>}</div>
    </div>
  </>;
}

function IncidentSkeleton() {
  return <li className="query-exp-mini-incident query-exp-mini-skeleton" aria-hidden="true"><Skeleton width="66%"/><Skeleton width="85%"/><div><Skeleton width="30%"/><Skeleton width="42%"/></div><Skeleton width="72%"/></li>;
}

export function QueryLandingLayout() {
  return <figure className="agent-exp-layout query-exp-layout" aria-label="Option 5 layout: primary query composer, four incident cards, compact Jobs launch and Threads. One readable incident and additional content shown schematically.">
    <div className="agent-exp-app">
      <div className="agent-exp-app-header">Crosswork AI<span>Layout illustration</span></div>
      <div className="agent-exp-app-body query-exp-app-body">
        <div className="agent-exp-rail" aria-hidden="true"><span>Home</span><span>Jobs</span><span>Admin</span><span>Incidents</span></div>
        <div className="query-exp-app-grid">
          <div className="query-exp-mini-workspace"><div className="query-exp-mini-threads"><Marker number={4}/><span><QueryIcon name="list" size={11}/>Threads</span><span aria-hidden="true">+</span></div><h3><Marker number={1}/>Ask about your network</h3><p className="query-exp-mini-guidance">Drag an incident or job here, or ask a question.</p><PromptExample compact/><div className="query-exp-mini-jobs"><div><Marker number={3}/><strong>Jobs</strong><Skeleton width="24px"/></div><span>Bring a job⌄</span><span>All jobs ↗</span></div></div>
          <div className="query-exp-mini-incidents"><h3><Marker number={2}/>Incidents<small>8</small></h3><ul><li className="query-exp-mini-incident"><small>INC-317, West–Core</small><strong>Capacity pressure</strong><span>Checking capacity</span><div className="query-exp-mini-stages" aria-label="Investigation underway"><span>Investigate</span><span>Remediate</span><span>Verify</span></div><div className="query-exp-mini-activity"><i aria-hidden="true"/><span>Check alternate-path headroom</span></div></li>{[1,2,3].map(item => <IncidentSkeleton key={item}/>)}</ul><div className="query-exp-mini-pagination"><span>1–4 of 8</span><span aria-hidden="true">‹　›</span></div></div>
        </div>
      </div>
    </div>
    <div className="query-exp-after-send"><Marker number={5} tone="review"/><div><small>After Send</small><strong>Conversation</strong></div><div className="query-exp-after-response"><img src={assistantSymbol} width="20" height="20" alt=""/><div><Skeleton width="82%"/><span className="query-exp-mini-response-card"><Skeleton width="44%"/><Skeleton width="75%"/></span></div></div></div>
  </figure>;
}

export function QueryValues() {
  return <><header className="agent-exp-chapter-heading"><h2 tabIndex={-1}>How this creates value</h2></header><div className="agent-exp-outcomes">{VALUES.map(([title,text],index) => <article key={title}><span>{String(index + 1).padStart(2,'0')}</span><div><h3>{title}</h3><p>{text}</p></div></article>)}</div></>;
}

/** A self-contained explanation. No action in this viewer can operate product work. */
export default function QueryExperienceOverview({ onClose }) {
  const dialogRef = useRef(null), stageRef = useRef(null), screensRef = useRef([]);
  const [screen, setScreen] = useState(0);
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!dialog.open) dialog.showModal();
    return () => { dialog.close(); document.body.style.overflow = previousOverflow; };
  }, []);
  useEffect(() => {
    stageRef.current.scrollTop = 0;
    screensRef.current[screen]?.querySelector('h2')?.focus({ preventScroll: true });
  }, [screen]);
  const move = direction => setScreen(current => Math.max(0, Math.min(QUERY_PRESENTATION_SCREENS.length - 1,current + direction)));
  const onKeyDown = event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.target.closest('.query-exp-moments, input, select, textarea, [contenteditable="true"]')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); move(event.key === 'ArrowRight' ? 1 : -1); }
  };
  const screenProps = index => ({ ref: node => { screensRef.current[index] = node; }, className: 'agent-exp-slide', hidden: screen !== index, role: 'group', 'aria-roledescription': 'slide', 'aria-label': `${index + 1} of ${QUERY_PRESENTATION_SCREENS.length}: ${QUERY_PRESENTATION_SCREENS[index].label}`, 'data-kind': QUERY_PRESENTATION_SCREENS[index].id });
  if (typeof document === 'undefined') return null;
  return createPortal(<dialog ref={dialogRef} className="agent-exp-viewer agent-exp-carousel query-exp-viewer" aria-label="Option 5 experience overview" onKeyDown={onKeyDown} onCancel={event => { event.preventDefault(); onClose(); }}>
    <button className="agent-exp-close" type="button" onClick={onClose} aria-label="Close overview" title="Back to dashboard"><span aria-hidden="true">×</span></button>
    <div className="agent-exp-stage" ref={stageRef}><div className="agent-exp-sheet agent-exp-deck">
      <section {...screenProps(0)}><QueryPurpose/></section>
      <section {...screenProps(1)}><QueryWorkModel/></section>
      <section {...screenProps(2)}><QueryJourney/></section>
      <section {...screenProps(3)}><header className="agent-exp-chapter-heading"><h2 tabIndex={-1}>Why each section earns its place</h2><p>The question leads. Existing work supplies context. Detail unfolds in the conversation.</p></header><div className="agent-exp-explanation"><QueryLandingLayout/><ol className="agent-exp-annotations" aria-label="Layout annotations">{REGIONS.map(region => <li key={region.id}><Marker number={region.id} tone={region.tone}/><div><h3>{region.title}</h3><p>{region.text}</p><small>{region.detail}</small></div></li>)}</ol></div></section>
      <section {...screenProps(4)}><QueryValues/></section>
    </div></div>
    <nav className="agent-exp-navigation" aria-label="Presentation navigation"><button type="button" onClick={() => move(-1)} disabled={screen === 0} aria-label="Previous screen" title="Previous"><span aria-hidden="true">←</span></button><span className="agent-exp-position" aria-live="polite" aria-atomic="true"><span className="agent-exp-sr-only">Screen </span>{screen + 1}<span aria-hidden="true"> / </span><span className="agent-exp-sr-only"> of </span>{QUERY_PRESENTATION_SCREENS.length}</span><button type="button" onClick={() => move(1)} disabled={screen === QUERY_PRESENTATION_SCREENS.length - 1} aria-label="Next screen" title="Next"><span aria-hidden="true">→</span></button></nav>
  </dialog>, document.body);
}
