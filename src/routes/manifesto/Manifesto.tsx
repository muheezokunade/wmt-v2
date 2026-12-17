import { SubHeader, skyEnd } from '../../components/ui';
import { ManifestoText } from './ManifestoText';
import s from './Manifesto.module.css';

/** MAN-01: Our manifesto, from You → Settings → About. */
export function Component() {
  return (
    <>
      <SubHeader title="Our manifesto" backTo="/you/settings" />
      <div className={s.body}>
        <ManifestoText level={2} heroRef={skyEnd} />
      </div>
    </>
  );
}
