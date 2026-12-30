import { styled } from "@linaria/react";
import { useEffect, useState } from "react";
import type { BattleView, Look } from "~/host/battleView";
import { CLOSE_UP_SCALES, MOTION_KEY, type Arcs, type MotionParts } from "~/render/canvas2d";
import { LOUDEST_PART, SOUND_PARTS, everySoundPart, type SoundParts } from "~/render/hearing";
import { SliderField } from "~/ui/fields/SliderField";
import type { Paths } from "~/render/planning";

const Fields = styled.div`
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.4rem;
    min-width: 0;

    label {
        display: flex;
        gap: 0.5rem;
        align-items: center;
    }

    /* A select otherwise keeps its longest option's width, past a phone's edge. */
    select {
        min-width: 5.5rem;
        max-width: 100%;
    }

    /* A fieldset is otherwise never narrower than what is in it, and a slider is wide in some browsers. */
    fieldset {
        min-inline-size: 0;
    }
`;

const ARCS: readonly (readonly [Arcs, string])[] = [
    ["none", "off"],
    ["firing", "where guns point"],
    ["trigger", "where guns fire"],
    ["threat", "where enemy guns reach"],
];

const PATHS: readonly (readonly [Paths, string])[] = [
    ["off", "none"],
    ["target", "against what each is fighting"],
    ["well", "against the nearest well"],
    ["world", "against the world"],
];

/** A battle view's arcs, shot colours, fleet strips, close-ups, a picked ship's arrows and sound, as its page's menu sets them. */
export function LookFields({ view }: { readonly view: BattleView }) {
    const [look, setLook] = useState<Look>(() => view.look);
    const change = (next: Partial<Look>): void => {
        view.setLook(next);
        setLook(view.look);
    };
    // The view's own keys change its look too, after this sees the key.
    useEffect(() => {
        const reread = (): void => void setTimeout(() => setLook(view.look));
        window.addEventListener("keydown", reread);
        return () => window.removeEventListener("keydown", reread);
    }, [view]);
    return (
        <Fields>
            <label>
                Arcs (Ctrl+A)
                <select id="lookArcs" value={look.arcs} onChange={(event) => change({ arcs: event.target.value as Arcs })}>
                    {ARCS.map(([value, label]) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                Picked ships&apos; paths, coasting (V)
                <select id="lookPaths" value={look.paths} onChange={(event) => change({ paths: event.target.value as Paths })}>
                    {PATHS.map(([value, label]) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                Close-ups of the picked ship and its target
                <select id="lookCloseUps" value={look.closeUps} onChange={(event) => change({ closeUps: Number(event.target.value) })}>
                    {CLOSE_UP_SCALES.map((scale) => (
                        <option key={scale} value={scale}>
                            {`${scale * 100}%`}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                <input
                    id="lookTeamShots"
                    type="checkbox"
                    checked={look.teamShots}
                    onChange={(event) => change({ teamShots: event.target.checked })}
                />
                Shots in their side&apos;s colours (C)
            </label>
            <label>
                <input
                    id="lookStrips"
                    type="checkbox"
                    checked={look.strips}
                    onChange={(event) => change({ strips: event.target.checked })}
                />
                Each side&apos;s ships down the edges (T)
            </label>
            <label>
                <input id="lookDrama" type="checkbox" checked={look.drama} onChange={(event) => change({ drama: event.target.checked })} />
                Shake the view for big blasts on the picked ship
            </label>
            <label>
                <input id="lookSound" type="checkbox" checked={look.sound} onChange={(event) => change({ sound: event.target.checked })} />
                Sound, as heard on the picked ship&apos;s hull (M)
            </label>
            {look.sound && (
                <fieldset>
                    <legend>
                        Sounds{" "}
                        <button
                            type="button"
                            title="Put every sound back at 100%"
                            onClick={() => change({ soundParts: everySoundPart(1) })}
                        >
                            all at 100%
                        </button>
                    </legend>
                    {SOUND_PARTS.map(({ part, label }) => (
                        <SliderField
                            key={part}
                            id={`lookSoundPart-${part}`}
                            label={label}
                            title={`How loud ${label.toLowerCase()} is heard, against the rest`}
                            value={Math.round(100 * look.soundParts[part])}
                            min={0}
                            max={100 * LOUDEST_PART}
                            step={5}
                            unit="%"
                            onChange={(percent) => change({ soundParts: { ...look.soundParts, [part]: percent / 100 } as SoundParts })}
                        />
                    ))}
                </fieldset>
            )}
            <fieldset>
                <legend>A picked ship&apos;s arrows, shown apart from everything else</legend>
                {MOTION_KEY.flatMap(({ part, label }) =>
                    part === undefined
                        ? []
                        : [
                              <label key={part}>
                                  <input
                                      id={`lookPart-${part}`}
                                      type="checkbox"
                                      checked={look.parts[part]}
                                      onChange={(event) =>
                                          change({ parts: { ...look.parts, [part]: event.target.checked } as MotionParts })
                                      }
                                  />
                                  {label}
                              </label>,
                          ],
                )}
            </fieldset>
        </Fields>
    );
}
