/** Confirmed operator decisions are presentation records, never executable grants. */
const ACTION_CATEGORY = { AUTHORIZE: 'approval', HOLD: 'hold', METRO_SCOPE: 'scope', START_WATCH: 'permission' };
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
const stateOf = model => model?.queryBackendState;
const jobOf = (model, id) => model?.jobs?.find(job => job.id === id);
const current = model => model?.sourceState === 'current';
const equal = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a), other = Object.keys(b);
  return keys.length === other.length && keys.every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
};
const modelTime = model => model?.observedAt || model?.lastConfirmedAt;
const minuteLabel = value => value === '120' ? '2 hours' : '30 minutes';
const hasProposal = job => Boolean(job?.incidentId === 'INC-317' && job.proposal?.id && Number.isSafeInteger(job.proposal.version) && job.proposal.version > 0 && Array.isArray(job.proposal.targets) && job.proposal.targets.length && job.proposal.targets.every(target => typeof target === 'string' && target));

function fromAfterModel(model, category) {
  const state = stateOf(model), time = modelTime(model);
  if (!state || typeof time !== 'string' || !current(model)) return null;
  const base = { version: 1, category, actor: 'You', time };
  if (['approval', 'hold'].includes(category)) {
    const job = jobOf(model, 'R-41');
    if (!hasProposal(job) || job.current === false) return null;
    const proposal = job.proposal;
    const common = {
      ...base, entity: { type: 'incident', id: 'INC-317' }, incidentId: 'INC-317', jobId: job.id,
      scope: proposal.scope || job.scope, proposalId: proposal.id, proposalVersion: proposal.version,
      targets: [...proposal.targets],
    };
    if (category === 'hold') {
      if (state.phase !== 'review' || state.held !== true || job.status !== 'Held' || job.operation || job.approval?.state === 'effective') return null;
      return freeze({
        ...common, id: `hold:${proposal.id}:v${proposal.version}`, actionType: 'HOLD', outcome: 'held',
        title: 'Held path adjustment',
        details: [{ label: 'Proposal', value: `${proposal.id} · v${proposal.version}` }, { label: 'Target', value: proposal.targets.join(', ') }, { label: 'Effect', value: 'Change remains unissued' }],
        userText: `Held R-41 version ${proposal.version} for ${proposal.targets.join(', ')}.`,
        receiptText: 'The change is on hold and remains unissued. Read-only checks continue; no approval was granted.',
      });
    }
    const grant = job.approval;
    if (state.phase !== 'approved' || !grant?.id || grant.state !== 'effective' || grant.current === false || grant.proposalId !== proposal.id || grant.proposalVersion !== proposal.version || !equal(grant.targets, proposal.targets) || job.operation) return null;
    return freeze({
      ...common, id: `approval:${grant.id}`, actionType: 'AUTHORIZE', outcome: 'approved', authorityId: grant.id,
      title: 'Approved path adjustment',
      details: [{ label: 'Proposal', value: `${proposal.id} · v${proposal.version}` }, { label: 'Target', value: proposal.targets.join(', ') }, { label: 'Authority', value: grant.id }, { label: 'Execution', value: 'Not issued at approval' }],
      userText: `Approved R-41 version ${proposal.version} for ${proposal.targets.join(', ')}.`,
      receiptText: 'Approval is effective for this proposal version and target only. No controller operation has been issued; execution and verification will be recorded separately.',
    });
  }
  if (category === 'scope') {
    const job = jobOf(model, 'REACH-319');
    if (!job || job.current === false || state.metroNeedsScope !== false || !['30', '120'].includes(state.metroWindow) || job.status !== 'Waiting for source access') return null;
    return freeze({
      ...base, id: `scope:REACH-319:${state.metroWindow}:${state.clock}`, actionType: 'METRO_SCOPE', outcome: 'provided',
      entity: { type: 'job', id: job.id }, jobId: job.id, title: 'Provided assessment window', scope: job.scope,
      details: [{ label: 'Job', value: job.id }, { label: 'Window', value: `Last ${minuteLabel(state.metroWindow)}` }, { label: 'Access', value: 'Archived-source access is still required' }],
      userText: `Selected the last ${minuteLabel(state.metroWindow)} for REACH-319.`,
      receiptText: 'The assessment window is recorded. This supplies scope only; archived-source access and production-change authority were not granted.',
    });
  }
  if (category === 'permission') {
    const watch = state.watch;
    if (!watch || watch.incidentId !== 'INC-317' || watch.status !== 'watching' || !['worsening', 'findings', 'decision'].includes(watch.rule) || watch.startedAt !== state.clock || ![30, 120].includes(watch.expiresAt - watch.startedAt)) return null;
    const incident = model.incidents?.find(record => record.id === watch.incidentId);
    if (!incident || incident.current === false) return null;
    const durationMinutes = watch.expiresAt - watch.startedAt;
    const condition = { worsening: 'Utilization rises by 5 points in 2 consecutive windows', findings: 'A new finding or decision is recorded', decision: 'A new decision is ready' }[watch.rule];
    return freeze({
      ...base, id: `permission:${watch.id}:${watch.startedAt}:${watch.rule}:${durationMinutes}`, actionType: 'START_WATCH', outcome: 'enabled',
      entity: { type: 'incident', id: watch.incidentId }, incidentId: watch.incidentId, title: 'Allowed read-only watch', scope: incident.scope,
      watch: { id: watch.id, rule: watch.rule, durationMinutes, startedAt: watch.startedAt, expiresAt: watch.expiresAt },
      details: [{ label: 'Watch', value: watch.id }, { label: 'Duration', value: minuteLabel(String(durationMinutes)) }, { label: 'Notify when', value: condition }, { label: 'Permission', value: 'Read-only notifications only' }],
      userText: `Allowed a ${durationMinutes}-minute read-only watch for ${watch.incidentId}.`,
      receiptText: 'The time-bounded read-only watch is enabled. This grants no production-change authority or additional source access.',
    });
  }
  return null;
}

/** Reject changed scope, expanded permission, invalid outcomes or unknown metadata. */
export function cleanOperatorDecision(value, model) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const canonical = fromAfterModel(model, value.category);
  return canonical && equal(value, canonical) ? canonical : null;
}

/** Only an accepted backend transition produces an operator decision receipt. */
export function buildOperatorDecision(beforeModel, afterModel, action = {}) {
  const category = ACTION_CATEGORY[action.type];
  const before = stateOf(beforeModel), after = stateOf(afterModel);
  if (!category || !before || !after || !current(beforeModel) || !current(afterModel)) return null;
  if (category === 'approval' || category === 'hold') {
    const beforeJob = jobOf(beforeModel, 'R-41'), afterJob = jobOf(afterModel, 'R-41');
    if (before.phase !== 'review' || before.held || beforeModel.permissions?.reviewChange === false || !beforeJob?.canReview || beforeJob.current === false || !hasProposal(beforeJob) || beforeJob.proposal.available !== true || beforeJob.proposal.reviewable === false || !equal(beforeJob.proposal.targets, afterJob?.proposal?.targets) || beforeJob.proposal.id !== afterJob?.proposal?.id || beforeJob.proposal.version !== afterJob?.proposal?.version) return null;
    if (category === 'approval' && (after.phase !== 'approved' || beforeJob.approval?.state === 'effective')) return null;
    if (category === 'hold' && (after.held !== true || before.held === true)) return null;
  } else if (category === 'scope') {
    if (before.metroNeedsScope !== true || after.metroNeedsScope !== false || after.metroWindow !== String(action.value) || !['30', '120'].includes(String(action.value))) return null;
  } else if (category === 'permission') {
    if (beforeModel.permissions?.startReadOnly === false || before.watch && before.watch.status !== 'expired' || !after.watch || before.watch?.startedAt === after.watch.startedAt || (action.incidentId !== undefined && action.incidentId !== 'INC-317') || after.watch.rule !== (action.rule || 'worsening') || after.watch.expiresAt - after.watch.startedAt !== Number(action.duration ?? 120)) return null;
  }
  return fromAfterModel(afterModel, category);
}
