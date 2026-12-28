import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // NO-REAL-ALADHAN (Reviewer, #830 28 Dec 07:04): browser tests take `test` from e2e/helpers/test.ts, which answers
    // api.aladhan.com with fixed times, so no spec depends on the real service.
    files: ['e2e/**/*.ts'],
    ignores: ['e2e/helpers/test.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: [{
        name: '@playwright/test',
        importNames: ['test'],
        message: "Import test (and expect) from './helpers/test' (or './test' inside helpers): it answers aladhan with fixed times.",
      }] }],
    },
  },
);
