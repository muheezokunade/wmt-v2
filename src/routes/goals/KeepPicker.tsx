import { Chip } from '../../components/ui';
import { keepWords } from '../../lib/simulator/words';
import s from './Goals.module.css';
import sim from './Simulator.module.css';

const KEEPS = [0.5, 0.6, 0.8, 0.9, 1];

/** GOAL-SIM 2: how often it's kept, 0 to 1, with their own pace first when there is one. Moving it reads and saves nothing. */
export function KeepPicker({ id, label, keep, own, onKeep }: { id: string; label: string; keep: number; own: number | null; onKeep: (keep: number) => void }) {
  return (
    <>
      <label className={s.label} htmlFor={id}>{label}</label>
      <input id={id} className={sim.simSlider} type="range" min={0} max={20} step={1} value={Math.round(keep * 20)}
        aria-valuetext={keepWords(keep)} onChange={(e) => onKeep(Number(e.target.value) / 20)} />
      <div role="radiogroup" aria-label={`${label}, quick choices`}>
        {own !== null && <Chip mode="radio" selected={keep === own} className={sim.simOwn} onClick={() => onKeep(own)}>My own pace</Chip>}
        <div className={sim.simKeeps}>
          {KEEPS.map((k) => <Chip key={k} mode="radio" selected={keep === k && k !== own} className={sim.simKeep} onClick={() => onKeep(k)}>{k * 100}%</Chip>)}
        </div>
      </div>
    </>
  );
}
