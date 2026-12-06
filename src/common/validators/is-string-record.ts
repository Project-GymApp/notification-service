import { ValidateBy, type ValidationOptions } from 'class-validator';

/** A plain object whose every value is a string. */
export const IsStringRecord = (options?: ValidationOptions) =>
  ValidateBy(
    {
      name: 'isStringRecord',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((v) => typeof v === 'string'),
      },
    },
    options,
  );
