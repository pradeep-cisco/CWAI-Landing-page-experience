import test from 'node:test';
import assert from 'node:assert/strict';
import { getAgentCentricSnapshot } from '../src/features/agent-centric/agent-centric-model.js';
import { buildScaleSnapshot, jobCategory } from '../src/features/agent-centric/agent-scale-model.js';
import { buildIncidentSnapshot, getIncidentJobs } from '../src/features/agent-centric/incident-thread-model.js';
import { STORY_MOMENTS, getPresentationStory } from '../src/features/agent-centric/overview/experience-story.js';

const states = ['monitoring', 'review', 'verification'];
const jobsFor = story => story.groups.flatMap(group => group.jobs);

test('presentation moments expose only the actual scoped incident records for each phase', () => {
  assert.deepEqual(STORY_MOMENTS.map(moment => moment.id), states);
  const expected = {
    monitoring: ['C-21', 'C-22', 'C-23'],
    review: ['C-21', 'C-22', 'C-23', 'R-41'],
    verification: ['C-21', 'C-22', 'C-23', 'R-41', 'V-51', 'V-52'],
  };
  for (const state of states) {
    const story = getPresentationStory(state);
    const model = buildIncidentSnapshot(buildScaleSnapshot(getAgentCentricSnapshot(2, 'main')), state);
    const original = getIncidentJobs(model, 'INC-317');
    assert.deepEqual(jobsFor(story).map(job => job.id), expected[state]);
    assert.equal(story.incident.id, 'INC-317');
    assert.equal(story.incident.title, 'Capacity pressure');
    assert.deepEqual(story.groups.map(group => group.id), ['capacity-checks', 'remediation', 'verification']);
    for (const job of jobsFor(story)) {
      const source = original.find(item => item.id === job.id);
      assert.ok(source, `${state}: ${job.id} must be explicitly associated with INC-317`);
      assert.deepEqual(job, {
        id: source.id, title: source.title, status: source.status, agent: source.agent,
        inputJobIds: source.inputJobIds, state: jobCategory(source),
      });
    }
    for (const group of story.groups) assert.equal(group.future, group.jobs.length === 0);
  }
});

test('category volume and incident membership remain different views of the same work', () => {
  for (const state of states) {
    assert.deepEqual(getPresentationStory(state).category, {
      title: 'Capacity checks', total: 13, incidentJobs: 3, otherJobs: 10,
    });
  }
  const review = getPresentationStory('review');
  assert.deepEqual(review.groups[1].jobs[0].inputJobIds, ['C-21', 'C-22', 'C-23']);
  const verification = getPresentationStory('verification');
  assert.deepEqual(verification.groups[2].jobs.map(job => job.inputJobIds), [['R-41'], ['R-41', 'V-51']]);
});

test('required review never implies controller execution or the existence of future verification jobs', () => {
  const monitoring = getPresentationStory('monitoring');
  assert.equal(monitoring.decisionRequired, false);
  assert.equal(monitoring.executionRecorded, false);
  assert.deepEqual(monitoring.groups.slice(1).map(group => [group.jobs, group.future]), [[[], true], [[], true]]);
  assert.equal(monitoring.metrics, null);

  const review = getPresentationStory('review');
  assert.equal(review.decisionRequired, true);
  assert.equal(review.executionRecorded, false);
  assert.equal(review.groups[1].jobs[0].status, 'Review required');
  assert.deepEqual(review.groups[2].jobs, []);
  assert.equal(review.groups[2].future, true);
  assert.equal(review.metrics, null);
});

test('recorded execution enables measured verification while the incident remains open', () => {
  const story = getPresentationStory('verification');
  assert.equal(story.executionRecorded, true);
  assert.equal(story.decisionRequired, false);
  assert.equal(story.metrics.before, 92);
  assert.equal(story.metrics.after, 68);
  assert.equal(story.metrics.unit, '%');
  assert.equal(story.metrics.criterion, 75);
  assert.match(story.metrics.source, /five-minute/);
  assert.deepEqual(story.groups[2].jobs.map(job => [job.id, job.state]), [['V-51', 'completed'], ['V-52', 'running']]);
  for (const state of states) assert.equal(getPresentationStory(state).incidentOpen, true);
});

test('each call returns independent data and unsupported states use Monitoring', () => {
  const baseline = getPresentationStory('verification');
  const modified = getPresentationStory('verification');
  modified.moment.title = 'Changed';
  modified.incident.state = 'closed';
  modified.category.incidentJobs = 999;
  modified.groups[1].jobs[0].inputJobIds.push('unrelated');
  modified.groups[2].jobs.pop();
  modified.metrics.after = -1;
  assert.deepEqual(getPresentationStory('verification'), baseline);
  assert.deepEqual(getPresentationStory(), getPresentationStory('monitoring'));
  assert.deepEqual(getPresentationStory('unknown'), getPresentationStory('monitoring'));
  assert.equal(Object.isFrozen(STORY_MOMENTS), true);
  assert.ok(STORY_MOMENTS.every(Object.isFrozen));
});
