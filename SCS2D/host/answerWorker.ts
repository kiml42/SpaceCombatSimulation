import {
    failureOf,
    measureLoop,
    rankLoop,
    searchLoop,
    searchPool,
    type JobPort,
    type MeasureMessage,
    type RankMessage,
    type SearchInput,
} from "./answer.js";

/**
 * The worker the skirmish enemy's search runs in: started by one message, and
 * stopped by being ended. Handed channels to job workers, it deals the search
 * out to them; otherwise it fights it itself. Sent a round to measure
 * instead, it fights that and reports.
 */

const scope = self as unknown as {
    onmessage: ((event: MessageEvent<(SearchInput & { ports?: MessagePort[] }) | MeasureMessage | RankMessage>) => void) | null;
    postMessage(message: unknown): void;
};

scope.onmessage = (event) => {
    scope.onmessage = null;
    const post = (wire: unknown): void => scope.postMessage(wire);
    // Whatever throws is reported, and the work stops, rather than leaving the page waiting for ever.
    const guarded = (work: () => boolean): void => {
        // A tight loop would do, as nothing comes in once it starts; a timeout a
        // slice keeps the worker answering to being ended.
        const tick = (): void => {
            try {
                if (work()) setTimeout(tick, 0);
            } catch (error) {
                post(failureOf(error));
            }
        };
        tick();
    };
    const data = event.data;
    if ("rank" in data) {
        let rank: (() => boolean) | null = null;
        guarded(() => (rank ??= rankLoop(data, post))());
        return;
    }
    if ("measure" in data) {
        let measure: (() => boolean) | null = null;
        guarded(() => (measure ??= measureLoop(data, post))());
        return;
    }
    const { ports = [], ...input } = data;
    if (ports.length > 0) {
        guarded(() => {
            searchPool(input, post, ports as unknown as JobPort[]);
            return false;
        });
        return;
    }
    let run: (() => boolean) | null = null;
    guarded(() => (run ??= searchLoop(input, post))());
};
