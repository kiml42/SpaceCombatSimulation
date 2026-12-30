import { styled } from "@linaria/react";
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Arcs } from "~/render/canvas2d";
import { parseBlueprint, parseFleet, serialiseBlueprint, serialiseFleet, type Blueprint, type Fleet } from "~/sim/index";
import { BUILDER_LIGHT, DEFAULT_LIGHT, type Light } from "~/render/light";
import { LIGHTS } from "~/scenarios/lights";
import {
    drawIconScene,
    gunTraverse,
    icoOf,
    iconOf,
    iconRendererStarted,
    pngOf,
    type IconArrowhead,
    type IconBackground,
    type IconFrame,
    type IconScene,
    type IconSide,
} from "~/host/iconPicture";
import { BackToMenu } from "~/features/menu/BackToMenu";
import { useLibrary } from "~/features/storage/useLibrary";
import { kindName } from "~/editor/doctrine";
import { compileBlueprint } from "~/sim/index";
import { useStorage } from "~/features/storage/StorageContext";
import { Button } from "~/ui/buttons/Button";
import { SliderField } from "~/ui/fields/SliderField";
import { iconSettings, iconSettingsFile, keepIcon, keptIcon, parseIconSettings, type KeptIcon } from "./keptIcon";
import defaultSettings from "./icon.json";

/** A light's name as a player reads it: `redDwarf` as "Red dwarf". */
function lightName(key: string): string {
    const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

const LIGHT_CHOICES: readonly (readonly [string, Light])[] = [
    ["builder", BUILDER_LIGHT],
    ["battle default", DEFAULT_LIGHT],
    ...Object.entries(LIGHTS),
];
const SIDES: readonly (readonly [IconSide, string])[] = [
    ["own", "Its own livery"],
    ["0", "Blue"],
    ["1", "Red"],
    ["2", "Green"],
    ["3", "Magenta"],
    ["grey", "Grey"],
];
const ARROWHEADS: readonly (readonly [IconArrowhead, string])[] = [
    ["off", "Off"],
    ["faded", "As in battle"],
    ["solid", "Solid"],
];
const ARCS: readonly (readonly [Arcs, string])[] = [
    ["none", "Off"],
    ["firing", "Firing"],
    ["trigger", "Trigger"],
];
const BACKGROUNDS: readonly (readonly [IconBackground, string])[] = [
    ["none", "None"],
    ["square", "Square"],
    ["rounded", "Rounded square"],
    ["circle", "Circle"],
];
const DETAILS = [32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024];
/** The sizes shown and offered, px: a browser tab's, a bookmark's, a phone's home screen's and an app's. */
const SIZES = [16, 32, 48, 64, 128, 180, 192, 512];
/** What a favicon.ico holds. */
const ICO_SIZES = [16, 32, 48];
/** How big the large preview is shown, CSS px. */
const PREVIEW_PX = 256;

/** What the page falls back on for any setting icon.json leaves out. */
const FALLBACK: KeptIcon = {
    entrant: "",
    embedded: "",
    facing: 0,
    side: "0",
    pushAngle: 0,
    push: 0,
    turn: 0,
    guns: [],
    fired: [],
    light: "builder",
    detail: 256,
    grid: false,
    arrowhead: "off",
    names: false,
    ring: false,
    arcs: "none",
    padding: 0.04,
    offsetX: 0,
    offsetY: 0,
    outline: 0.03,
    outlineColour: "#000000",
    background: "none",
    backgroundColour: "#0b0f16",
    backgroundSize: 1,
    saturation: 1,
    contrast: 1,
};

/** The settings the page starts from and resets to, as icon.json says: `pnpm icon` draws them. */
const DEFAULTS: KeptIcon = iconSettings(defaultSettings, FALLBACK);

const Main = styled.main`
    display: flex;
    min-height: 0;

    /* Too narrow for the settings beside the pictures: the pictures go under them. */
    @media (width <= 800px) {
        flex-direction: column;
        overflow: auto;
    }
`;

const Settings = styled.form`
    flex: 0 0 22rem;
    overflow: auto;
    padding: 0.6rem 0.9rem;
    border-right: 1px solid var(--colour-border);

    @media (width <= 800px) {
        flex: none;
        overflow: visible;
        border-right: none;
        border-bottom: 1px solid var(--colour-border);
    }

    h2 {
        margin: 1rem 0 0.2rem;
        color: var(--colour-heading);
        font-size: inherit;
    }

    h2:first-child {
        margin-top: 0;
    }
`;

const Row = styled.label`
    display: flex;
    gap: 0.4rem;
    align-items: center;
    margin-top: 0.3rem;
    color: var(--colour-muted);

    > span {
        flex: 0 0 6.5rem;
    }

    > select {
        flex: 1;
        min-width: 0;
    }
`;

const Previews = styled.div`
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
    padding: 1rem;
    overflow: auto;

    @media (width <= 800px) {
        flex: none;
        overflow: visible;
    }
`;

/** Icons shown on a light and a dark strip, as tab bars come in both. */
const Strip = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    align-items: flex-end;
    padding: 0.8rem;
    border-radius: 6px;

    &[data-light="true"] {
        background: #e8ebef;
        color: #333;
    }

    &[data-light="false"] {
        background: #202733;
    }

    figure {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        align-items: center;
        margin: 0;
    }
`;

const Large = styled.canvas`
    width: ${PREVIEW_PX}px;
    height: ${PREVIEW_PX}px;
    background: repeating-conic-gradient(#2a3140 0 25%, #1c222c 0 50%) 0 0 / 16px 16px;
`;

/** The large picture, which the ship is dragged about in. */
const Drag = styled.div`
    align-self: flex-start;
    cursor: grab;
    touch-action: none;

    &:active {
        cursor: grabbing;
    }
`;

/** An offset held to the sliders' range. */
function within(offset: number): number {
    return Math.min(0.5, Math.max(-0.5, offset));
}

/** The guns' sliders, folded away until asked for: a ship may have many. */
const Guns = styled.details`
    margin-top: 0.3rem;

    summary {
        color: var(--colour-muted);
        cursor: pointer;
    }
`;

const Actions = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
`;

/** `icon` copied onto a canvas of its own, shown `shownPx` across. */
function Shown({
    icon,
    shownPx,
    as: As = "canvas",
    label,
}: {
    icon: HTMLCanvasElement | undefined;
    shownPx: number;
    as?: "canvas" | typeof Large;
    label?: string;
}) {
    // Blown up, each pixel is shown as a square rather than smoothed.
    const pixelated = icon !== undefined && shownPx > icon.width;
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const into = canvas.current;
        if (into === null || icon === undefined) return;
        into.width = icon.width;
        into.height = icon.height;
        const ctx = into.getContext("2d")!;
        ctx.clearRect(0, 0, icon.width, icon.height);
        ctx.drawImage(icon, 0, 0);
    }, [icon]);
    return (
        <As ref={canvas} aria-label={label} style={{ width: shownPx, height: shownPx, imageRendering: pixelated ? "pixelated" : "auto" }} />
    );
}

function Choice<T extends string>({
    label,
    value,
    choices,
    onChange,
}: {
    label: string;
    value: T;
    choices: readonly (readonly [T, string])[];
    onChange(value: T): void;
}) {
    return (
        <Row>
            <span>{label}</span>
            <select value={value} onChange={(event) => onChange(event.target.value as T)}>
                {choices.map(([each, name]) => (
                    <option key={each} value={each}>
                        {name}
                    </option>
                ))}
            </select>
        </Row>
    );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange(value: boolean): void }) {
    return (
        <Row>
            <span>{label}</span>
            <input type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} />
        </Row>
    );
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
    return (
        <Row>
            <span>{label}</span>
            <input type="color" value={value} onChange={(event) => onChange(event.target.value)} />
        </Row>
    );
}

function save(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
}

/**
 * A design or fleet drawn by the battle's renderer, made into an icon to
 * download: which one, which way it faces, what of the battle's markers is
 * drawn over it, and an outline and background to make it read when small.
 */
export function IconPage() {
    const storage = useStorage();
    const { ships, fleets } = useLibrary();
    const [settings, setSettings] = useState(() => keptIcon(storage, DEFAULTS));
    const set = <K extends keyof KeptIcon>(key: K, value: KeptIcon[K]): void => setSettings((was) => ({ ...was, [key]: value }));
    useEffect(() => keepIcon(storage, settings), [storage, settings]);

    const shipList = useMemo(() => ships.list(), [ships]);
    const fleetList = useMemo(() => fleets.list(), [fleets]);
    // What was kept, if it can still be opened; the first design if not.
    const [entrantKey, entrant] = useMemo(() => {
        const open = (choice: string): Blueprint | Fleet | null => {
            const [kind, ...rest] = choice.split(":");
            const key = rest.join(":");
            if (kind === "file") {
                try {
                    const value: unknown = JSON.parse(settings.embedded);
                    return key === "fleet" ? parseFleet(value) : parseBlueprint(value);
                } catch {
                    return null;
                }
            }
            return kind === "fleet" ? fleets.load(key) : kind === "ship" ? ships.load(key) : null;
        };
        const kept = open(settings.entrant);
        if (kept !== null) return [settings.entrant, kept] as const;
        const first = `ship:${shipList[0]?.key ?? ""}`;
        return [first, open(first)] as const;
    }, [settings.entrant, settings.embedded, ships, fleets, shipList]);

    /** The design whose guns are listed: a fleet's guns are left at rest, as their designs differ. */
    const design = useMemo(() => (entrant === null || "designs" in entrant ? null : compileBlueprint(entrant)), [entrant]);

    /** What a settings file carries of what is drawn: nothing where it is stock, as its key names it. */
    const whole = (): { design: unknown } | { fleet: unknown } | null => {
        if (entrant === null) return null;
        const [kind, ...rest] = entrantKey.split(":");
        const key = rest.join(":");
        const list = kind === "fleet" ? fleetList : shipList;
        if (kind !== "file" && list.find((each) => each.key === key)?.stock === true) return null;
        return "designs" in entrant ? { fleet: serialiseFleet(entrant) } : { design: serialiseBlueprint(entrant) };
    };

    /** Where the pointer was last, while the ship is being dragged in the large picture. */
    const dragFrom = useRef<{ x: number; y: number } | null>(null);
    const loadFrom = useRef<HTMLInputElement>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [started, setStarted] = useState(false);
    useEffect(() => void iconRendererStarted().then(setStarted), []);

    // Drawn a step behind the controls, so a slider being dragged moves at once and the icon catches up.
    const drawing = useDeferredValue(settings);
    const light = LIGHT_CHOICES.find(([name]) => name === drawing.light)?.[1] ?? BUILDER_LIGHT;
    const scene: IconScene = {
        facing: drawing.facing,
        side: drawing.side as IconSide,
        pushAngle: drawing.pushAngle,
        push: drawing.push,
        turn: drawing.turn,
        guns: drawing.guns,
        fired: drawing.fired,
        light,
        detail: drawing.detail,
        grid: drawing.grid,
        arrowhead: drawing.arrowhead as IconArrowhead,
        names: drawing.names,
        ring: drawing.ring,
        arcs: drawing.arcs as Arcs,
    };
    const frame: IconFrame = {
        padding: drawing.padding,
        offsetX: drawing.offsetX,
        offsetY: drawing.offsetY,
        outline: drawing.outline,
        outlineColour: drawing.outlineColour,
        background: drawing.background as IconBackground,
        backgroundColour: drawing.backgroundColour,
        backgroundSize: drawing.backgroundSize,
        saturation: drawing.saturation,
        contrast: drawing.contrast,
    };
    const sceneKey = JSON.stringify(scene);
    const frameKey = JSON.stringify(frame);
    const drawn = useMemo(
        () => (started && entrant !== null ? drawIconScene(entrant, scene) : null),
        // The scene by value, as a new object is made every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [started, entrant, sceneKey],
    );
    const icons = useMemo(
        () => new Map(drawn === null ? [] : SIZES.map((size) => [size, iconOf(drawn, size, frame)] as const)),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [drawn, frameKey],
    );
    const name = (entrant?.name ?? "icon").toLowerCase().replace(/[^a-z0-9]+/g, "-");

    const strip = (light: boolean): ReactNode => (
        <Strip data-light={light}>
            {SIZES.filter((size) => size <= 64).map((size) => (
                <figure key={size}>
                    <Shown icon={icons.get(size)} shownPx={size} />
                    <figcaption>{size}</figcaption>
                </figure>
            ))}
            {/* The smallest two blown up, to see each pixel. */}
            {[16, 32].map((size) => (
                <figure key={`x${size}`}>
                    <Shown icon={icons.get(size)} shownPx={128} />
                    <figcaption>{size}, enlarged</figcaption>
                </figure>
            ))}
        </Strip>
    );

    return (
        <Main>
            <Settings onSubmit={(event) => event.preventDefault()} aria-label="Icon settings">
                <div>
                    <BackToMenu />
                </div>
                <h2>What is drawn</h2>
                <Row>
                    <span>Design or fleet</span>
                    <select
                        value={entrantKey}
                        onChange={(event) => setSettings((was) => ({ ...was, entrant: event.target.value, guns: [], fired: [] }))}
                    >
                        <optgroup label="Designs">
                            {shipList.map((each) => (
                                <option key={each.key} value={`ship:${each.key}`}>
                                    {each.name}
                                    {each.saved && each.stock ? " (saved)" : ""}
                                </option>
                            ))}
                        </optgroup>
                        {settings.entrant.startsWith("file:") && entrant !== null && (
                            <optgroup label="From a settings file">
                                <option value={settings.entrant}>{entrant.name}</option>
                            </optgroup>
                        )}
                        <optgroup label="Fleets">
                            {fleetList.map((each) => (
                                <option key={each.key} value={`fleet:${each.key}`}>
                                    {each.name}
                                </option>
                            ))}
                        </optgroup>
                    </select>
                </Row>
                <SliderField
                    id="icon-facing"
                    label="Facing"
                    title="Which way it points: 0° up, 90° right"
                    value={settings.facing}
                    min={-180}
                    max={180}
                    step={1}
                    unit="°"
                    wrap
                    onChange={(value) => set("facing", value)}
                />
                <Choice label="Colours" value={settings.side as IconSide} choices={SIDES} onChange={(value) => set("side", value)} />
                <SliderField
                    id="icon-push-angle"
                    label="Push towards"
                    title="Which way its engines push it: 0° ahead, 90° to its right, 180° astern"
                    value={settings.pushAngle}
                    min={-180}
                    max={180}
                    step={1}
                    unit="°"
                    onChange={(value) => set("pushAngle", value)}
                />
                <SliderField
                    id="icon-push"
                    label="Push"
                    title="How hard it pushes that way, as a share of the most its engines can"
                    value={Math.round(settings.push * 100)}
                    min={0}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(value) => set("push", value / 100)}
                />
                <SliderField
                    id="icon-turn"
                    label="Turn"
                    title="How hard it turns, as a share of the most its engines can: clockwise above 0, anticlockwise below"
                    value={Math.round(settings.turn * 100)}
                    min={-100}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(value) => set("turn", value / 100)}
                />
                {design !== null && design.turrets.length > 0 && (
                    <Guns>
                        <summary>
                            Guns ({design.turrets.length}
                            {settings.guns.some((gun) => gun !== null) ? ", pointed" : ", at rest"}
                            {settings.fired.some((since) => since !== null) ? ", firing" : ""})
                        </summary>
                        {design.turrets.map((turret, t) => {
                            const traverse = gunTraverse(design, t);
                            return (
                                <Fragment key={t}>
                                    <SliderField
                                        id={`icon-gun-${t}`}
                                        label={`${t + 1}: ${kindName(design.modules[turret.module]!.spec.kind)}`}
                                        title="Which way this gun points, degrees clockwise from the nose, as far round as its arc lets it turn"
                                        value={settings.guns[t] ?? traverse.rest}
                                        min={traverse.min}
                                        max={traverse.max}
                                        step={1}
                                        unit="°"
                                        onChange={(value) =>
                                            setSettings((was) => {
                                                const guns = [...was.guns];
                                                while (guns.length <= t) guns.push(null);
                                                guns[t] = value;
                                                return { ...was, guns };
                                            })
                                        }
                                    />
                                    <SliderField
                                        id={`icon-gun-${t}-fired`}
                                        label={`${t + 1}: fired`}
                                        title="How long ago this gun started firing, in milliseconds, and has kept firing since: its flashes, rounds in flight or beam drawn as they would be by now. 0 for not firing"
                                        value={Math.round((settings.fired[t] ?? 0) * 1000)}
                                        min={0}
                                        max={50}
                                        step={1}
                                        unit="ms"
                                        onChange={(value) =>
                                            setSettings((was) => {
                                                const fired = [...was.fired];
                                                while (fired.length <= t) fired.push(null);
                                                fired[t] = value > 0 ? value / 1000 : null;
                                                return { ...was, fired };
                                            })
                                        }
                                    />
                                </Fragment>
                            );
                        })}
                        <p>
                            <Button onClick={() => setSettings((was) => ({ ...was, guns: [], fired: [] }))}>All at rest, not firing</Button>
                        </p>
                    </Guns>
                )}
                <Choice
                    label="Light"
                    value={settings.light}
                    choices={LIGHT_CHOICES.map(([each]) => [each, lightName(each)] as const)}
                    onChange={(value) => set("light", value)}
                />
                <Choice
                    label="Drawn at"
                    value={String(settings.detail)}
                    choices={DETAILS.map(
                        (each) => [String(each), `${each} px: ${each <= 96 ? "bold" : each >= 512 ? "fine" : "as seen"}`] as const,
                    )}
                    onChange={(value) => set("detail", Number(value))}
                />

                <h2>Markers</h2>
                <Toggle label="Grid" value={settings.grid} onChange={(value) => set("grid", value)} />
                <Choice
                    label="Arrowhead"
                    value={settings.arrowhead as IconArrowhead}
                    choices={ARROWHEADS}
                    onChange={(value) => set("arrowhead", value)}
                />
                <Toggle label="Names" value={settings.names} onChange={(value) => set("names", value)} />
                <Toggle label="Selection ring" value={settings.ring} onChange={(value) => set("ring", value)} />
                <Choice label="Gun arcs" value={settings.arcs as Arcs} choices={ARCS} onChange={(value) => set("arcs", value)} />

                <h2>Icon</h2>
                <SliderField
                    id="icon-padding"
                    label="Padding"
                    title="Room left at each edge; below 0, zoomed in past them"
                    value={Math.round(settings.padding * 100)}
                    min={-50}
                    max={25}
                    step={1}
                    unit="%"
                    onChange={(value) => set("padding", value / 100)}
                />
                <SliderField
                    id="icon-offset-x"
                    label="Across"
                    title="How far it is moved right of the middle; drag it in the large picture to move it too"
                    value={Math.round(settings.offsetX * 1000) / 10}
                    min={-50}
                    max={50}
                    step={0.5}
                    unit="%"
                    onChange={(value) => set("offsetX", value / 100)}
                />
                <SliderField
                    id="icon-offset-y"
                    label="Down"
                    title="How far it is moved below the middle; drag it in the large picture to move it too"
                    value={Math.round(settings.offsetY * 1000) / 10}
                    min={-50}
                    max={50}
                    step={0.5}
                    unit="%"
                    onChange={(value) => set("offsetY", value / 100)}
                />
                <SliderField
                    id="icon-outline"
                    label="Outline"
                    title="How thick the outline round it is, as a share of the icon's size; never thinner than a pixel"
                    value={Math.round(settings.outline * 1000) / 10}
                    min={0}
                    max={10}
                    step={0.1}
                    unit="%"
                    onChange={(value) => set("outline", value / 100)}
                />
                <Colour label="Outline colour" value={settings.outlineColour} onChange={(value) => set("outlineColour", value)} />
                <Choice
                    label="Background"
                    value={settings.background as IconBackground}
                    choices={BACKGROUNDS}
                    onChange={(value) => set("background", value)}
                />
                <Colour label="Background colour" value={settings.backgroundColour} onChange={(value) => set("backgroundColour", value)} />
                <SliderField
                    id="icon-background-size"
                    label="Background size"
                    title="How far across the icon the background reaches, centred"
                    value={Math.round(settings.backgroundSize * 100)}
                    min={10}
                    max={100}
                    step={1}
                    unit="%"
                    onChange={(value) => set("backgroundSize", value / 100)}
                />
                <SliderField
                    id="icon-saturation"
                    label="Saturation"
                    title="How strong its colours are"
                    value={settings.saturation}
                    min={0}
                    max={3}
                    step={0.05}
                    unit="×"
                    onChange={(value) => set("saturation", value)}
                />
                <SliderField
                    id="icon-contrast"
                    label="Contrast"
                    title="How far its lights and darks are pushed apart"
                    value={settings.contrast}
                    min={0.5}
                    max={3}
                    step={0.05}
                    unit="×"
                    onChange={(value) => set("contrast", value)}
                />
                <p>
                    <Button onClick={() => setSettings(DEFAULTS)}>Reset to icon.json</Button>
                </p>
                <p>
                    <Button
                        onClick={() =>
                            save(
                                new Blob([iconSettingsFile({ ...settings, entrant: entrantKey }, whole())], { type: "application/json" }),
                                "icon.json",
                            )
                        }
                    >
                        Save settings
                    </Button>{" "}
                    <Button onClick={() => loadFrom.current?.click()}>Load settings</Button>
                    <input
                        ref={loadFrom}
                        type="file"
                        accept=".json,application/json"
                        hidden
                        aria-label="Settings file"
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (file === undefined) return;
                            void file.text().then((text) => {
                                const loaded = parseIconSettings(text, DEFAULTS);
                                if (loaded === null) setLoadError(`${file.name} is not a settings file`);
                                else {
                                    setLoadError(null);
                                    setSettings(loaded);
                                }
                            });
                        }}
                    />
                </p>
                {loadError !== null && <p role="alert">{loadError}</p>}
            </Settings>
            <Previews>
                {!started ? <p>Starting the renderer…</p> : drawn === null ? <p>Nothing to draw.</p> : null}
                <Drag
                    title="Drag to move it in the frame"
                    // For `pnpm icon`: whether the icon shown is drawn from the settings as they stand.
                    data-ready={started && drawn !== null && drawing === settings}
                    onPointerDown={(event) => {
                        event.currentTarget.setPointerCapture(event.pointerId);
                        dragFrom.current = { x: event.clientX, y: event.clientY };
                    }}
                    onPointerMove={(event) => {
                        const from = dragFrom.current;
                        if (from === null) return;
                        const dx = (event.clientX - from.x) / PREVIEW_PX;
                        const dy = (event.clientY - from.y) / PREVIEW_PX;
                        dragFrom.current = { x: event.clientX, y: event.clientY };
                        setSettings((was) => ({ ...was, offsetX: within(was.offsetX + dx), offsetY: within(was.offsetY + dy) }));
                    }}
                    onPointerUp={() => (dragFrom.current = null)}
                    onPointerCancel={() => (dragFrom.current = null)}
                >
                    <Shown icon={icons.get(512)} shownPx={PREVIEW_PX} as={Large} label="The icon, 512 px" />
                </Drag>
                <Actions>
                    <Button
                        disabled={drawn === null}
                        onClick={() => void icoOf(ICO_SIZES.map((size) => icons.get(size)!)).then((blob) => save(blob, `${name}.ico`))}
                    >
                        favicon.ico
                    </Button>
                    {SIZES.map((size) => (
                        <Button
                            key={size}
                            disabled={drawn === null}
                            onClick={() => void pngOf(icons.get(size)!).then((blob) => save(blob, `${name}-${size}.png`))}
                        >
                            {size} PNG
                        </Button>
                    ))}
                </Actions>
                {strip(false)}
                {strip(true)}
            </Previews>
        </Main>
    );
}
