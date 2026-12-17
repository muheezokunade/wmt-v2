import { Button, SubHeader, skyEnd } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useShareCard } from '../../components/useShareCard';
import { useAuth } from '../../lib/auth';
import { manifestoCard } from '../../lib/shareCard';
import { useMyShareCards } from '../../lib/shareCards';
import { ManifestoText } from './ManifestoText';
import s from './Manifesto.module.css';

/** MAN-01: Our manifesto, from You → Settings → About. CARD-02: and its share card, behind `more_share_cards`. */
export function Component() {
  const cards = useMyShareCards(useSpace().id, useAuth().user?.id);
  const { share, sheet } = useShareCard();
  return (
    <>
      <SubHeader title="Our manifesto" backTo="/you/settings" />
      <div className={s.body}>
        <ManifestoText level={2} heroRef={skyEnd}>
          {cards.on && <Button block className={s.share} onClick={() => share(manifestoCard())}>Share our manifesto</Button>}
        </ManifestoText>
      </div>
      {sheet}
    </>
  );
}
