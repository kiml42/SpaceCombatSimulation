import type { SavedCampaign } from "~/campaign/save";
import { campaignFileName, serialiseCampaign } from "~/campaign/saveFile";
import { download } from "~/features/skirmish/skirmishFile";

/** Hand the player a campaign file, for Import on the main menu. */
export const downloadCampaign = (saved: SavedCampaign): void => download(campaignFileName(saved), serialiseCampaign(saved));
