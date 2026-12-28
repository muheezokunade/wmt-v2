# WMT — Goal Simulator & Your Future Self
## Product Requirements and Engineering Implementation Brief

We want to introduce a new feature into We Move Tomorrow (WMT) called the Goal Simulator, alongside a collective experience called Your Future Self.

Before implementing anything, inspect the existing codebase, particularly the goal creation flow, goal management, daily actions, recurring tasks, completion tracking, monthly reviews, user preferences and existing design system.

Understand how these components interact and identify the most appropriate integration points. Reuse existing infrastructure wherever possible. Avoid creating parallel systems or duplicating existing functionality.

## 1. Product vision

The fundamental question this feature should answer is:

“What would my life look like if I stayed consistent with my current commitments?”

WMT already helps members stay accountable for their daily actions. We now want to help them visualise the long-term impact of those actions.

A member reading one page today might struggle to appreciate the significance of that effort. However, seeing that the same commitment could translate into 365 pages in a year and 1,825 pages in five years makes the value of consistency tangible.

The feature should make small, sustainable commitments feel meaningful.

It should be motivational, personalised, interactive and grounded in realistic mathematical projections.

## 2. Product architecture

The feature should have two interconnected experiences:

A. Goal Simulator
Individual goal-level projections.

B. Your Future Self
A consolidated projection of what a member could achieve across all their active goals.

Both experiences should use the same underlying calculation engine.

## 3. Goal Simulator — Entry points

### A. During goal creation

Integrate a lightweight, live simulation into the existing goal creation flow.

Once a member provides sufficient measurable information, automatically generate a preview of what their commitment could produce over time.

Example:

Goal: Read books
Commitment: 3 pages
Frequency: Every day

Display:

“Three pages a day could become 1,095 pages in a year. That's approximately four complete 250-page books.”

Allow the member to expand the preview and explore other scenarios before saving their goal.

The preview should update immediately when the member changes their commitment or frequency.

Avoid introducing unnecessary steps or making goal creation more demanding.

### B. Existing goals

Every eligible existing goal should have a “Simulate My Future” action accessible from its details page.

The simulator should automatically populate the member's existing goal information.

Members should be able to experiment with different scenarios without modifying their actual commitments.

Only update a real goal when the member explicitly chooses to apply and confirms the changes.

### C. Goals overview

Introduce a discoverable entry point for “Your Future Self” within the existing Goals experience.

Avoid adding unnecessary bottom navigation items.

## 4. Supported goal types

The simulation engine should support measurable commitments across all existing WMT pillars.

Examples include:

FAITH
- Qur’an memorisation
- Qur’an recitation
- Islamic books
- Arabic learning
- Daily adhkar sessions

HEALTH
- Exercise sessions
- Walking distance
- Running distance
- Workout duration

LEARNING
- Books and pages
- Courses
- Study hours
- Language learning
- Lessons completed
- Practice questions

WORK AND CAREER
- Deep work hours
- Business development
- Job applications
- Portfolio projects
- Professional development

FINANCE
- Daily, weekly or monthly savings
- Contributions towards financial targets

CUSTOM GOALS
- User-defined measurable activities and units

These are examples. Map them to the existing WMT pillar structure without creating unnecessary new pillars.

Support standard and custom measurement units, including fractional values such as half a page.

For goals that cannot be meaningfully quantified, offer session-based projections where appropriate.

Never invent numerical outcomes for qualitative goals.

For example, 100 hours of studying Arabic can be projected. Becoming fluent cannot be guaranteed.

## 5. Interactive simulation controls

Members should be able to adjust:

- Activity or goal
- Quantity per session
- Measurement unit
- Frequency
- Specific scheduled days
- Start date
- End date
- Expected consistency
- Existing progress
- Target quantity, where applicable

Support the following projection periods:

- 7 days
- 30 days
- One calendar quarter
- Three months
- Six months
- One year
- Two years
- Three years
- Five years
- Ten years
- Custom number of days
- Custom future date

A member should be able to simulate precisely 700 days if they wish.

Clearly distinguish calendar periods from fixed day counts.

All projections should update immediately as the member adjusts the controls.

## 6. Consistency modelling

Consistency is a fundamental part of the WMT experience.

Members should be able to explore different consistency scenarios through an interactive slider ranging from 0% to 100%.

Provide convenient presets:

- 50%
- 60%
- 80%
- 90%
- 100%
- My actual consistency, when available

The 80% scenario should be visually identifiable as the WMT benchmark, while remaining distinct from WMT's existing daily completion and penalty rules.

For new goals, show both the 80% and 100% projections.

For existing goals with sufficient history, prioritise the member's demonstrated consistency.

Do not assume every member will maintain perfect consistency.

## 7. Calculation engine

Build a reusable, deterministic and independently testable calculation engine.

The core calculations must not depend on an LLM or external AI service.

Basic forward simulation:

Projected additional progress =
Quantity per session × Scheduled opportunities × Expected consistency

Projected total progress =
Existing verified progress + Projected additional progress

Count scheduled opportunities using the actual recurrence schedule and calendar wherever possible.

Account for:

- Different month lengths
- Leap years
- Selected weekdays
- Weekly and monthly commitments
- User time zones
- Goal start and end dates
- Paused periods
- Existing progress
- Fractional quantities
- Completed and archived goals
- Changes in goal commitments
- Revision or rest days

For fixed targets, calculate an estimated completion date.

Where appropriate, distinguish between completing a specific target and continuing the habit beyond that target.

Do not accidentally double-count existing progress or historical completion.

Maintain precision internally and apply appropriate rounding only when displaying results.

Clearly distinguish recorded achievements from estimated future outcomes.

## 8. Meaningful outcome conversions

The simulator should translate raw numerical projections into relatable outcomes.

Examples:

READING
1,095 pages = approximately 4 complete books and 95 additional pages, assuming 250 pages per book.

ARABIC
30 minutes × 4 sessions weekly × 52 weeks = 104 hours of learning.

EXERCISE
3 sessions weekly × 52 weeks = 156 exercise sessions.

SAVINGS
₦1,000 daily × 365 days = ₦365,000.

QUR’AN MEMORISATION
Half a page daily × 365 days = 182.5 pages of potential new memorisation.

Allow members to customise relevant conversion assumptions, such as average book length.

Always disclose assumptions behind conversions.

For Qur’an-related goals:

- Respect the member's selected Mushaf or page convention.
- Use verified Qur’an metadata for accurate Surah, Juz and page conversions.
- Account for existing memorisation progress.
- Support dedicated revision days.
- Distinguish new memorisation from revision and recitation.
- Avoid implying that completing a page guarantees permanent retention.

If accurate conversions are unavailable, display the original measurement rather than presenting misleading information.

## 9. Compare possible futures

Allow members to compare three trajectories:

1. Their current demonstrated consistency.
2. The WMT 80% consistency benchmark.
3. Full consistency.

Example:

Goal: Read five pages daily.

Current consistency: 60%.

Annual projections:

- Current trajectory: 1,095 pages
- At 80% consistency: 1,460 pages
- At 100% consistency: 1,825 pages

Generate a contextual insight:

“Improving your consistency from 60% to 80% could help you read an additional 365 pages this year without increasing your daily commitment.”

Where a member already exceeds 80%, ensure the comparison remains appropriate and encouraging.

Allow members to compare alternative commitments as well.

For example:

- One page every day
- Three pages every day
- Five pages three times a week

Make it easy to understand the trade-off between frequency, quantity and consistency.

## 10. Behaviour-based projections

The simulator should evolve as the member generates more tracking history.

New members:
Use their intended commitments and clearly labelled assumptions.

Existing members:
Use their actual completion history to generate personalised projections.

Consider supporting:

- Last 7 days
- Last 30 days
- Last 90 days
- Lifetime goal history

Calculate consistency at the individual goal level using eligible scheduled opportunities.

Do not automatically substitute the member's overall WMT daily score for their goal-specific consistency.

Respect existing rules around pardons, pauses, excused days, incomplete days and schedule changes.

Where actual quantities are recorded, use those quantities.

Where only binary completion is available, clearly identify progress as estimated from the scheduled commitment.

Establish a reasonable minimum history threshold before presenting behaviour-based projections as reliable.

Document and test this threshold.

## 11. Your Future Self — Whole-life simulation

This should be one of the most emotionally compelling experiences in WMT.

Aggregate all eligible active goals into a personalised future projection.

Example:

“Meet yourself on December 31, 2027.”

“If you maintain your current commitments at 80% consistency, here's what you could achieve.”

FAITH
- Memorise 146 pages of the Qur’an.
- Complete 250 recitation sessions.

LEARNING
- Read 8 books.
- Complete 83 hours of Arabic studies.

HEALTH
- Complete 125 exercise sessions.

WORK
- Invest 146 hours in building your business.

FINANCE
- Save ₦292,000.

All displayed outcomes must be generated from the member's actual goals and calculation engine.

Allow members to:

- Select a future date.
- Adjust their overall simulated consistency.
- Use individual goal consistency rates.
- Include or exclude specific goals.
- Expand individual pillars.
- Explore individual goal projections.
- Compare their current trajectory with alternative scenarios.

Avoid double-counting linked goals and daily actions.

Never combine incompatible measurement units into a meaningless overall total.

Include an optional summary of the weekly time commitment required where reliable duration data exists.

This should help members understand whether their collective ambitions are sustainable.

## 12. Reverse goal simulation

Allow members to work backwards from a desired outcome.

Example:

“I want to read 20 books in 2027.”

Inputs:

- Target: 20 books
- Average book length: 250 pages
- Available time: 365 days
- Frequency: Every day
- Expected consistency: 80%
- Existing progress: 0 pages

Required reading:

5,000 ÷ (365 × 0.8)
= approximately 17.12 pages per scheduled reading day.

Recommended commitment:
18 pages per scheduled reading day.

Allow members to explore alternative schedules and see how the required commitment changes.

Support:

- Desired outcome
- Target date
- Available days
- Expected consistency
- Existing progress
- Preferred frequency
- Maximum preferred commitment

Where a target is unrealistic under the member's chosen constraints, provide practical alternatives:

- Extend the deadline.
- Increase available frequency.
- Adjust the target.
- Change the commitment.

Allow members to convert a reverse simulation into a real WMT goal through the existing goal creation flow.

Handle zero consistency, expired deadlines and already-completed targets gracefully.

## 13. Milestone predictions

Where a meaningful target exists, calculate anticipated milestone dates.

Examples:

- First 100 pages
- First completed book
- First 50 hours of learning
- First ₦100,000 saved
- Completion of a selected Qur’an memorisation target
- 25%, 50%, 75% and 100% of a goal

Display these as a simple, motivating timeline.

Clearly communicate that dates are estimates based on the selected consistency and schedule.

## 14. Monthly review integration

Integrate the simulator into WMT's existing monthly review experience.

Where historical projections are available, show members how their future trajectory has changed.

Example:

“At the beginning of January, you were projected to finish six books this year. Based on your recent consistency, you're now on course to finish nine.”

Support historical projection snapshots where necessary.

Distinguish changes caused by:

- Improved consistency
- Reduced consistency
- Increased commitments
- Goal modifications
- Changes in remaining time

Never fabricate historical projections when no snapshot or reliable reconstruction is available.

## 15. User experience and visual design

Follow WMT's existing design language, typography, colours, components and navigation patterns.

The experience should feel native to the application.

Prioritise:

- Mobile-first design
- Low-end Android performance
- Minimal data consumption
- Fast, responsive calculations
- Accessible interactions
- Clear typography
- Lightweight visualisations
- Existing dark mode support, where applicable

Suggested interface elements:

- Large projected outcome
- Interactive consistency slider
- Time horizon selector
- Cumulative progress chart
- Alternative trajectory comparison
- Milestone timeline
- Meaningful outcome cards
- Expandable calculation explanations

Use progressive disclosure.

The default view should be simple enough for a member to understand within a few seconds.

Advanced controls should be available without overwhelming the initial experience.

Avoid making the simulator look like a financial spreadsheet or a complex analytics dashboard.

## 16. Psychological and motivational principles

This feature must reinforce sustainable consistency.

A member reading one page every day should feel encouraged by the value of that commitment.

Avoid:

- Guilt-based messaging
- Shaming low consistency
- Automatically encouraging larger commitments
- Unrealistic promises
- Treating 100% consistency as the only successful outcome
- Presenting projections as guaranteed achievements
- Unnecessary competitive comparisons
- Assigning numerical values to spiritual rewards

Examples of appropriate language:

“Small actions add up.”

“Even at 60% consistency, you could still complete 219 pages this year.”

“Your current routine could take you further than you think.”

“See what happens when you keep showing up.”

## 17. Future AI Coach integration

Design the calculation engine so that WMT's AI Coach can consume its structured outputs in the future.

The AI Coach should eventually be able to:

- Interpret projections.
- Identify potentially overwhelming commitments.
- Suggest sustainable adjustments.
- Explain trade-offs.
- Help members reverse-engineer ambitious goals.
- Highlight meaningful improvements.
- Assist with monthly planning and reviews.

The calculation engine remains the source of truth.

AI should never independently invent or override the numerical projections.

The initial simulator must function fully without AI availability or AI-related operating costs.

## 18. Future shareability and growth

Prepare the architecture for optional shareable projection cards.

Example:

“By this time next year, my daily commitments could help me read 12 books, complete 100 hours of Arabic and memorise five Juz.”

“Built with We Move Tomorrow.”

Members must explicitly choose what to share.

Faith-related, financial and other sensitive information should remain private by default.

Do not introduce automatic sharing.

## 19. Engineering requirements

Inspect the existing architecture before selecting an implementation approach.

Requirements:

- Reuse existing goal and recurrence models.
- Reuse existing completion records.
- Build shared, pure calculation functions.
- Maintain strong typing.
- Avoid unnecessary database writes.
- Run lightweight simulations locally where appropriate.
- Avoid network requests on every slider adjustment.
- Preserve existing authentication and authorisation.
- Maintain existing RLS protections where applicable.
- Ensure strict member data isolation.
- Preserve backward compatibility.
- Support existing goals without requiring members to recreate them.
- Avoid destructive schema migrations.
- Provide rollback guidance for migrations.
- Use existing feature flag infrastructure where available.

Simulation experiments must never affect:

- Daily completion scores
- Streaks
- Coins
- Belts
- Buddy accountability
- Penalties
- Donations
- Existing goal commitments
- Historical completion records

Any change to a real commitment must pass through the existing authorised goal update process.

## 20. Testing and acceptance criteria

Include comprehensive unit, integration and end-to-end tests.

At minimum, verify:

- One page daily for 700 days at 100% = 700 pages.
- One page daily for 700 days at 80% = 560 pages.
- Half a page daily for 700 days at 100% = 350 pages.
- Three pages daily for 365 days at 80% = 876 pages.
- ₦1,000 daily for 365 days at 80% = ₦292,000.
- Thirty minutes four times weekly for exactly 52 weeks = 104 hours.
- Selected weekdays are counted correctly.
- Calendar quarters are calculated correctly.
- Leap years are handled correctly.
- Existing progress is counted once.
- Paused periods are handled correctly.
- Zero consistency does not cause calculation errors.
- Fractional commitments are supported.
- Reverse calculations round appropriately.
- Changing simulation controls does not mutate real goals.
- Users cannot access another member's projections.
- Existing goal creation and completion workflows remain functional.
- Simulations remain responsive on lower-powered mobile devices.

Add tests for edge cases discovered during the codebase audit.

## 21. Implementation priorities

### Phase 1 — Core simulator

- Shared calculation engine
- Live goal creation preview
- Existing goal simulation
- Adjustable quantities and frequencies
- Custom time horizons
- Consistency slider
- Meaningful outcome conversions
- Basic visualisations
- Simulator isolation and regression tests

### Phase 2 — Personalised projections

- Behaviour-based projections
- Multiple trajectory comparisons
- Your Future Self
- Reverse simulation
- Milestone predictions

### Phase 3 — Longitudinal experience

- Projection history
- Monthly review integration
- AI Coach integration
- Shareable projection cards

Build Phase 1 with the architecture required to support subsequent phases without a major rewrite.

## 22. Execution instructions

Begin with a codebase audit and produce a concise implementation plan covering:

1. Existing architecture and relevant files.
2. Current data models and their limitations.
3. Proposed integration points.
4. Required database changes, if any.
5. Calculation engine design.
6. UI and user journey.
7. Risks and edge cases.
8. Testing strategy.
9. Implementation sequence.

Then proceed with Phase 1 implementation, following the repository's existing engineering conventions and review process.

Where existing architecture supports the requirements, use it.

Where a product decision is genuinely unresolved, document the assumption and make it easy to change.

Do not silently introduce breaking changes.

After implementation, run all relevant tests, type checks, lint checks and production builds.

Provide a final engineering report containing:

- What was implemented
- Files changed
- Database migrations
- Screenshots of key user journeys
- Tests executed and results
- Outstanding limitations
- Any deviations from this brief
- Recommended next phase

Do not deploy to production without explicit approval.

## Final product principle

The feature should make a member pause and think:

“If I can achieve all of this by simply staying consistent with what I have already committed to, then I have every reason to keep showing up.”

That is the experience we are building.
