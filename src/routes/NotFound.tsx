import { Link } from 'react-router-dom';
import styles from './NotFound.module.css';

// Placeholder until F-13 builds the real 404 page.
export function NotFound() {
  return (
    <main className={styles.page}>
      <div className={styles.inner}>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.line}>
          <Link to="/">Go home</Link>
        </p>
      </div>
    </main>
  );
}
