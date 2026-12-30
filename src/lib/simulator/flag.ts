/** GOAL-SIM: behind its own switch, off in production until Muheez says (Reviewer #830 c790, rule 9). */
export const goalSimulatorEnabled = import.meta.env.VITE_GOAL_SIMULATOR === 'true';
/** GOAL-SIM 3: history, the month review's comparison, the coach's sums and the share card. Its own switch, off, and it needs the other two. */
export const goalSimulator3 = import.meta.env.VITE_GOAL_SIMULATOR_3 === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true' && goalSimulatorEnabled;
