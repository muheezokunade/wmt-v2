import s from './CoachOrb.module.css';

/** The coach's face: first light over the horizon. While it thinks, the sun keeps rising. */
export const CoachOrb = ({ size, rising = false }: { size: number; rising?: boolean }) => (
  <span className={s.orb} style={{ width: size, height: size }} data-rising={rising || undefined} aria-hidden="true"><i /><b /></span>
);
