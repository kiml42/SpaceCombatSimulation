import { Button } from "~/ui/buttons/Button";
import { FullScreenIcon } from "~/ui/icons/FullScreenIcon";
import { canFullScreen, enterFullScreen, leaveFullScreen, useFullScreen } from "./fullScreen";

/** Fills the screen with the game, or stops; nothing where the browser cannot. */
export function FullScreenButton() {
    const full = useFullScreen();
    if (!canFullScreen()) return null;
    const label = full ? "Leave full screen" : "Full screen";
    return (
        <Button id="fullScreen" aria-label={label} title={label} onClick={() => (full ? leaveFullScreen() : void enterFullScreen())}>
            <FullScreenIcon leaving={full} />
        </Button>
    );
}
