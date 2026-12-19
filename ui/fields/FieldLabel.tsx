import { styled } from "@linaria/react";
import type { ReactNode } from "react";

/* Small, so the name still reads first; muted rather than faint, which is too dim to read at this size. */
const Detail = styled.span`
    display: block;
    color: var(--colour-muted);
    font-size: var(--font-size-small);
    line-height: 1.2;
`;

export interface FieldLabelProps {
    /** The box it names, where it is a `<label>` of its own; without one it is a span inside a label round the row. */
    readonly htmlFor?: string;
    readonly children: ReactNode;
    /** What the number is measured in, on a line of its own under the name. */
    readonly unit?: string | undefined;
    readonly className?: string;
}

/** A setting's name, in its row's colour, with the unit it is measured in under it, so nobody has to hover to find out. */
export function FieldLabel({ htmlFor, children, unit, className }: FieldLabelProps) {
    const content = (
        <>
            {children}
            {unit !== undefined && unit !== "" && <Detail>{unit}</Detail>}
        </>
    );
    return htmlFor === undefined ? (
        <span className={className}>{content}</span>
    ) : (
        <label htmlFor={htmlFor} className={className}>
            {content}
        </label>
    );
}
