// ESLint (flat config, no packages to install): `npm run lint`.
const browser = Object.fromEntries(['window', 'document', 'location', 'history', 'navigator', 'fetch', 'URL', 'URLSearchParams',
  'matchMedia', 'IntersectionObserver', 'ResizeObserver', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestIdleCallback', 'requestAnimationFrame', 'cancelAnimationFrame', 'console', 'performance', 'AbortSignal'].map((g) => [g, 'readonly']));
const serviceworker = Object.fromEntries(['self', 'caches', 'fetch', 'URL', 'Response', 'Request', 'setTimeout', 'clearTimeout', 'console'].map((g) => [g, 'readonly']));
const node = Object.fromEntries(['process', 'console', 'fetch', 'Response', 'URL', 'URLSearchParams', 'setTimeout', 'clearTimeout'].map((g) => [g, 'readonly']));

const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-redeclare': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-const-assign': 'error',
  'no-self-assign': 'error',
  'no-shadow-restricted-names': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'eqeqeq': ['error', 'always', { null: 'ignore' }],
  'no-var': 'error',
  'prefer-const': 'error',
  'no-implied-eval': 'error',
  'no-eval': 'error',
  'no-new-func': 'error',
  'no-script-url': 'error',
};

export default [
  { ignores: ['_site/**', '.wrangler/**', 'm/**', 'p/**', 'data/**', 'tools/**', 'thumbs/**', '**/*.min.js', 'node_modules/**'] },
  { files: ['js/**/*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: browser }, rules },
  { files: ['functions/**/*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...serviceworker, HTMLRewriter: 'readonly', Headers: 'readonly', AbortSignal: 'readonly' } }, rules },
  { files: ['sw.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: serviceworker }, rules },
  { files: ['scripts/**/*.mjs', 'worker/**/*.mjs', 'tests/**/*.js', 'tests/**/*.mjs', 'eslint.config.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: node }, rules },
  // tests feed javascript: links on purpose, to check they are rejected
  { files: ['tests/**'], rules: { 'no-script-url': 'off' } },
];
