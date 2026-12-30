import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Button } from "~/ui/buttons/Button";

/** Whether this page was opened from the Library, as its link says on arriving; kept after the address is tidied. */
export function useFromLibrary(): boolean {
    const [search] = useSearchParams();
    const [from] = useState(() => search.get("from") === "library" || search.has("libraryShip") || search.has("libraryFleet"));
    return from;
}

/** The way back to the Library, for a page it opened; `leave` asks first where there is work unsaved. */
export function BackToLibrary({ leave }: { readonly leave?: (then: () => void) => void }) {
    const navigate = useNavigate();
    const go = (): void => void navigate("/library");
    return (
        <Button id="backToLibrary" title="Back to the list of designs and fleets" onClick={() => (leave === undefined ? go() : leave(go))}>
            Back to Library
        </Button>
    );
}
