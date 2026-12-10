import { styled } from "@linaria/react";
import { useState } from "react";
import type { BattleView, Look } from "~/host/battleView";
import { CLOSE_UP_SCALES, MOTION_KEY, type Arcs, type MotionParts } from "~/render/canvas2d";
import type { Paths } from "~/render/planning";

const Fields = styled.div`
    display: grid;
    gap: 0.4rem;

    label {
        display: flex;
        gap: 0.5rem;
        align-items: center;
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

/** A battle view's arcs, shot colours, fleet strips, close-ups and a selected ship's arrows, as its page's menu sets them. */
export function LookFields({ view }: { readonly view: BattleView }) {
    const [look, setLook] = useState<Look>(() => view.look);
    const change = (next: Partial<Look>): void => {
        view.setLook(next);
        setLook(view.look);
    };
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
                Close-ups of the selected ship and its target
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
                Shake the view for big blasts on the selected ship
            </label>
            <fieldset>
                <legend>A selected ship&apos;s arrows, shown apart from everything else</legend>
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
