import { useLookChoice } from '../../app/useLookPrayers';
import { lookChoices, looksEnabled, setLookChoice, type LookChoice } from '../../lib/looks';
import section from './You.module.css';
import s from './LookPicker.module.css';

const labels: Record<LookChoice, string> = { plain: 'Plain', dawn: 'Dawn', dusk: 'Dusk', auto: 'Auto' };
const descriptions: Record<LookChoice, string> = {
  plain: 'The original look.',
  dawn: 'Warm light and a sunrise sky.',
  dusk: 'Deep purple and a dusk sky.',
  auto: 'Dawn from Fajr, Dusk from Maghrib.',
};

export function LookPicker() {
  const selected = useLookChoice();
  if (!looksEnabled) return null;
  return (
    <section className={section.section} aria-labelledby="settings-look">
      <h2 id="settings-look">Look</h2>
      <p className={section.help}>Your choice is saved on this device.</p>
      <div className={s.choices} role="radiogroup" aria-labelledby="settings-look">
        {lookChoices.map((choice) => (
          <label key={choice} className={s.option}>
            <input type="radio" name="wmt-look" checked={selected === choice} onChange={() => setLookChoice(choice)} />
            <span className={s.swatch} aria-hidden="true">
              {(choice === 'auto' ? (['dawn', 'dusk'] as const) : [choice]).map((preview) => (
                <span key={preview} className={s.sky} data-look={preview}><i /></span>
              ))}
            </span>
            <span><strong>{labels[choice]}</strong><small>{descriptions[choice]}</small></span>
          </label>
        ))}
      </div>
    </section>
  );
}
