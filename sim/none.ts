/**
 * An empty list to read in place of one that is missing, shared and frozen:
 * `?? NONE` rather than `?? []`, which makes a new array on every call, and
 * many of these are asked of every ship every step.
 */
export const NONE: readonly never[] = Object.freeze([]);
