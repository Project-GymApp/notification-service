import type { FAILURE_CLASSES } from '../validate';

/** Why a message was abandoned; a closed set, never a provider's own words. */
export type FailureClass = (typeof FAILURE_CLASSES)[number];
