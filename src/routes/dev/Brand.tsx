import { Logo } from '../../components/Logo';
import styles from './Brand.module.css';

// Preview of every logo use (DS-02), matching the Logo board on the design canvas.
export function Brand() {
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Logo</h1>
      <p className={styles.sub}>The official WMT logo. Never redrawn, stretched or recoloured.</p>

      <div className={styles.grid}>
        <section className={styles.card}>
          <div className={`${styles.stageHeader} ${styles.dark}`}>
            <Logo variant="coloured" height={40} />
          </div>
          <div className={styles.caption}>
            <p className={styles.captionTitle}>Coloured, on dark and on photos</p>
            <p className={styles.captionLine}>Website, join, sign in and sign-in code: top left</p>
          </div>
        </section>

        <section className={styles.card}>
          <div className={styles.light} style={{ display: 'flex' }}>
            <div className={styles.sideMenu}>
              <Logo variant="coloured-on-light" height={40} />
            </div>
          </div>
          <div className={styles.caption}>
            <p className={styles.captionTitle}>Coloured, on white</p>
            <p className={styles.captionLine}>Admin console: top of the side menu; documents</p>
          </div>
        </section>

        <section className={styles.card}>
          <div className={`${styles.stage} ${styles.teal}`}>
            <Logo variant="white" height={96} />
          </div>
          <div className={styles.caption}>
            <p className={styles.captionTitle}>One colour, white</p>
            <p className={styles.captionLine}>On teal or any busy colour</p>
          </div>
        </section>

        <section className={styles.card}>
          <div className={`${styles.stage} ${styles.light}`}>
            <Logo variant="black" height={96} />
          </div>
          <div className={styles.caption}>
            <p className={styles.captionTitle}>One colour, black</p>
            <p className={styles.captionLine}>Print and stamps</p>
          </div>
        </section>

        <section className={styles.card}>
          <div className={`${styles.stage} ${styles.light}`}>
            <div className={styles.icons}>
              <img className={styles.round} src="/icons/icon-512.png" width={120} height={120} alt="App icon" />
              <img src="/icons/icon-maskable-192.png" width={60} height={60} alt="Maskable app icon" />
              <img src="/icons/apple-touch-icon.png" width={60} height={60} alt="iPhone home screen icon" />
              <img src="/favicon.svg" width={32} height={32} alt="Browser tab icon" />
            </div>
          </div>
          <div className={styles.caption}>
            <p className={styles.captionTitle}>App icon and browser tab</p>
            <p className={styles.captionLine}>The mark alone on near-black</p>
          </div>
        </section>

        <section className={styles.card}>
          <div className={`${styles.stage} ${styles.dark}`}>
            <img src="/splash/splash-1170x2532.png" width={117} height={253} alt="iPhone launch screen" />
          </div>
          <div className={styles.caption}>
            <p className={styles.captionTitle}>Splash screen</p>
            <p className={styles.captionLine}>Installed app launch: coloured logo on near-black</p>
          </div>
        </section>
      </div>
    </main>
  );
}
