// TRIVIA-PRACTICE's build switch (Reviewer #830 00:12, 07:18): off, and only where Know a surah's is on too.
import { knowSurahEnabled } from './knowSurahSwitch';

export const triviaEnabled = knowSurahEnabled && import.meta.env.VITE_QURAN_TRIVIA === 'true';
