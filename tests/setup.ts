import 'reflect-metadata';

// Jest setup. No database to migrate, no schema to create - the service owns
// no datastore (FR-029), so there is nothing to prepare but the clock.
jest.setTimeout(120_000);
