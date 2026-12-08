# Option 5 experience overview

Open **Preview · 05 · Query-based**, then **Experience overview**. The presentation follows Option 4's five-screen explanation and visual treatment, with no top bar and simple Previous/Next arrows. Escape or Close returns to the dashboard and restores focus to the launch action.

## Narrative

1. **Why this landing page exists** introduces the NOC operator and AI governance operator through the questions each brings. It retains the three core questions: What happened? What can I do? What should I do next?
2. **Working model** explains a Job, Task category and Incident, then shows how a conversation thread retains the question, agent work and decisions. This preserves the work definitions used in Option 4.
3. **One question, connected work** follows INC-317 through Prepare, Converse and Supervise. An attachment prepares context without submitting a query. Send opens the conversation. Linked capacity jobs contribute evidence, and a scoped proposal surfaces the decision. Approval, execution and verified recovery remain distinguishable.
4. **Why each section earns its place** uses an Option 5 layout illustration with readable examples and quiet skeleton content. Right-side annotations explain the query, persistent Incidents, compact Jobs launch, Threads and rich conversation responses.
5. **How this creates value** connects the interaction model to operator outcomes: ask with relevant context, follow connected work, apply human judgment and resume with retained history.

## Presentation behavior and isolation

The viewer uses the same native full-screen dialog and dark editorial styling as Option 4. Only the current screen is exposed to assistive technology. Screen changes focus the heading and reset the viewer scroll. Arrow keys navigate, the selected story moment survives screen navigation, and motion respects reduced-motion preferences. There is no autoplay.

Presentation examples are local illustrations. The viewer receives only an `onClose` callback and cannot submit questions, change scope, issue approvals or write to conversation storage. It never advances the product demonstration. While it is open, source-story timers and the incident feed pause. Closing preserves the existing query, attachment, conversation and jobs. Options 1–4 and their presentations remain unchanged.

Option 5 now opens for bare landing URLs. Explicit earlier-option URLs continue to select their original experiences.

## Security report

No security issues identified in this change. Boundaries considered: escaped React content, native modal isolation, presentation-only state, and separation from product actions and stored conversations. No dependencies, external requests or authority controls are added.
