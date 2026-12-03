import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { JOB_TASKS } from '../agent-job-tasks.js';
import { Purpose, WorkModel, IncidentStory, ReviewOutcomes } from './ExperienceNarrative.jsx';
import './agent-experience-overview.css';

const REGIONS = [
  { id: 1, title: 'Your decisions', text: 'Required authority takes priority over routine progress.', detail: 'Review the exact scope, evidence and limits.', tone: 'review' },
  { id: 2, title: 'Jobs', text: 'Task categories make ongoing work scannable while preserving mixed job statuses.', detail: 'Select a category → Jobs manager', tone: 'work' },
  { id: 3, title: 'Incidents', text: 'Network meaning stays visible across the particular jobs responding to an issue.', detail: 'Select an incident → right-side details', tone: 'work' },
  { id: 4, title: 'Suggested', text: 'Optional follow-ups stay distinct from required decisions.', detail: 'Open relevant existing work.', tone: 'optional' },
  { id: 5, title: 'Start job', text: 'One clear entry delegates new work without competing action links.', detail: 'Choose a capability and scope.', tone: 'work' },
];

const SCREENS = [
  { id: 'purpose', label: 'Purpose and personas' }, { id: 'model', label: 'Working model' },
  { id: 'story', label: 'Incident story' }, { id: 'layout', label: 'Landing layout' }, { id: 'value', label: 'Value' },
];

function Marker({ number, tone = 'work' }) {
  return <span className="agent-exp-marker" data-tone={tone} aria-hidden="true">{number}</span>;
}

function Skeleton({ width = '100%', circle = false }) {
  return <span className={`hbr-css__skeleton hbr-css__skeleton-custom agent-exp-skeleton${circle ? ' agent-exp-skeleton-circle' : ''}`} style={{ width }} aria-hidden="true"/>;
}

function JobCard({ task }) {
  if (task.id === 'capacity-checks') return <div className="agent-exp-mini-card agent-exp-job" data-example="true" aria-label="Capacity checks example: 13 jobs, 8 running and 5 complete">
    <div className="agent-exp-job-top"><span className="agent-exp-glyph" aria-hidden="true">◴</span><strong>Capacity checks</strong><span className="agent-exp-total">13 <small>jobs</small></span></div>
    <div className="agent-exp-statuses"><span data-tone="running">8 Running</span><span data-tone="complete">5 Complete</span></div>
    <div className="agent-exp-job-bottom"><span className="agent-exp-agent" title="Capacity agent">C</span><span aria-hidden="true">→</span></div>
  </div>;
  return <div className="agent-exp-mini-card agent-exp-job agent-exp-schematic-job" aria-label={`${task.title}, shown schematically`}>
    <div className="agent-exp-job-top"><span className="agent-exp-glyph" aria-hidden="true"><Skeleton width="12px"/></span><Skeleton width="55%"/><Skeleton width="24px"/></div>
    <div className="agent-exp-skeleton-statuses"><Skeleton width="25%"/><Skeleton width="28%"/><Skeleton width="19%"/></div>
    <div className="agent-exp-job-bottom"><span className="agent-exp-agent-stack"><Skeleton width="16px" circle/><Skeleton width="16px" circle/></span><Skeleton width="12px"/></div>
  </div>;
}

function IncidentSkeleton() {
  return <li className="agent-exp-incident-skeleton" aria-hidden="true"><Skeleton width="78%"/><Skeleton width="52%"/><span><Skeleton width="5px" circle/><Skeleton width="33%"/></span></li>;
}

/** An explanatory illustration, with no controls connected to the product. */
function LandingLayout() {
  return <figure className="agent-exp-layout" aria-label="Option 4 layout: eight task cards in two columns, six visible incident rows, one decision and two suggestions. Additional content is shown schematically.">
    <div className="agent-exp-app">
      <div className="agent-exp-app-header">Crosswork AI<span>Layout illustration</span></div>
      <div className="agent-exp-app-body">
        <div className="agent-exp-rail" aria-hidden="true"><span>Home</span><span>Jobs</span><span>Admin</span><span>Incidents</span></div>
        <div className="agent-exp-app-content">
          <div className="agent-exp-context"><div><strong>All device groups <i>·</i> All agents</strong><small>13,523 devices · 8 device groups <span className="agent-exp-coverage-skeleton"><Skeleton width="68px"/></span></small></div><span className="agent-exp-start"><Marker number={5}/>+ Start job</span></div>
          <section className="agent-exp-region agent-exp-decision"><h3><Marker number={1} tone="review"/>Your decisions</h3><div className="agent-exp-mini-card"><div><strong>Review path adjustment</strong><small>West · SR policy WAN-WEST-PRIMARY</small></div><span className="agent-exp-review-label">Review</span></div></section>
          <div className="agent-exp-work-row">
            <section className="agent-exp-region agent-exp-jobs-region"><h3><Marker number={2}/>Jobs<span className="agent-exp-jobs-tools"><small>168 jobs</small><span>Jobs manager →</span></span></h3><div className="agent-exp-job-summary" aria-hidden="true">{[0,1,2,3].map(number => <Skeleton key={number} width={number === 0 ? '23%' : '19%'}/>)}</div><div className="agent-exp-job-grid">{JOB_TASKS.map(task => <JobCard key={task.id} task={task}/>)}</div></section>
            <section className="agent-exp-region agent-exp-incidents-pane"><h3><Marker number={3}/>Incidents<small>8 active</small></h3><ul className="agent-exp-incident-list" aria-label="Six visible incident rows"><li className="agent-exp-incident"><small>INC-317 · West–Core</small><strong>Capacity pressure</strong><p>Affected-link utilization reached 92%.</p><span>Needs review</span></li>{[1,2,3,4,5].map(number => <IncidentSkeleton key={number}/>)}</ul><div className="agent-exp-incident-pages"><span>1–6 of 8</span><span aria-hidden="true">‹　›</span></div></section>
          </div>
          <section className="agent-exp-region agent-exp-suggested"><h3><Marker number={4} tone="optional"/>Suggested <small>Optional</small></h3><div className="agent-exp-suggestions-pane"><div className="agent-exp-suggestion-row"><strong>Check event archive</strong><small>Troubleshooting</small></div><div className="agent-exp-suggestion-row agent-exp-suggestion-skeleton" aria-hidden="true"><Skeleton width="32%"/><Skeleton width="17%"/></div></div></section>
        </div>
      </div>
    </div>
    <figcaption>Full layout with readable examples. Muted skeletons represent additional content.</figcaption>
  </figure>;
}

export default function AgentExperienceOverview({ onClose }) {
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

  const move = direction => setScreen(current => Math.max(0, Math.min(SCREENS.length - 1, current + direction)));
  const onKeyDown = event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.target.closest('.agent-exp-story-selector, input, select, textarea, [contenteditable="true"]')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      move(event.key === 'ArrowRight' ? 1 : -1);
    }
  };
  const screenProps = index => ({
    ref: node => { screensRef.current[index] = node; },
    className: 'agent-exp-slide', hidden: screen !== index,
    role: 'group', 'aria-roledescription': 'slide',
    'aria-label': `${index + 1} of ${SCREENS.length}: ${SCREENS[index].label}`,
    'data-kind': SCREENS[index].id,
  });
  if (typeof document === 'undefined') return null;
  return createPortal(<dialog ref={dialogRef} className="agent-exp-viewer agent-exp-carousel" aria-label="Crosswork AI experience overview" onKeyDown={onKeyDown} onCancel={event => { event.preventDefault(); onClose(); }}>
    <button className="agent-exp-close" type="button" onClick={onClose} aria-label="Close overview" title="Back to dashboard"><span aria-hidden="true">×</span></button>
    <div className="agent-exp-stage" ref={stageRef}><div className="agent-exp-sheet agent-exp-deck">
      <section {...screenProps(0)}><Purpose/></section>
      <section {...screenProps(1)}><WorkModel/></section>
      <section {...screenProps(2)}><IncidentStory/></section>
      <section {...screenProps(3)}><header className="agent-exp-chapter-heading"><span className="agent-exp-eyebrow">04 · The landing layout</span><h2 tabIndex={-1}>Why each section earns its place</h2><p>The page combines network understanding, visibility into agent work and the decisions requiring the operator. Detail stays available when needed.</p></header><div className="agent-exp-explanation"><LandingLayout/><ol className="agent-exp-annotations" aria-label="Layout annotations">{REGIONS.map(region => <li key={region.id}><Marker number={region.id} tone={region.tone}/><div><h3>{region.title}</h3><p>{region.text}</p>{region.detail && <small>{region.detail}</small>}</div></li>)}</ol></div></section>
      <section {...screenProps(4)}><ReviewOutcomes/></section>
    </div></div>
    <nav className="agent-exp-navigation" aria-label="Presentation navigation"><button type="button" onClick={() => move(-1)} disabled={screen === 0} aria-label="Previous screen" title="Previous"><span aria-hidden="true">←</span></button><span className="agent-exp-position" aria-live="polite" aria-atomic="true"><span className="agent-exp-sr-only">Screen </span>{screen + 1}<span aria-hidden="true"> / </span><span className="agent-exp-sr-only"> of </span>{SCREENS.length}</span><button type="button" onClick={() => move(1)} disabled={screen === SCREENS.length - 1} aria-label="Next screen" title="Next"><span aria-hidden="true">→</span></button></nav>
  </dialog>, document.body);
}
