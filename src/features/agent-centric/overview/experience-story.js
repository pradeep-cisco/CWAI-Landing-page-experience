import { getAgentCentricSnapshot } from '../agent-centric-model.js';
import { buildScaleSnapshot, jobCategory } from '../agent-scale-model.js';
import { buildIncidentSnapshot, getIncidentJobs } from '../incident-thread-model.js';
import { getTaskId, JOB_TASKS } from '../agent-job-tasks.js';

const INCIDENT_ID = 'INC-317';
const CAPACITY = 'capacity-checks';
const TASK_IDS = [CAPACITY, 'remediation', 'verification'];

export const STORY_MOMENTS = Object.freeze([
  {
    id: 'monitoring', label: 'Monitoring', title: 'Capacity checks underway',
    summary: 'West link utilization reached 92% (five-minute mean). Agents are checking capacity and alternate paths.',
    operatorAction: 'Inspect the incident evidence and progress while the permitted assessments continue.',
    operatorOutcome: 'Understands the measured condition without gathering each assessment manually.',
    governanceNote: 'For INC-317, the existing work is read-only. No corrective operation or production approval is established.',
  },
  {
    id: 'review', label: 'Review', title: 'Path change needs review',
    summary: 'Three completed checks support a scoped path change awaiting review. No change has been issued.',
    operatorAction: 'Review the versioned proposal, evidence and change limits; authorize or hold within delegated authority.',
    operatorOutcome: 'Applies judgment at the consequential decision instead of operating every technical step.',
    governanceNote: 'Authority applies to the named target and proposal version. Submission alone does not establish execution.',
  },
  {
    id: 'verification', label: 'Verification', title: 'Recovery checks continue',
    summary: 'The authorized change has completed. Routing-stability checks are still running.',
    operatorAction: 'Follow the remaining verification. A completed change is not yet a resolved incident.',
    operatorOutcome: 'Can distinguish the executed change from evidence that the intended outcome was achieved.',
    governanceNote: 'The recorded change, its authorized scope and the verification evidence remain distinguishable.',
  },
].map(Object.freeze));

/** A fresh view of real concept records; selecting a moment never advances product work. */
export function getPresentationStory(state = 'monitoring') {
  const moment = STORY_MOMENTS.find(item => item.id === state) || STORY_MOMENTS[0];
  const snapshot = buildIncidentSnapshot(buildScaleSnapshot(getAgentCentricSnapshot(2, 'main')), moment.id);
  const incident = snapshot.incidents.find(item => item.id === INCIDENT_ID);
  const incidentJobs = getIncidentJobs(snapshot, INCIDENT_ID);
  const capacityJobs = snapshot.jobs.filter(job => getTaskId(job) === CAPACITY);
  const linkedCapacity = incidentJobs.filter(job => getTaskId(job) === CAPACITY);
  const change = incidentJobs.find(job => job.id === 'R-41');
  const utilization = incidentJobs.find(job => job.id === 'V-51');
  const executionRecorded = Boolean(change?.operation?.state === 'completed'
    && snapshot.actions.some(record => record.incidentId === INCIDENT_ID && record.operationId === change.operation.id));

  return {
    moment: { ...moment },
    incident: { id: incident.id, title: incident.title, stage: incident.stage, state: incident.state },
    category: {
      title: JOB_TASKS.find(task => task.id === CAPACITY).title,
      total: capacityJobs.length,
      incidentJobs: linkedCapacity.length,
      otherJobs: capacityJobs.length - linkedCapacity.length,
    },
    groups: TASK_IDS.map(id => {
      const jobs = incidentJobs.filter(job => getTaskId(job) === id).map(job => ({
        id: job.id, title: job.title, status: job.status, agent: job.agent,
        inputJobIds: [...job.inputJobIds], state: jobCategory(job),
      }));
      return { id, title: JOB_TASKS.find(task => task.id === id).title, jobs, future: jobs.length === 0 };
    }),
    metrics: executionRecorded && utilization?.resultMetrics ? structuredClone(utilization.resultMetrics) : null,
    executionRecorded,
    decisionRequired: snapshot.decisions.some(decision => decision.incidentId === INCIDENT_ID && decision.state === 'open'),
    incidentOpen: incident.resolution == null && !['resolved', 'closed', 'completed'].includes(String(incident.state).toLowerCase()),
  };
}
