import { mkdirSync, writeFileSync } from "node:fs";
import { formOf, writeBattle } from "../scenarios/battleFile.js";
import { prologue, PROLOGUE } from "../scenarios/prologue.js";

/**
 * Write out the campaign's prologue as it stands at a few of its steps, for
 * `tests/battleFile.test.ts` to check that later versions still read them:
 *
 *     pnpm exec tsx scripts/keepBattles.ts 2026-12-27
 *
 * into `tests/fixtures/battles/2026-12-27/`. Keep new ones when what a battle
 * holds has changed a good deal, and never write over old ones: being old is
 * what they are for.
 */
const name = process.argv[2];
if (name === undefined) throw new Error("give a name to keep them under, such as the date");
const into = new URL(`../tests/fixtures/battles/${name}/`, import.meta.url);
mkdirSync(into);

const form = formOf(prologue());
const play = prologue();
for (const kept of ["fitting_claw", "stripping_on", "more_raiders"]) {
    while (PROLOGUE.steps[play.playing]!.name !== kept) play.step();
    // Part way in, as a save need not be at a step's start.
    for (let i = 0; i < 300; i++) play.step();
    writeFileSync(new URL(`${kept}.battle`, into), await writeBattle(play, form));
}
