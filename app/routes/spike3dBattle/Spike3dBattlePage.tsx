import { styled } from "@linaria/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackToMenu } from "~/features/menu/BackToMenu";
import { useLibrary } from "~/features/storage/useLibrary";
import { compileBlueprint, type ShipDesign } from "~/sim/index";
import { DEFAULT_SETTINGS, type Settings } from "~/spike3d/battle3";
import { drawUp, SCENES, type SideShips } from "~/spike3d/scenes3";
import { Button, ToggleButton } from "~/ui/buttons/Button";
import { SliderField } from "~/ui/fields/SliderField";
import { ALL_AIDS, type Aids } from "./scene";
import { View, type Follow, type Picked, type Sample } from "./view";

/** SPIKE: a battle in full 3D, to find out by watching and playing whether it can be read and is any fun. Not part of the game. */

const Page = styled.main`
    display: flex;
    flex-direction: column;
    height: 100%;
`;

const Bar = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
    padding: 0.35rem 0.6rem;
    border-bottom: 1px solid var(--colour-border);

    > strong {
        color: var(--colour-warning);
    }

    > i {
        width: 0.6rem;
    }

    label {
        display: flex;
        gap: 0.3rem;
        align-items: center;
        color: var(--colour-muted);
    }

    input[type="number"] {
        width: 4.5rem;
    }

    select {
        width: 11rem;
    }
`;

const Body = styled.div`
    display: flex;
    flex: 1;
    min-height: 0;
`;

const Side = styled.div`
    flex: 0 0 19rem;
    overflow: auto;
    padding: 0.5rem 0.7rem;
    border-left: 1px solid var(--colour-border);

    h2 {
        margin: 0.8rem 0 0.3rem;
        color: var(--colour-heading);
        font-size: inherit;
    }

    h2:first-child {
        margin-top: 0;
    }

    p {
        margin: 0.25rem 0;
        color: var(--colour-muted);
    }
`;

const Screen = styled.div`
    position: relative;
    flex: 1;
    min-width: 0;
    overflow: hidden;
`;

const Row = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    align-items: center;
    margin: 0.25rem 0;

    select {
        flex: 1;
        min-width: 0;
    }

    input[type="number"] {
        width: 3.2rem;
    }
`;

const Figures = styled.table`
    width: 100%;
    border-spacing: 0;

    th {
        color: var(--colour-muted);
        font-weight: 400;
        text-align: left;
    }

    td {
        color: var(--colour-heading);
        text-align: right;
    }
`;

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
const AID_NAMES: readonly (readonly [keyof Aids, string, string])[] = [
    ["plane", "Plane", "1. A flat grid, and a line from each ship to it: whole above it, broken below"],
    ["rings", "Rings", "2. Rings on the plane round the picked ship, a kilometre apart"],
    ["sphere", "Sphere", "3. The furthest the picked ship and its target will hold from what they fight, all round"],
    ["trails", "Trails", "4. Where each ship has been"],
    ["labels", "Labels", "5. Names, distances from the picked ship, and how far above or below"],
    ["scanner", "Scanner", "6. A dial in the corner, each ship on a stalk up or down from it"],
];
const FOLLOWS: readonly (readonly [Follow, string, string])[] = [
    ["battle", "The fight", "Keep everything fighting in view"],
    ["ship", "Picked ship", "Go round the picked ship. Or double-click one"],
    ["chase", "Behind it", "Behind the picked ship, looking at what it fights"],
    ["free", "Stay put", "Leave the camera where it is"],
];
const RANGES: readonly (readonly [number | undefined, string])[] = [
    [undefined, "Its own"],
    [0.25, "Close"],
    [0.6, "Middling"],
    [1, "As far as its guns reach"],
];
const CUSTOM = "custom";

const say = (value: number, places = 0): string => value.toLocaleString("en-GB", { maximumFractionDigits: places });

type Sides = readonly [readonly SideShips[], readonly SideShips[]];

export function Spike3dBattlePage() {
    const { ships: library } = useLibrary();
    const offered = useMemo(() => {
        const out = new Map<string, { label: string; key: string }>();
        for (const entry of library.list())
            out.set(entry.key, { key: entry.key, label: entry.stock ? entry.name : `${entry.name} (yours)` });
        return [...out.values()];
    }, [library]);
    const host = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<View | null>(null);
    const [, redraw] = useState(0);
    const [scene, setScene] = useState("Small fleets");
    const [picks, setSides] = useState<Sides>(SCENES.find((s) => s.name === "Small fleets")!.sides);
    // The ready-made battles name stock ships, whatever the player has saved under the same name.
    const sides = useMemo(() => {
        const stock = new Map(
            library
                .list()
                .filter((entry) => entry.stock)
                .map((entry) => [entry.name, entry.key]),
        );
        return picks.map((side) => side.map((ships) => ({ ...ships, ship: stock.get(ships.ship) ?? ships.ship }))) as unknown as Sides;
    }, [library, picks]);
    const [apart, setApart] = useState(4500);
    const [seed, setSeed] = useState(1);
    const [plane, setPlane] = useState(false);
    const [beside, setBeside] = useState(false);
    const [vertical, setVertical] = useState(1);
    const [likeSideways, setLikeSideways] = useState(false);
    const [dodge, setDodge] = useState(true);
    const [round, setRound] = useState(0);
    const [samples, setSamples] = useState<Sample[]>([]);
    const [picked, setPicked] = useState<Picked | null>(null);

    useEffect(() => {
        const made: View = new View(host.current!, () => {
            setSamples(made.sample());
            setPicked(made.pickedShip());
            redraw((n) => n + 1);
        });
        setView(made);
        // For driving it from a script.
        Object.assign(window, { spike3dBattle: made });
        const timer = window.setInterval(() => {
            setSamples(made.sample());
            setPicked(made.pickedShip());
        }, 250);
        return () => {
            window.clearInterval(timer);
            made.dispose();
        };
    }, []);

    // Every change to what is fought, or how, starts it again but for the push up and down, which the slider changes as it goes.
    const push = useRef({ vertical, likeSideways });
    useEffect(() => {
        push.current = { vertical, likeSideways };
    }, [vertical, likeSideways]);
    useEffect(() => {
        if (view === null) return;
        const designs = new Map<string, ShipDesign>();
        const find = (key: string): ShipDesign => {
            let design = designs.get(key);
            if (design === undefined) {
                const blueprint = library.load(key);
                if (blueprint === null) throw new Error(`There is no ship called ${key}`);
                designs.set(key, (design = compileBlueprint(blueprint)));
            }
            return design;
        };
        const base: Settings = { ...DEFAULT_SETTINGS, ...push.current, seed, dodge };
        try {
            const entries = drawUp(sides, apart, seed, find);
            if (beside)
                view.start(
                    entries,
                    [
                        { ...base, plane: false },
                        { ...base, plane: true },
                    ],
                    ["In 3D", "The same, held to a plane"],
                );
            else view.start(entries, [{ ...base, plane }], [plane ? "Held to a plane" : "In 3D"]);
        } catch (error) {
            view.fail(error instanceof Error ? error.message : String(error));
        }
    }, [view, library, sides, apart, seed, plane, beside, dodge, round]);

    useEffect(() => {
        for (const battle of view?.battles ?? []) battle.setVertical(vertical, likeSideways);
    }, [view, vertical, likeSideways]);

    const again = (): void => setRound((n) => n + 1);
    const choose = (name: string): void => {
        setScene(name);
        const found = SCENES.find((s) => s.name === name);
        if (found === undefined) return;
        setSides(found.sides);
        setApart(found.apart);
    };
    const set = (team: number, at: number, to: SideShips | null): void => {
        setScene(CUSTOM);
        const next = sides.map((side, k) =>
            k !== team
                ? side
                : to === null
                  ? side.filter((_, i) => i !== at)
                  : at < side.length
                    ? side.map((s, i) => (i === at ? to : s))
                    : [...side, to],
        );
        setSides(next as unknown as Sides);
    };
    const pause = (): void => view?.setPaused(!view.paused);
    const aid = (key: keyof Aids): void => view?.setAids({ ...view.aids, [key]: !view.aids[key] });

    const keyed = (key: string): boolean => {
        if (view === null) return false;
        const n = Number(key);
        if (key === " ") pause();
        else if (n >= 1 && n <= AID_NAMES.length) aid(AID_NAMES[n - 1]![0]);
        else if (key === "r") again();
        else if (key === "n") setSeed((s) => s + 1);
        else if (key === "," || key === ".") {
            const at = SPEEDS.indexOf(view.speed) + (key === "." ? 1 : -1);
            view.setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, at))]!);
        } else if (key === "Tab") {
            const count = view.battles[0]?.ships.length ?? 0;
            for (let k = 1; k <= count; k++) {
                const id = (view.picked + k) % count;
                if (view.battles[0]!.ships[id]!.alive) {
                    view.pick(id);
                    break;
                }
            }
        } else return false;
        return true;
    };
    useEffect(() => {
        const onKey = (event: KeyboardEvent): void => {
            const target = event.target as HTMLElement;
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (target.closest("input:not([type=range]), select, textarea") !== null) return;
            // Space and Tab still work the button that has them.
            if (target.closest("button, a, input") !== null && (event.key === " " || event.key === "Tab")) return;
            if (keyed(event.key)) event.preventDefault();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    const aids = view?.aids ?? ALL_AIDS;
    return (
        <Page>
            <Bar>
                <BackToMenu />
                <strong title="A throwaway trial of fighting in 3D. Nothing here is part of the game, and nothing in the game is changed by it.">
                    SPIKE: 3D battle
                </strong>
                <label>
                    Battle
                    <select value={scene} onChange={(event) => choose(event.currentTarget.value)}>
                        {SCENES.map((s) => (
                            <option key={s.name} title={s.says}>
                                {s.name}
                            </option>
                        ))}
                        <option value={CUSTOM}>Your own</option>
                    </select>
                </label>
                <label>
                    Seed
                    <input
                        type="number"
                        value={seed}
                        step={1}
                        onChange={(event) => setSeed(Math.round(Number(event.currentTarget.value)) || 0)}
                    />
                </label>
                <Button onClick={again} title="R. The same battle again, from the start">
                    Restart
                </Button>
                <Button onClick={() => setSeed((s) => s + 1)} title="N. The same ships on another seed">
                    Next seed
                </Button>
                <i />
                <Button variant="primary" onClick={pause} title="Space">
                    {view?.paused === true ? "Play" : "Pause"}
                </Button>
                {SPEEDS.map((speed) => (
                    <ToggleButton
                        key={speed}
                        pressed={view?.speed === speed}
                        onPressedChange={() => view?.setSpeed(speed)}
                        title=", and . for slower and faster"
                    >
                        {speed}×
                    </ToggleButton>
                ))}
                <i />
                <ToggleButton
                    pressed={plane && !beside}
                    disabled={beside}
                    onPressedChange={setPlane}
                    title="The same battle with every ship held to a plane, as the game has it"
                >
                    Hold to a plane
                </ToggleButton>
                <ToggleButton pressed={beside} onPressedChange={setBeside} title="The same battle twice: in 3D, and held to a plane">
                    Side by side
                </ToggleButton>
            </Bar>
            <Body>
                <Screen ref={host} />
                <Side>
                    {view !== null && view.problem !== "" && <p role="alert">{view.problem}</p>}
                    <h2>Showing depth</h2>
                    <Row>
                        {AID_NAMES.map(([key, name, title]) => (
                            <ToggleButton key={key} pressed={aids[key]} onPressedChange={() => aid(key)} title={title}>
                                {name}
                            </ToggleButton>
                        ))}
                    </Row>
                    <h2>Camera</h2>
                    <Row>
                        {FOLLOWS.map(([follow, name, title]) => (
                            <ToggleButton
                                key={follow}
                                pressed={view?.follow === follow}
                                disabled={(follow === "ship" || follow === "chase") && picked === null}
                                onPressedChange={() => view?.setFollow(follow)}
                                title={title}
                            >
                                {name}
                            </ToggleButton>
                        ))}
                    </Row>
                    <h2>Push up and down</h2>
                    <SliderField
                        id="vertical"
                        label="Of its thrust"
                        title="How much of its thrust each engine also has up and down. Changes take effect at once"
                        value={Math.round(vertical * 100)}
                        min={0}
                        max={100}
                        step={5}
                        unit="%"
                        onChange={(value) => {
                            setLikeSideways(false);
                            setVertical(value / 100);
                        }}
                    />
                    <Row>
                        <ToggleButton
                            pressed={likeSideways}
                            onPressedChange={setLikeSideways}
                            title="Give each ship just as much push up and down as it has sideways, whatever the slider says"
                        >
                            Same as sideways
                        </ToggleButton>
                        <ToggleButton pressed={dodge} onPressedChange={setDodge} title="Whether ships dodge. Starts the battle again">
                            Dodging
                        </ToggleButton>
                    </Row>
                    <h2>{picked === null ? "No ship picked" : picked.name}</h2>
                    {picked === null ? (
                        <p>Click a ship to pick it. Then right-click an enemy to attack it, or a friend to guard it.</p>
                    ) : (
                        <>
                            <p>
                                {picked.doing}
                                {picked.range > 0 && picked.alive ? `, ${say(picked.range)} m away` : ""}
                            </p>
                            <Figures>
                                <tbody>
                                    <tr>
                                        <th>Holds at</th>
                                        <td>
                                            {say(picked.band[0])}–{say(picked.band[1])} m
                                        </td>
                                    </tr>
                                    <tr>
                                        <th>Speed</th>
                                        <td>{say(picked.speed)} m/s</td>
                                    </tr>
                                    <tr>
                                        <th>Can push sideways</th>
                                        <td>{say(picked.sideways, 1)} m/s²</td>
                                    </tr>
                                    <tr>
                                        <th>Can push up</th>
                                        <td>{say(picked.up, 1)} m/s²</td>
                                    </tr>
                                    <tr>
                                        <th>Intact</th>
                                        <td>{say(picked.whole * 100)}%</td>
                                    </tr>
                                </tbody>
                            </Figures>
                            <p>Fight from:</p>
                            <Row>
                                {RANGES.map(([hold, name]) => (
                                    <ToggleButton key={name} pressed={picked.hold === hold} onPressedChange={() => view?.hold(hold)}>
                                        {name}
                                    </ToggleButton>
                                ))}
                            </Row>
                            <Button onClick={() => view?.order(-1)} title="Forget its order, and fight as it likes">
                                Fight freely
                            </Button>
                        </>
                    )}
                    <h2>So far</h2>
                    <Figures>
                        <tbody>
                            {beside && (
                                <tr>
                                    <th />
                                    <td>3D</td>
                                    <td>Plane</td>
                                </tr>
                            )}
                            <Line name="Time" samples={samples} of={(s) => `${say(s.time)} s`} />
                            <Line name="Blue fighting" samples={samples} of={(s) => `${s.sides[0]!.fighting} of ${s.sides[0]!.of}`} />
                            <Line name="Red fighting" samples={samples} of={(s) => `${s.sides[1]!.fighting} of ${s.sides[1]!.of}`} />
                            <Line
                                name="Rounds that hit"
                                samples={samples}
                                of={(s) => (s.shots > 0 ? `${say((100 * s.hits) / s.shots)}%` : "–")}
                            />
                            <Line name="Damage done from" samples={samples} of={(s) => (s.range > 0 ? `${say(s.range)} m` : "–")} />
                            <Line name="Shots held for a friend" samples={samples} of={(s) => say(s.held)} />
                            <Line name="Collisions" samples={samples} of={(s) => say(s.bumps)} />
                            <Line
                                name="Won by"
                                samples={samples}
                                of={(s) => (s.winner === null ? "–" : s.winner < 0 ? "neither" : s.winner === 0 ? "Blue" : "Red")}
                            />
                            <Line name="Time per step" samples={samples} of={(s) => `${say(s.stepMs, 2)} ms`} />
                        </tbody>
                    </Figures>
                    <h2>Ships</h2>
                    {sides.map((side, team) => (
                        <div key={team}>
                            <p>{team === 0 ? "Blue" : "Red"}</p>
                            {side.map((ships, k) => (
                                <Row key={k}>
                                    <select
                                        aria-label={`${team === 0 ? "Blue" : "Red"} ship ${k + 1}`}
                                        value={ships.ship}
                                        onChange={(event) => set(team, k, { ...ships, ship: event.currentTarget.value })}
                                    >
                                        {!offered.some((o) => o.key === ships.ship) && <option>{ships.ship}</option>}
                                        {offered.map((o) => (
                                            <option key={o.key} value={o.key}>
                                                {o.label}
                                            </option>
                                        ))}
                                    </select>
                                    <input
                                        type="number"
                                        aria-label="How many"
                                        min={1}
                                        max={20}
                                        value={ships.count}
                                        onChange={(event) =>
                                            set(team, k, {
                                                ...ships,
                                                count: Math.max(1, Math.min(20, Math.round(Number(event.currentTarget.value)) || 1)),
                                            })
                                        }
                                    />
                                    <Button
                                        variant="icon"
                                        aria-label="Take off"
                                        disabled={side.length < 2}
                                        onClick={() => set(team, k, null)}
                                    >
                                        ✕
                                    </Button>
                                </Row>
                            ))}
                            <Button onClick={() => set(team, side.length, { ship: side[side.length - 1]!.ship, count: 1 })}>Add</Button>
                        </div>
                    ))}
                    <SliderField
                        id="apart"
                        label="Start apart"
                        title="How far apart the sides start"
                        value={apart}
                        min={1000}
                        max={12000}
                        step={500}
                        unit="m"
                        onChange={setApart}
                    />
                    <h2>Keys and mouse</h2>
                    <p>
                        Drag to go round, shift- or right-drag to slide, wheel to zoom. Click picks, double-click follows, right-click
                        orders.
                    </p>
                    <p>
                        Space pauses, comma and full stop change speed, R restarts, N is the next seed, Tab is the next ship, 1–6 are the
                        ways of showing depth.
                    </p>
                </Side>
            </Body>
        </Page>
    );
}

function Line({
    name,
    samples,
    of,
}: {
    readonly name: string;
    readonly samples: readonly Sample[];
    readonly of: (sample: Sample) => string;
}) {
    return (
        <tr>
            <th>{name}</th>
            {samples.map((sample, k) => (
                <td key={k}>{of(sample)}</td>
            ))}
        </tr>
    );
}
