/**
 * A phone, either way up: narrow, or too short for the toolbars to wrap. Styles spell it out in their
 * `@media`, which Stylelint cannot read through an interpolation; keep them the same.
 */
export const SMALL_SCREEN = "(width <= 800px), (height <= 500px)";
