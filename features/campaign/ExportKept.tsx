import { useState } from "react";
import { Button } from "~/ui/buttons/Button";
import { useCampaignStore } from "./CampaignStoreContext";
import { downloadCampaign } from "./downloadCampaign";

/** Exports the campaign as it was last saved, without reading it: for where it is about to be lost, or cannot be played. */
export function ExportKept() {
    const store = useCampaignStore();
    const [hasFailed, setHasFailed] = useState(false);
    const exportIt = async (): Promise<void> => {
        try {
            const saved = await store.load();
            if (saved === null) throw new Error("there is no campaign kept");
            downloadCampaign(saved);
            setHasFailed(false);
        } catch (error) {
            console.error("The campaign could not be exported.", error);
            setHasFailed(true);
        }
    };
    return (
        <>
            <Button onClick={() => void exportIt()}>Export to a file</Button>
            {hasFailed && <span role="alert"> It couldn't be exported.</span>}
        </>
    );
}
