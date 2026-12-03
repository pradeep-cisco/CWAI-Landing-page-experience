import { useMemo, useState } from 'react';
import { getPresentationStory, STORY_MOMENTS } from './experience-story.js';
import './experience-narrative.css';

export function Purpose() {
  return <>
    <header className="agent-exp-purpose-heading"><h2 tabIndex={-1}>Why this landing page exists</h2><p>An operator arrives to network issues and agent work already underway. They need to understand the situation, follow the response and make the decisions that require their authority.</p></header>
    <div className="agent-exp-personas">
      <article><h3>NOC operator</h3><blockquote>“What is affected, what is being handled, and where do I need to act?”</blockquote></article>
      <article><h3>AI governance operator</h3><blockquote>“Is agent work staying within its permitted scope, and what needs review?”</blockquote></article>
    </div>
    <dl className="agent-exp-questions"><div><dt>What happened?</dt><dd>Understand the issue and established findings</dd></div><div><dt>What can I do?</dt><dd>Delegate a new scoped assessment</dd></div><div><dt>What should I do next?</dt><dd>Separate required decisions from optional follow-ups</dd></div></dl>
  </>;
}

export function WorkModel() {
  return <>
    <header className="agent-exp-chapter-heading"><h2 tabIndex={-1}>Working model</h2></header>
    <div className="agent-exp-terms">
      <article><span className="agent-exp-term-index">01</span><h3>Job</h3><p>One scoped execution of an agent task, with its own owner, status and evidence.</p><footer>Makes the agent’s work inspectable.</footer></article>
      <article><span className="agent-exp-term-index">02</span><h3>Task category</h3><p>Jobs grouped by the kind of work they perform.</p><footer>Makes ongoing work scannable.</footer></article>
      <article><span className="agent-exp-term-index">03</span><h3>Incident</h3><p>A network condition, its evidence and the jobs responding to it.</p><footer>Preserves the issue’s context across agents.</footer></article>
    </div>
    <div className="agent-exp-two-lenses"><p><strong>The Jobs view organises the work.</strong> It reveals what is running, waiting, ready for review or complete.</p><p><strong>The Incidents view explains the response.</strong> It connects the relevant jobs addressing one network condition.</p></div>
  </>;
}

function StoryJobs({ group }) {
  return <section className="agent-exp-story-lane" data-future={group.future}><h4>{group.title}</h4>{group.future ? <div className="agent-exp-future"><strong>{group.id === 'remediation' ? 'No proposal yet' : 'Not started'}</strong><span>{group.id === 'remediation' ? 'Complete the required assessments first.' : 'Verification follows confirmed execution.'}</span></div> : <div className="agent-exp-story-jobs">{group.jobs.map(job => <article key={job.id} data-state={job.state}><div><span>{job.id}</span><small>{job.status}</small></div><strong>{job.title}</strong><p>{job.agent}</p></article>)}</div>}</section>;
}

export function IncidentStory() {
  const [state, setState] = useState('monitoring');
  const story = useMemo(() => getPresentationStory(state), [state]);
  return <>
    <header className="agent-exp-chapter-heading"><h2 tabIndex={-1}>One incident, connected work</h2></header>
    <div className="agent-exp-story-selector" role="group" aria-label="Illustrative incident moments">{STORY_MOMENTS.map((moment, index) => <button type="button" key={moment.id} aria-pressed={moment.id === state} onClick={() => setState(moment.id)}><span>{String(index + 1).padStart(2,'0')}</span>{moment.label}</button>)}</div>
    <div className="agent-exp-story-snapshot" data-story-state={state}>
      <div className="agent-exp-story-title"><div><span>{story.incident.id} · West–Core</span><h3>{story.moment.title}</h3></div><span className="agent-exp-incident-open">Incident open</span></div>
      <p className="agent-exp-story-summary" aria-live="polite">{story.moment.summary}</p>
      <div className="agent-exp-story-lanes">{story.groups.map(group => <StoryJobs key={group.id} group={group}/>)}</div>
      {story.metrics && <div className="agent-exp-story-proof"><strong>{story.metrics.before}% <span>→</span> {story.metrics.after}%</strong><p>Comparable five-minute mean utilization.<br/>Meets the ≤{story.metrics.criterion}% criterion.</p></div>}
    </div>
  </>;
}

const OUTCOMES = [
  ['Understand before investigating', 'Explain the issue, the established evidence and what is still unknown.'],
  ['Supervise work at scale', 'Find ongoing work and constraints without reconstructing a flat list of jobs.'],
  ['Focus human judgment', 'Identify which decision needs your authority and distinguish it from optional follow-ups.'],
  ['Know what is resolved', 'See which outcomes have been verified and which issues still need monitoring.'],
];

export function ReviewOutcomes() {
  return <>
    <header className="agent-exp-chapter-heading"><h2 tabIndex={-1}>How this creates value</h2></header>
    <div className="agent-exp-outcomes">{OUTCOMES.map(([title,text],index) => <article key={title}><span>{String(index + 1).padStart(2,'0')}</span><div><h3>{title}</h3><p>{text}</p></div></article>)}</div>
  </>;
}
