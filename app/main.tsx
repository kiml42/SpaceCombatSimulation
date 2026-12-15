import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createHashRouter, RouterProvider } from "react-router";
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

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <StorageProvider storage={browserStorage()}>
            <SkirmishProvider>
                <EvolutionProvider>
                    <RouterProvider router={router} />
                </EvolutionProvider>
            </SkirmishProvider>
        </StorageProvider>
    </StrictMode>,
);
