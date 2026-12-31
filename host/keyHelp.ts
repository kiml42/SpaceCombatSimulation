/**
 * What a screen's keys and mouse do, as rows of the table `KeyHelp` shows
 * behind a button in its footer.
 */

/** One row of the table: what to press, and what it does. */
export interface KeyRow {
    readonly keys: string;
    readonly does: string;
}

/** What the Battle and Skirmish routes add, where a battle can be wound back and given orders. */
export const ORDER_KEYS: readonly KeyRow[] = [
    { keys: ", (comma)", does: "Step back once, paused" },
    { keys: "Shift-click, Shift-drag", does: "Pick more ships of the same side, or take one back" },
    { keys: "Double-click a ship", does: "Pick every ship of its design on its side" },
    { keys: "A", does: "Pick the picked ship's whole side" },
    {
        keys: "Right-click a ship, or hold a finger on it",
        does: "Order the picked ships to attack it, if an enemy, or defend it, if a friend, at the hold and speed on the order bar; Ctrl to add to their orders",
    },
    {
        keys: "Right-click an asteroid, wreck or marker, or hold a finger on it",
        does: "Order the picked ships with claws to mine or salvage it, and the rest to go close to it and stay there, at the hold and speed on the order bar; Ctrl to add to their orders, so waypoints one after another are a route, each passed on from within 100 m",
    },
    { keys: "K, D, R, H", does: "Attack, defend, ram or dock with the next ship clicked; Ctrl to add to their orders" },
    { keys: "G, U", does: "Scavenge from, or deliver to, the next ship clicked; an asteroid is scavenged too" },
    { keys: "W", does: "Flee the next enemy clicked, or hide behind the next friend or wreck, until told otherwise" },
    {
        keys: "Enter",
        does: "Dock, scavenge or deliver without a target, wherever their doctrine would go; or flee every enemy",
    },
    { keys: "S", does: "Stop: clear the picked ships' orders, back to doctrine, letting go of any wreck in the claw" },
    { keys: "P", does: "Open or close their doctrine; with one ship, click a mount to tell it alone" },
];

/** The keys and mouse every battle view answers to, from `battleView`. */
export const BATTLE_KEYS: readonly KeyRow[] = [
    { keys: "Space", does: "Pause, or play" },
    { keys: ". (full stop)", does: "Step once, paused" },
    { keys: "F", does: "Frame everything again, or the picked ship and its target" },
    {
        keys: "Ctrl+A",
        does: "Cycle the arcs drawn: off, where guns point, where guns fire (yellow when on target), and where enemy guns reach: where every enemy gun can reach what it is fighting",
    },
    { keys: "C", does: "Colour rounds and beams by the side that fired them, or draw them as light" },
    { keys: "T", does: "Hide or show each side's ships down the edges" },
    {
        keys: "V",
        does: "Cycle the picked ships' paths, coasting under gravity: none, or against what each is fighting (else the nearest well), the nearest well (else the world), or the world; picked ships with different frames all against the world, and none while landed",
    },
    {
        keys: "M",
        does: "Turn sound on or off: what a microphone on the picked ship's hull picks up, its own engines and guns and whatever hits it. Space carries no sound, so nothing else is heard",
    },
    { keys: "Escape", does: "Let the picked ship go; with none picked, open the menu" },
    { keys: "Drag", does: "Pan" },
    { keys: "Scroll or pinch", does: "Zoom" },
    {
        keys: "Click or tap a ship",
        does: "Pick it out: its target marked with the range to it, only its arcs drawn, and it or its target shown close up in a window when off screen or too small",
    },
    { keys: "Click a window or tile", does: "Pick its ship and frame it" },
];

/** Those where the player is a ship of their own, which is picked whenever nothing else is (`BattleView.playAs`). */
export const PLAYED_KEYS: readonly KeyRow[] = BATTLE_KEYS.map((row) =>
    row.keys === "Escape" ? { ...row, does: "Go back to your own ship; with that picked, open the menu" } : row,
);
