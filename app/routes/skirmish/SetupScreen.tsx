import { styled } from "@linaria/react";
import { useEffect, useEffectEvent, useState } from "react";
import { SettingFields } from "~/features/settings/SettingFields";
import { useStorage } from "~/features/storage/StorageContext";
import { useLibrary } from "~/features/storage/useLibrary";
import { kg } from "~/editor/budget";
import { DEFAULT_SKIRMISH_SETTINGS, distinctNames, parseSkirmishSettings, type SkirmishSettings } from "~/scenarios/skirmish";
import { fleetHulls, type Budget, type Fleet, type ShipModuleKind } from "~/sim/index";
import { ALL_TECH, isTech, KIND_NAMES, STARTING_TECH, toggled } from "~/skirmish/techTree";
import { Button } from "~/ui/buttons/Button";
import { clampOnBlur } from "~/ui/fields/clamp";
import { Figures } from "../ship/ShipReport";
import { readSettings, SETTINGS_KEY, SETUP_FIELDS, settingsTexts, STOCK_SHIPS } from "./skirmishFields";
import { EMPTY, FleetChoices } from "./FleetChoices";
import {
    BATTLEFIELD_PRESETS,
    ENEMY_PRESETS,
    withBattlefield,
    withEnemyPreset,
    type BattlefieldPreset,
    type EnemyPreset,
} from "./skirmishPresets";

const Screen = styled.section`
    flex: 1.4;
    min-width: 0;
    padding: 1rem 1.2rem 2rem;
    overflow-y: auto;
    border-right: 1px solid var(--colour-border);

    h1 {
        margin: 0;
        color: var(--colour-heading);
        font-size: 1.3rem;
        font-weight: 600;
    }

    h2 {
        display: inline-block;
        margin: 0.8rem 0 0.4rem;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
        font-weight: 400;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }

    select {
        width: 100%;
    }

    summary {
        cursor: pointer;
    }

    /* No more specific than a class, so the styled paragraphs below set their own margins. */
    :where(p) {
        margin: 0.3rem 0 0;
        color: var(--colour-muted);
    }

    @media (width <= 800px) {
        border-right: none;
        border-bottom: 1px solid var(--colour-border);
    }
`;

const Intro = styled.p`
    margin: 0.4rem 0 1.2rem;
`;

/** A section of the setup that opens to show more, set apart from the rest. */
const Section = styled.details`
    margin-top: 1rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--colour-border);

    > summary h2 {
        margin: 0;
        color: var(--colour-heading);
        font-weight: 600;
    }

    > p:first-of-type {
        margin-bottom: 0.6rem;
    }
`;

const Cards = styled.div`
    column-gap: 1.6rem;
    columns: 16rem;

    > details,
    > div {
        padding-bottom: 0.6rem;
        break-inside: avoid;
    }
`;

/** The starting modules, two to a row. */
const TechList = styled.div`
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.2rem 0.8rem;
    margin-top: 0.4rem;

    label {
        display: flex;
        gap: 0.4rem;
        align-items: center;
    }
`;

const Buttons = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.5rem 0;

    > button {
        flex: 1;
    }
`;

const Field = styled.label`
    display: grid;
    grid-template-columns: 7.5rem 1fr;
    gap: 0.3rem;
    align-items: center;
    margin-bottom: 0.25rem;
    color: var(--colour-muted);
`;

/** A box to tick, its label after it. */
const Tick = styled.label`
    display: flex;
    gap: 0.4rem;
    align-items: center;
    margin-top: 0.6rem;
`;

/** What a choice above it means, under its box. */
const Hint = styled.p`
    margin: 0 0 0.7rem 7.8rem;
    font-size: var(--font-size-small);
`;

const Start = styled.div`
    margin: 1.2rem 0 0.4rem;

    > button {
        width: 100%;
        padding: 0.5rem;
        font-size: 1rem;
    }

    > p {
        margin-top: 0.4rem;
    }
`;

/** A way in for those who have a skirmish file, out of the way of those who do not. */
const Quiet = styled.button`
    padding: 0;
    border: none;
    background: none;
    color: var(--colour-link);
    text-decoration: underline;
    cursor: pointer;
`;

/** The budget boxes in tonnes and minutes, as the Evolution setup takes them. */
const UNITS: Record<keyof Budget, number> = { metal: 1000, fuel: 1000, build: 60 };
const BUDGET_ROWS: readonly { key: keyof Budget; label: string; title: string }[] = [
    { key: "metal", label: "metal t", title: "Hull, fittings and the metal in its holds" },
    { key: "fuel", label: "fuel t", title: "The fuel in its tanks as it sets out" },
    { key: "build", label: "build time min", title: "How long one robot would take to build every module" },
];
/** A build time in minutes as its box would read it, however long. */
const minutes = (seconds: number): string => `${Math.round((seconds / 60) * 100) / 100} min`;
const shownCost = (cost: Budget | null, key: keyof Budget): string =>
    cost === null ? "" : String(Math.round((cost[key] / UNITS[key]) * 100) / 100);

/** The settings kept from the last skirmish set up, or the defaults. */
export function keptSettings(storage: Pick<Storage, "getItem">): SkirmishSettings {
    try {
        const raw = storage.getItem(SETTINGS_KEY);
        return raw === null ? DEFAULT_SKIRMISH_SETTINGS : parseSkirmishSettings(JSON.parse(raw));
    } catch {
        return DEFAULT_SKIRMISH_SETTINGS;
    }
}

export interface SetupScreenProps {
    /** The enemy chosen and what it costs, or null where it would not fly; shown alone beside the setup. */
    /** The enemy chosen, and whether to picture it: not where it only sets the budget. */
    readonly onEnemy: (enemy: Fleet | null, pictured: boolean) => void;
    /** What the enemy costs, exactly, behind boxes showing it rounded; null where it would not fly. */
    readonly enemyCost: Budget | null;
    readonly read: (value: string) => Fleet | null;
    readonly onStart: (
        enemyValue: string,
        playerValue: string,
        settings: SkirmishSettings,
        budget: (cost: Budget) => Budget,
        name: string,
        /** The module kinds the player starts with unlocked. */
        tech: readonly ShipModuleKind[],
        /** Two players' names, the first to play first; absent for one against the evolving enemy. */
        players?: readonly [string, string],
        /** With two players, whether both build their own fleets, the enemy only setting the budget. */
        bothBuild?: boolean,
        /** With two players, how many rounds are fought in each place before its winner picks the next. */
        stay?: number,
    ) => void;
    /** Ask for a skirmish file to load in place of this setup. */
    readonly onImport: () => void;
}

/** The enemy preset these settings and this enemy are, or undefined: custom. */
function enemyPresetOf(enemy: string, settings: SkirmishSettings): EnemyPreset | undefined {
    return ENEMY_PRESETS.find((preset) => preset.enemy === enemy && preset.maxShips === settings.maxShips);
}

/** The battlefield preset these settings are, or undefined: custom. */
function battlefieldOf(settings: SkirmishSettings): BattlefieldPreset | undefined {
    const now = JSON.stringify(settingsTexts(settings));
    return BATTLEFIELD_PRESETS.find((preset) => JSON.stringify(settingsTexts(withBattlefield(settings, preset))) === now);
}

/** A fleet's or ship's name, from its value in the list: "fleet:Line of Battle" is Line of Battle, "ship:Stock/Corvette" Corvette. */
function nameOf(value: string): string {
    const rest = value.slice(value.indexOf(":") + 1);
    return value.startsWith("ship:") && rest.includes("/") ? rest.slice(rest.indexOf("/") + 1) : rest;
}

/** What a skirmish set up so is called until the player names it: "Small ships in an asteroid field". */
function suggestedName(enemy: string, settings: SkirmishSettings): string {
    const against = enemyPresetOf(enemy, settings)?.name ?? nameOf(enemy);
    return `${against} in ${battlefieldOf(settings)?.place ?? "a battlefield of your own"}`;
}

/** The settings kept from the last skirmish set up, against the enemy they suit; on a first visit, the first presets. */
function opening(storage: Pick<Storage, "getItem">): { enemy: string; settings: SkirmishSettings } {
    const first = ENEMY_PRESETS[0]!;
    let stored: string | null = null;
    try {
        stored = storage.getItem(SETTINGS_KEY);
    } catch {
        // Unreadable: a first visit.
    }
    if (stored === null) return { enemy: first.enemy, settings: withEnemyPreset(DEFAULT_SKIRMISH_SETTINGS, first) };
    const kept = keptSettings(storage);
    return { enemy: (ENEMY_PRESETS.find((preset) => preset.maxShips === kept.maxShips) ?? first).enemy, settings: kept };
}

/** Where the starting modules last chosen are kept. */
const TECH_KEY = "scs2d.skirmish.tech";

/** The starting modules last chosen, the core always among them; the default on a first visit. */
function keptTech(storage: Pick<Storage, "getItem">): ShipModuleKind[] {
    try {
        const raw = JSON.parse(storage.getItem(TECH_KEY) ?? "null") as unknown;
        if (Array.isArray(raw))
            return ALL_TECH.filter((kind) => kind === "core" || raw.some((k) => typeof k === "string" && isTech(k) && k === kind));
    } catch {
        // Unreadable: the default.
    }
    return [...STARTING_TECH];
}

/** Choose an enemy, a battlefield and a budget, and start a skirmish, whose fleet is built next in the fleet editor. */
export function SetupScreen({ onEnemy, enemyCost, read, onStart, onImport }: SetupScreenProps) {
    const storage = useStorage();
    const { ships, fleets } = useLibrary();
    const [start] = useState(() => opening(storage));
    const [texts, setTexts] = useState(() => settingsTexts(start.settings));
    const [enemy, setEnemy] = useState(start.enemy);
    const [name, setName] = useState("");
    const [tech, setTech] = useState(() => keptTech(storage));
    // Two people taking turns, at one screen or by sending the file, in place of the evolving enemy.
    const [two, setTwo] = useState(false);
    const [names, setNames] = useState<[string, string]>(["", ""]);
    const [bothBuild, setBothBuild] = useState(true);
    const [stay, setStay] = useState(3);
    // Both building their own, the fleet chosen only sets the budget, so it is not pictured as anyone's.
    const pictured = !(two && bothBuild);
    // The enemy first chosen, shown alone as the screen opens, and again whether it is pictured changes.
    const shown = useEffectEvent(() => onEnemy(read(enemy), pictured));
    useEffect(() => shown(), [pictured]);
    const first = names[0].trim() || "Player 1";
    const second = names[1].trim() || "Player 2";
    // Told apart, since each player's ships are filed and their turns named by it.
    const players: [string, string] = [first, distinctNames(first, second) ? second : `${second} (2)`];
    // Each box's text, and what was put in it from the enemy's cost: a box still showing that follows the enemy.
    const [budget, setBudget] = useState<Record<keyof Budget, string>>({ metal: "", fuel: "", build: "" });
    const [followed, setFollowed] = useState<Record<keyof Budget, string>>({ metal: "", fuel: "", build: "" });
    const [costShown, setCostShown] = useState<Budget | null | undefined>(undefined);

    // The enemy's cost has changed: every box still following it, or blank, takes the new one.
    if (costShown !== enemyCost) {
        setCostShown(enemyCost);
        const nextBudget = { ...budget };
        const nextFollowed = { ...followed };
        for (const { key } of BUDGET_ROWS) {
            if (budget[key].trim() !== "" && budget[key] !== followed[key]) continue;
            nextBudget[key] = shownCost(enemyCost, key);
            nextFollowed[key] = nextBudget[key];
        }
        setBudget(nextBudget);
        setFollowed(nextFollowed);
    }

    const settings = readSettings(texts);
    const enemyPreset = enemyPresetOf(enemy, settings);
    const battlefield = battlefieldOf(settings);
    // Two players care most about who is playing whom.
    const suggested = two ? `${players[0]} vs ${players[1]}` : suggestedName(enemy, settings);
    // The enemy keeps every ship it starts with, past the limit (`enemyLimits`); the player is held to it.
    const enemyFleet = read(enemy);
    const enemyShips = enemyFleet === null ? 0 : fleetHulls(enemyFleet).length;
    const shipCount = (n: number): string => `${n} ship${n === 1 ? "" : "s"}`;

    const keep = (next: Record<string, string>): void => {
        setTexts(next);
        try {
            storage.setItem(SETTINGS_KEY, JSON.stringify(readSettings(next)));
        } catch {
            // Storage full or refused: they last as long as the page.
        }
    };
    const keepTech = (next: ShipModuleKind[]): void => {
        setTech(next);
        try {
            storage.setItem(TECH_KEY, JSON.stringify(next));
        } catch {
            // Storage full or refused: they last as long as the page.
        }
    };
    const toggleTech = (kind: ShipModuleKind, on: boolean): void => keepTech(toggled(tech, kind, on));
    const matchEnemy = (): void => {
        const all = { metal: shownCost(enemyCost, "metal"), fuel: shownCost(enemyCost, "fuel"), build: shownCost(enemyCost, "build") };
        setBudget(all);
        setFollowed(all);
    };
    /** The budget the boxes say: one left as the enemy's cost is that cost exactly, and one blank or unreadable too. */
    const readBudget = (cost: Budget): Budget => {
        const out = { ...cost };
        for (const { key } of BUDGET_ROWS) {
            const raw = budget[key].trim();
            const n = raw === "" ? NaN : Number(raw);
            if (raw !== followed[key] && Number.isFinite(n)) out[key] = Math.max(0, n) * UNITS[key];
        }
        return out;
    };
    const shownBudget = enemyCost === null ? null : readBudget(enemyCost);

    const card = (key: string, title: string, groups: readonly string[], note: string, open = true) => (
        <details open={open} data-key={key}>
            <summary>
                <h2>{title}</h2>
            </summary>
            {groups.map((group) => (
                <SettingFields
                    key={group}
                    fields={SETUP_FIELDS}
                    group={group}
                    values={texts}
                    onChange={(field, text) => keep({ ...texts, [field]: text })}
                />
            ))}
            <p>{note}</p>
        </details>
    );

    return (
        <Screen id="setupScreen">
            <h1>New skirmish</h1>
            <Intro>
                {two
                    ? "Pick a battlefield and a budget, then take turns: each player builds a fleet within the budget that beats the other's."
                    : "Pick an enemy and a battlefield, then build a fleet within the budget that beats it. Win, and the enemy evolves to beat you back."}
            </Intro>
            <Field title="Play against the evolving enemy, or against another person, taking turns">
                Players
                <select id="players" value={two ? "two" : "one"} onChange={(event) => setTwo(event.target.value === "two")}>
                    <option value="one">One, against the evolving enemy</option>
                    <option value="two">Two, taking turns</option>
                </select>
            </Field>
            {two && (
                <>
                    {([0, 1] as const).map((i) => (
                        <Field key={i} title={i === 0 ? "Who builds a fleet first" : "Who flies the enemy's fleet first, and answers"}>
                            {`Player ${i + 1}`}
                            <input
                                id={`playerName${i + 1}`}
                                type="text"
                                placeholder={`Player ${i + 1}`}
                                value={names[i]}
                                onChange={(event) => setNames(i === 0 ? [event.target.value, names[1]] : [names[0], event.target.value])}
                            />
                        </Field>
                    ))}
                    <Field title="Whether both build their own fleets, or the second player opens with the fleet picked below">
                        Opening fleets
                        <select
                            id="opening"
                            value={bothBuild ? "both" : "enemy"}
                            onChange={(event) => setBothBuild(event.target.value === "both")}
                        >
                            <option value="both">Both build their own</option>
                            <option value="enemy">{`${players[1]} flies the fleet below`}</option>
                        </select>
                    </Field>
                    <Field title="How many rounds are fought in each place before its winner picks where the next is fought">
                        Rounds in each place
                        <select id="stay" value={stay} onChange={(event) => setStay(Number(event.target.value))}>
                            {[1, 3, 5].map((n) => (
                                <option key={n} value={n}>
                                    {n}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Hint id="playersHint">
                        {bothBuild
                            ? `${players[0]} builds an opening fleet, then ${players[1]} builds one to beat it without seeing it until round 1; the fleet below only sets the budget.`
                            : `${players[0]} builds a fleet to beat ${players[1]}'s opening fleet, the one below.`}{" "}
                        Win a round and the turn passes: the other must build a fleet that beats the winner's.{" "}
                        {stay === 1
                            ? "Each round's winner picks where the next is fought."
                            : `Each place is fought in for ${stay} rounds, so both of you attack in it; the winner of the last picks the next.`}{" "}
                        Play at one screen, or export the skirmish and send the file.
                    </Hint>
                </>
            )}
            <Field>
                {two ? (bothBuild ? "Budget of" : `${players[1]}'s opening fleet`) : "Enemy"}
                <select
                    id="enemyPreset"
                    value={enemyPreset?.name ?? ""}
                    onChange={(event) => {
                        const preset = ENEMY_PRESETS.find((p) => p.name === event.target.value);
                        if (preset === undefined) return;
                        setEnemy(preset.enemy);
                        onEnemy(read(preset.enemy), pictured);
                        keep(settingsTexts(withEnemyPreset(settings, preset)));
                        if (preset.tech !== undefined) keepTech([...preset.tech]);
                        // Blank boxes follow the enemy's cost as it comes in.
                        setBudget({ metal: "", fuel: "", build: "" });
                        setFollowed({ metal: "", fuel: "", build: "" });
                    }}
                >
                    {enemyPreset === undefined && <option value="">Custom</option>}
                    {ENEMY_PRESETS.map((preset) => (
                        <option key={preset.name} value={preset.name}>
                            {preset.name}
                        </option>
                    ))}
                </select>
            </Field>
            <Hint id="enemyHint">
                {two && bothBuild
                    ? `What ${nameOf(enemy)} costs, ${shipCount(settings.maxShips)} a side at most`
                    : (enemyPreset?.hint ??
                      (enemyShips > settings.maxShips
                          ? `Against ${nameOf(enemy)}, which keeps its ${shipCount(enemyShips)}; you may field ${settings.maxShips}`
                          : `Against ${nameOf(enemy)}, ${shipCount(settings.maxShips)} a side at most`))}
            </Hint>
            <Field>
                Battlefield
                <select
                    id="battlefieldPreset"
                    value={battlefield?.name ?? ""}
                    onChange={(event) => {
                        const preset = BATTLEFIELD_PRESETS.find((p) => p.name === event.target.value);
                        if (preset !== undefined) keep(settingsTexts(withBattlefield(settings, preset)));
                    }}
                >
                    {battlefield === undefined && <option value="">Custom</option>}
                    {BATTLEFIELD_PRESETS.map((preset) => (
                        <option key={preset.name} value={preset.name}>
                            {preset.name}
                        </option>
                    ))}
                </select>
            </Field>
            <Hint id="battlefieldHint">{battlefield?.hint ?? "Your own settings, under Advanced settings below"}</Hint>
            <Field title="What the skirmish is called, which its exported files are named for">
                Name
                <input
                    id="skirmishNameNew"
                    type="text"
                    placeholder={suggested}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                />
            </Field>
            <Start>
                <Button
                    id="start"
                    variant="primary"
                    onClick={() =>
                        onStart(
                            enemy,
                            EMPTY,
                            settings,
                            readBudget,
                            name.trim() === "" ? suggested : name,
                            tech,
                            two ? players : undefined,
                            two && bothBuild,
                            stay,
                        )
                    }
                >
                    {two ? `Start: ${players[0]} builds a fleet` : "Start: build your fleet"}
                </Button>
                <p id="startNote">
                    Next, {two ? `${players[0]} builds a fleet` : "build your fleet"} in the fleet editor
                    {shownBudget === null
                        ? "."
                        : ` within a budget of ${kg(shownBudget.metal)} metal, ${kg(shownBudget.fuel)} fuel and ${minutes(shownBudget.build)} of build time.`}{" "}
                    {two && bothBuild
                        ? ""
                        : `${two ? `${players[1]}'s opening fleet` : "The enemy"}, ${nameOf(enemy)}, is shown on the right.`}
                </p>
            </Start>
            <p>
                <Quiet
                    id="importSkirmish"
                    type="button"
                    onClick={onImport}
                    title="Load a skirmish file: its settings, and the skirmish and matches it holds"
                >
                    Load a saved skirmish…
                </Quiet>
            </p>
            <Section id="advanced" data-key="customise">
                <summary>
                    <h2>Customise</h2>
                </summary>
                <p>Any enemy from your library, and a budget of your own.</p>
                <h2>Enemy fleet</h2>
                <FleetChoices
                    id="enemy"
                    label="Enemy fleet"
                    ships={ships}
                    fleets={fleets}
                    value={enemy}
                    onChange={(value) => {
                        setEnemy(value);
                        onEnemy(read(value), pictured);
                    }}
                />
                <Figures id="enemyBill">
                    {enemyCost !== null && (
                        <tbody>
                            <tr>
                                <th>metal</th>
                                <td>{kg(enemyCost.metal)}</td>
                            </tr>
                            <tr>
                                <th>fuel</th>
                                <td>{kg(enemyCost.fuel)}</td>
                            </tr>
                            <tr>
                                <th>build time</th>
                                <td>{minutes(enemyCost.build)}</td>
                            </tr>
                        </tbody>
                    )}
                </Figures>
                <h2>Your budget</h2>
                {BUDGET_ROWS.map(({ key, label, title }) => (
                    <Field key={key} title={title}>
                        {label}
                        <input
                            id={`${key}Budget`}
                            type="number"
                            min={0}
                            step="any"
                            value={budget[key]}
                            onChange={(event) => setBudget({ ...budget, [key]: event.target.value })}
                            onBlur={clampOnBlur((value) => setBudget({ ...budget, [key]: value }))}
                        />
                    </Field>
                ))}
                <Buttons>
                    <Button id="matchEnemy" title="Set the budget to what the enemy cost" onClick={matchEnemy}>
                        Match the enemy
                    </Button>
                </Buttons>
                <SettingFields
                    fields={SETUP_FIELDS}
                    group="limits"
                    values={texts}
                    onChange={(field, text) => keep({ ...texts, [field]: text })}
                />
                <Tick title="Offer the game's own ships beside yours when adding a ship to your fleet. Those you cannot field yet are shown locked, with why.">
                    <input
                        id="stockShips"
                        type="checkbox"
                        checked={texts[STOCK_SHIPS] === "on"}
                        onChange={(event) => keep({ ...texts, [STOCK_SHIPS]: event.target.checked ? "on" : "" })}
                    />
                    Stock ships
                </Tick>
                <p>Without them, you build your fleet from ships of your own.</p>
            </Section>
            <Section id="evolutionSettings" data-key="evolution">
                <summary>
                    <h2>Advanced settings</h2>
                </summary>
                <p>
                    How the rounds are fought and how the enemy is bred, which the battlefield sets. They are kept with the skirmish, so one
                    already going is played out under those it started with.
                </p>
                <Cards>
                    <details open data-key="tech" id="startingTech">
                        <summary>
                            <h2>Starting modules</h2>
                        </summary>
                        <p>
                            The modules you can build with from the start. The rest are unlocked by cards, each once you have the modules it
                            needs. The enemy starts with what its fleet is built of, and has whatever you unlock.
                        </p>
                        <TechList>
                            {ALL_TECH.map((kind) => (
                                <label key={kind}>
                                    <input
                                        type="checkbox"
                                        data-tech={kind}
                                        checked={tech.includes(kind)}
                                        disabled={kind === "core"}
                                        title={kind === "core" ? "Every ship needs a core" : undefined}
                                        onChange={(event) => toggleTech(kind, event.target.checked)}
                                    />
                                    {KIND_NAMES[kind]}
                                </label>
                            ))}
                        </TechList>
                    </details>
                    {card(
                        "round",
                        "The round",
                        ["round"],
                        "How a round is set out, and when a battle is over. A draw is a loss for you. A ± draws each round's figure afresh, the same for every try of it, so neither side can count on one opening.",
                    )}
                    {card(
                        "asteroids",
                        "Asteroids",
                        ["map"],
                        "What each round is fought among, drawn afresh for it from its seed: the same for every try of it, and where the enemy is bred to answer it. A ± draws each round's figure from the range. No majors and no minors is none.",
                        false,
                    )}
                    {card(
                        "answer",
                        "The enemy's answer",
                        ["answer"],
                        "Win a round and the enemy is bred against your fleet until one of its mutants beats it, on the next round's seed, a new one, and the others.",
                    )}
                    {card(
                        "shipMutations",
                        "Ship mutations",
                        ["build", "kinds"],
                        "How often each sort of number in a ship's build changes, against each other and the doctrine weights; and the relative odds of each kind, when a module is added or refitted into something else. Hover one for what it is.",
                    )}
                    {card(
                        "fleetMutations",
                        "Fleet mutations",
                        ["fleet"],
                        "Relative odds of each change to the enemy fleet; hover one for what it does.",
                    )}
                    {card(
                        "doctrineMutations",
                        "Doctrine mutations",
                        ["doctrine"],
                        "How often each part of a ship's doctrine changes, against a number in its build at 1.",
                    )}
                </Cards>
            </Section>
        </Screen>
    );
}
