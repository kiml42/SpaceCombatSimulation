import { failureOf, jobHandler, type JobMessage } from "./answer.js";

/**
 * A job worker of the skirmish enemy's search: handed a channel to the search,
 * it says when it is set up, then fights each job sent down it.
 */

const scope = self as unknown as { onmessage: ((event: MessageEvent<{ port: MessagePort }>) => void) | null };

scope.onmessage = (event) => {
    scope.onmessage = null;
    const port = event.data.port;
    const handle = jobHandler();
    port.onmessage = (message: MessageEvent<JobMessage>) => {
        try {
            const reply = handle(message.data);
            if (reply !== null) port.postMessage(reply);
        } catch (error) {
            port.postMessage(failureOf(error));
        }
    };
};
