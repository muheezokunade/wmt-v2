/** GOAL-SIM: behind its own switch, off in production until Muheez says (Reviewer #830 c790, rule 9). */
export const goalSimulatorEnabled = import.meta.env.VITE_GOAL_SIMULATOR === 'true';
/**
 * GOAL-SIM 2: own pace, comparisons, working back, milestones and Your Future Self. A switch of its own, off, and it needs
 * the first one too. Off means no link, no route and no extra read. (The routes and Goals spell the two names out, so the
 * build leaves the code out; a test keeps them the same.)
 */
export const goalSimulator2Enabled = goalSimulatorEnabled && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true';
/** GOAL-SIM 3: history, the month review's comparison, the coach's sums and the share card. Its own switch, off, and it needs the other two. */
export const goalSimulator3 = goalSimulator2Enabled && import.meta.env.VITE_GOAL_SIMULATOR_3 === 'true';
