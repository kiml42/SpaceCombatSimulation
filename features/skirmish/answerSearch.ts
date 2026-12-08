import AnswerWorker from "~/host/answerWorker?worker&inline";
import AnswerJobWorker from "~/host/answerJobWorker?worker&inline";
import {
    startAnswer,
    startMeasure,
    startRank,
    type AnswerInput,
    type AnswerProgress,
    type MeasureInput,
    type RankInput,
} from "~/host/answer";
import type { ImpactProgress, RoundReport } from "~/evolution/tune";

/** The enemy's search, in workers inlined into the app's one file, so it runs from disk as well as served. */
export function startSkirmishAnswer(
    input: AnswerInput,
    progress: (now: AnswerProgress) => void,
    failed?: (why: string) => void,
): () => void {
    return startAnswer(
        input,
        progress,
        () => new AnswerWorker(),
        () => new AnswerJobWorker(),
        failed,
    );
}

/** The round fought with and without a tuned doctrine, in a worker as the search is. */
export function startSkirmishMeasure(
    input: MeasureInput,
    done: (reports: readonly [RoundReport, RoundReport]) => void,
    failed?: (why: string) => void,
): () => void {
    return startMeasure(input, done, () => new AnswerWorker(), failed);
}

/** Which of an offer's changes matter to the round, in a worker as the search is. */
export function startSkirmishRank(input: RankInput, progress: (now: ImpactProgress) => void, failed?: (why: string) => void): () => void {
    return startRank(input, progress, () => new AnswerWorker(), failed);
}
