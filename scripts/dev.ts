import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { BLUEPRINT_DIR, syncFleetsAndLog } from "./syncFleets.js";

/**
 * Vite's dev server for the app, with the stock fleets and carriers' hangars,
 * including those in `scenarios/blueprints`, kept in step with the blueprints
 * they embed: synced on start, and again whenever a blueprint is saved.
 * Editors fire several events a save, hence the debounce. One sync runs at a
 * time; a save during it, the sync's own writes included, queues one more,
 * which finds nothing left to write.
 */
await syncFleetsAndLog();
let syncTimer: ReturnType<typeof setTimeout> | undefined;
let syncing = false;
let again = false;
async function sync(): Promise<void> {
    if (syncing) {
        again = true;
        return;
    }
    syncing = true;
    do {
        again = false;
        await syncFleetsAndLog();
    } while (again);
    syncing = false;
}
watch(BLUEPRINT_DIR, () => {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => void sync(), 100);
});

const vite = spawn("vite", [], { stdio: "inherit", shell: true });
vite.on("exit", (code) => process.exit(code ?? 1));
