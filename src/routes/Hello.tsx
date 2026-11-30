import styles from './Hello.module.css';

export function Hello() {
  return (
    <main className={styles.page}>
      <div className={styles.inner}>
        <section className={styles.hero} aria-labelledby="hello-title">
          <p className={styles.label}>WMT v2</p>
          <h1 id="hello-title" className={styles.title}>
            Hello
          </h1>
          <p className={styles.line}>One day. One goal. One another.</p>
        </section>
        <p className={styles.meta}>The new app is being built. Nothing here is live yet.</p>
      </div>
    </main>
  );
}
