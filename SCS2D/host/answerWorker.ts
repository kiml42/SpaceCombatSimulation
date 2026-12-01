import { measureLoop, searchLoop, searchPool, type JobPort, type MeasureMessage, type SearchInput } from "./answer.js";

/**
 * The worker the skirmish enemy's search runs in: started by one message, and
 * stopped by being ended. Handed channels to job workers, it deals the search
 * out to them; otherwise it fights it itself. Sent a round to measure
 * instead, it fights that and reports.
 */

const scope = self as unknown as {
    onmessage: ((event: MessageEvent<(SearchInput & { ports?: MessagePort[] }) | MeasureMessage>) => void) | null;
    postMessage(message: unknown): void;
};

scope.onmessage = (event) => {
    scope.onmessage = null;
    const post = (wire: unknown): void => scope.postMessage(wire);
    if ("measure" in event.data) {
        const measure = measureLoop(event.data, post);
        const step = (): void => {
            if (measure()) setTimeout(step, 0);
        };
        step();
        return;
    }
    const { ports = [], ...input } = event.data;
    if (ports.length > 0) {
        searchPool(input, post, ports as unknown as JobPort[]);
        return;
    }
    const run = searchLoop(input, post);
    // A tight loop would do, as nothing comes in once it starts; a timeout a
    // slice keeps the worker answering to being ended.
    const tick = (): void => {
        if (run()) setTimeout(tick, 0);
    };
    tick();
};
