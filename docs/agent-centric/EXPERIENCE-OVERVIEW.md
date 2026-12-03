# Option 4 experience overview

The floating Preview controls include **Experience overview**, matching the launch pattern in Option 1. It opens a five-screen web presentation, leaving the dashboard mounted beneath it. It explains the value and work model before introducing the annotated layout.

## Presentation narrative

The overview presents five screens, one at a time, without a top bar. Previous/Next arrows and a quiet position indicator remain at the bottom. Left/Right keys navigate screens while focus is outside the incident moment controls. A close button and Escape return to the dashboard. There is no autoplay. Transitions respect reduced motion, each screen change focuses its heading, and longer content remains vertically scrollable.

1. **Why this landing page exists** — retain the opening “An operator arrives…” context, the two persona names and their questions, and the three core landing questions. Persona descriptions, context metrics and shared-permission commentary are omitted from the presentation.
2. **Working model** — keep concise Job, Task category and Incident definitions, plus the three benefit statements. Keep the Jobs-view versus Incidents-view distinction. Remove example blocks, the 13-jobs/3-checks arithmetic and the category footnote; the incident screen demonstrates the relationship visually.
3. **One incident, connected work** — selectable Monitoring, Review and Verification moments follow INC-317. Keep only a short phase summary, linked jobs, owners, statuses and the open-incident indicator. Remove the operator/outcome block, authority explanation and closing notes. Review does not imply execution. Verification follows recorded execution: five-minute mean utilization improves from 92% to 68%, meeting the ≤75% criterion; routing stability remains pending and the incident stays open.
4. **Why each section earns its place** — preserve the complete skeleton illustration and its right-side annotations. Eight Jobs cards, six incident rows, one decision and two suggestions remain. The illustration and its card styling are unchanged.
5. **How this creates value** — retain four values: Understand before investigating, Supervise work at scale, Focus human judgment, and Know what is resolved. The fourth explains that users can see which outcomes are verified and which issues still need monitoring. Review prompts, Basis and scope, and readiness notes are omitted from the presentation.

The incident moment remains selected when moving between screens. Only the current screen is exposed to assistive technology. All selection and navigation state stays local to the viewer.

## Layout illustration

The illustration retains eight Jobs cards in two columns and four rows, with the readable Capacity checks example in row three on the left. Seven skeleton cards preserve glyph/title, total, status counts and agent-mark anatomy. Incidents is one continuous pane with the readable featured incident, five skeleton rows and pagination. Suggested retains one readable row and a second skeleton row. Your decisions retains the single real review row. Muted skeletons use the documented Harbor CSS classes with animation disabled; they represent additional content rather than loading.

Five numbered annotations explain the reason for each region and its interaction. The illustration is readable HTML/CSS, independent of product components and state. The original five-slide assets remain in `src/features/agent-centric/overview/assets/` as a prior milestone; the current overview does not load them. The preceding layout-only version is preserved in `milestones/overview-before-value-story.tgz`; the longer continuous narrative is preserved in `milestones/overview-before-five-screens.tgz`.

## Evidence and scope

- Persona responsibilities: local Operator and AI Admin briefs in `cnc-context-persona/personas-v3/01-operator.md` and `03-ai-admin.md`. These are reference inputs, not modified by the presentation.
- Product model: the accepted Option 4 direction and its real prototype snapshots from `agent-centric-model.js`, `agent-scale-model.js` and `incident-thread-model.js`.
- Story adapter: `overview/experience-story.js` selects explicit incident/job membership and returns fresh copies. Phase changes cannot advance actual work. Focused tests cover membership, future jobs, authority, execution, measurements and state isolation.
- Illustrative records explain the interaction model. Production effectiveness, grouping suitability and operator comprehension require stakeholder and user validation.

## Isolation and controls

Use **Back to dashboard** or Escape to return to the product. The native modal prevents accidental interaction with the underlying dashboard. Closing restores focus to Experience overview and preserves page scroll and the selected incident dock.

Presentation state is local. It never changes the URL or filters, submits a decision, starts work, or opens/closes a product incident. The dashboard, task cards and data models remain unchanged. Options 1–3 retain their existing presentation and product experiences.
