import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createHashRouter, RouterProvider } from "react-router";
import { CampaignStore } from "~/features/campaign/CampaignStore";
import { CampaignStoreContext } from "~/features/campaign/CampaignStoreContext";
import { browserKeep } from "~/features/campaign/keep";
import { browserTabs } from "~/features/campaign/tabs";
import { browserStorage } from "~/features/storage/observedStorage";
import { SkirmishProvider } from "~/features/skirmish/SkirmishProvider";
import { StorageProvider } from "~/features/storage/StorageProvider";
import "~/ui/tokens/tokens.css";
import favicon from "./favicon.ico?inline";
import { routeOfLegacyHash } from "./legacyLinks";
import { EvolutionProvider } from "./routes/evolution/EvolutionProvider";
import { ROUTES } from "./routes";

const legacy = routeOfLegacyHash(window.location.hash);
if (legacy !== null) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${legacy}`);
const router = createHashRouter(ROUTES);

// Added here rather than in index.html, which would leave it beside the built page instead of inside it.
const icon = document.createElement("link");
icon.rel = "icon";
icon.href = favicon;
document.head.append(icon);

const campaign = new CampaignStore(browserKeep(), browserTabs());

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <StorageProvider storage={browserStorage()}>
            <SkirmishProvider>
                <EvolutionProvider>
                    <CampaignStoreContext value={campaign}>
                        <RouterProvider router={router} />
                    </CampaignStoreContext>
                </EvolutionProvider>
            </SkirmishProvider>
        </StorageProvider>
    </StrictMode>,
);
