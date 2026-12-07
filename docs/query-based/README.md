# Option 5 · Query-based

Entry: `/network-monitoring?exploration=query-based`. Choose **05 · Query-based** in any floating Preview panel. Options 1–4 retain their layouts, fixtures and URLs; Option 4 remains the default.

## Operator outcomes

- Understand a network issue through a query grounded in existing incident and job records.
- Request additional read-only checks without duplicating existing work.
- Supervise the exact change requiring judgment; distinguish approval, execution and verified results.
- Follow ongoing incidents without leaving the query, and open the Jobs manager by task category.
- Establish a time-bounded watch with an explicit notification condition and visible data gaps.

## Layout and interactions

The query is the primary entry, with a single quiet heading and no fleet-metric utility row. A compact cue beside Incidents retains requests needing input; its details open within that rail. Jobs is a compact secondary strip below the query workspace. Browse tasks keeps all eight non-empty categories available, while All jobs opens the manager. The query retains most of the page’s visual emphasis and surrounding negative space. Task categories are types of work, not separate incidents or organizational workgroups.

Six contextual starters are grouped under Understand, Check and Follow, with two visible at a time. They prepare an editable request and never start work. The composer includes an incident-context picker, prompt tips, a clear-draft action and keyboard guidance. Selected incident Jobs requests can open the manager with that exact incident as the search scope. Incident selection adds a removable context chip without overwriting the draft. Configuration requests include an adjustable 30-minute or 2-hour lookback; submitted checks retain that evidence window when reused. The composer has a faint blue-purple edge light that settles on focus or a non-empty draft. Suggestions do not rotate or type themselves.

The right rail lists explicit Option 4 incidents, four per page. A small activity line rotates between recorded contributing jobs; no new source observation is invented by that rotation. Reading or pausing the rail stops this motion. Selecting an incident expands its detail rail and narrows the query workspace without overlaying or dimming it. Previous/Next and Back to Incidents keep navigation local. Linked jobs open in the Option 5 Jobs manager and can lead back to incident context.

The visual treatment uses the existing Magnetic One CD dark shell, Harbor controls and assistant message component, with custom query composition and compact incident visuals. Motion is subtle, does not reorder incidents and respects reduced-motion preferences.

## Demonstration journey

1. **Explain West–Core:** prepare the request, edit it if needed, and send it to inspect INC-317 and its three capacity jobs. The recorded five-minute mean is 92%; cause is not established.
2. **Check recent changes:** prepare the request, choose its time window and send it to link CFG-402 and DNT-403 to the same incident. Asking again reuses these jobs. Findings-only questions do not start work.
3. **Next update:** capacity checks support R-41 v1. Configuration differences do not establish causation.
4. **Review proposal:** inspect one SR policy on XR-WEST-0129, the evidence and rollback boundary. Authorize or hold. A query alone never grants change authority.
5. **Next update:** effective approval precedes OP-317 execution. A later completion record starts verification. V-51 records 68%; V-52 remains open, so the incident remains open.
6. **Keep watching:** choose a two-hour, read-only notification rule. The floating panel can replay fresh observations, telemetry loss or expiry. Pausing or expiring the watch leaves incident jobs intact.
7. **Jobs:** open any task category, filter the fleet records and inspect an exact linked job without switching to Option 4.

The floating panel offers Play story, Next update and Reset. Playback pauses at review and incomplete verification. It never bypasses a required decision. All data, query routing, records and actions are local demonstration fixtures; there is no live agent, model or CNC connection.

## Verification

The model tests cover fleet reuse, exact job membership, query scope, duplicate prevention, authority boundaries, source prerequisites, watch notifications and time ordering. The production build and browser checks cover query submission, incident inspection, review, execution, verification, Jobs navigation and option switching.
