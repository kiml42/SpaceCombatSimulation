import type { Preview } from "@storybook/react-vite";
import "~/ui/tokens/tokens.css";

/** What the story on show has reported with `console.error`. */
let errors: string[] = [];

/** The browser's notice that a resize is seen to a frame late, which does no harm and comes and goes with timing. */
const LATE_RESIZE = "ResizeObserver loop completed with undelivered notifications.";

const preview: Preview = {
    parameters: {
        a11y: { test: "error" },
        backgrounds: { disable: true },
    },
    // A story that logs an error fails. React's warnings are among them, and only
    // here: the page tests run the production build, which has none.
    beforeEach: () => {
        errors = [];
        const report = console.error;
        console.error = (...args: unknown[]) => {
            const message = args.map(String).join(" ");
            if (!message.includes(LATE_RESIZE)) errors.push(message);
            report(...args);
        };
        return () => {
            console.error = report;
        };
    },
    afterEach: () => {
        if (errors.length > 0) throw new Error(`The story logged errors:\n${errors.join("\n")}`);
    },
};

export default preview;
