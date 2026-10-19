/**
 * Plain CommonJS rather than jest.config.ts: a TypeScript config file would
 * pull in ts-node purely to read this file, which is a dependency for nothing.
 */
/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\.spec\.ts$',
  transform: { '^.+\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  collectCoverageFrom: ['src/**/*.ts'],
  coverageDirectory: 'coverage',
  testEnvironment: 'node',
  // Broker behaviour - expiry, dead-letter routing, redelivery - runs against
  // a real RabbitMQ via Testcontainers and needs room.
  testTimeout: 120000,
  setupFilesAfterEach: undefined,
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  // The retention suite must never be lost in the scroll. Reported first.
  testSequencer: '<rootDir>/tests/sequencer.js',
};
