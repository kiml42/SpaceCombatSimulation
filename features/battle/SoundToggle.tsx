import { useSampled } from "~/features/battle/useSampled";
import type { BattleView } from "~/host/battleView";
import { ToggleButton } from "~/ui/buttons/Button";

/** What the sound button says it does, by whether sound is on and a ship is picked to hear. */
export function soundTitle(on: boolean, picked: boolean): string {
    if (!on) return "Sound is off: turn it on to hear the picked ship's hull (M)";
    return picked ? "Sound is on: the picked ship's hull, as its core hears it (M)" : "Sound is on: pick a ship to hear it (M)";
}

/** Sound on or off, beside the speed, showing which: what M does, where it can be seen. */
export function SoundToggle({ view }: { readonly view: BattleView | null }) {
    const on = useSampled(() => (view?.look.sound === true ? 1 : 0)) === 1;
    const picked = useSampled(() => view?.picked.length ?? 0) > 0;
    return (
        <ToggleButton
            id="soundToggle"
            title={soundTitle(on, picked)}
            pressed={on}
            disabled={view === null}
            onPressedChange={(next) => view?.setLook({ sound: next })}
        >
            Sound
        </ToggleButton>
    );
}
