const tseslint = require('typescript-eslint');

/**
 * Two architectural guarantees are enforced here rather than left to review,
 * because both are the kind of thing a reasonable change breaks silently.
 */
const FORBIDDEN_IN_SRC = [
  {
    name: 'resend',
    message: 'Only src/provider/resend.adapter.ts may import the provider SDK - the spec promises the provider is replaceable.',
  },
  { name: 'typeorm', message: 'This service owns no datastore (FR-029, SC-005).' },
  { name: 'pg', message: 'This service owns no datastore (FR-029, SC-005).' },
  { name: 'ioredis', message: 'This service owns no cache (FR-030).' },
  { name: 'redis', message: 'This service owns no cache (FR-030).' },
  {
    name: 'bullmq',
    message: 'The broker is the queue (research R-101). A job library retains payloads, which FR-030 forbids.',
  },
  {
    name: 'pg-boss',
    message: 'pg-boss archives completed jobs with their payload (research R-101).',
  },
];

module.exports = tseslint.config(
  { ignores: ['node_modules/', 'dist/', 'build/', 'coverage/', '*.min.js'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: FORBIDDEN_IN_SRC }] },
  },
  {
    // The single permitted exception, declared last so it wins. Everything
    // else in src/ still cannot reach the SDK.
    files: ['src/provider/resend.adapter.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: FORBIDDEN_IN_SRC.filter((p) => p.name !== 'resend') },
      ],
    },
  },
  { files: ['tests/**/*.ts'], rules: { '@typescript-eslint/no-unused-vars': 'off' } },
  {
    // CommonJS config and tooling files legitimately use require().
    files: ['*.js', 'tests/sequencer.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
