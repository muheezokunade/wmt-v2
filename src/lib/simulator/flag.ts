/** GOAL-SIM: behind its own switch, off in production until Muheez says (Reviewer #830 c790, rule 9). */
export const goalSimulatorEnabled = import.meta.env.VITE_GOAL_SIMULATOR === 'true';
