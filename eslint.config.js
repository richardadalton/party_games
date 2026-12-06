// A small ESLint setup: catch real mistakes, leave style to Prettier. Run with `npm run lint`.
import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-prototype-builtins': 'error',
    },
  },
  // Node: the server, game rules, tests and scripts.
  { files: ['server/**', 'games/*/*.js', 'test/**', 'scripts/**', '*.js'], languageOptions: { globals: globals.node } },
  // Browser: hub pages and game clients. (Market Day's engine.js runs in both.)
  { files: ['public/**', 'games/*/client/**'], languageOptions: { globals: globals.browser } },
];
