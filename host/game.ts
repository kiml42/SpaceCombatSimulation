/** Set by the build (vite.config.ts), from the source of everything a battle's course depends on. */
declare const __GAME__: string | undefined;

/** Which game this is: two of the same play the same orders out the same. */
export const GAME = typeof __GAME__ === "undefined" ? "" : __GAME__;
