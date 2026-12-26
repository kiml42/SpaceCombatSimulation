/** Four corners, pointing out to fill the screen or in to leave it: drawn in the text's colour, at its size. */
export function FullScreenIcon({ leaving = false }: { readonly leaving?: boolean }) {
    return (
        <svg
            width="1em"
            height="1em"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{ verticalAlign: "-0.15em" }}
        >
            <path
                d={
                    leaving
                        ? "M6 2.5V6H2.5M10 2.5V6h3.5M6 13.5V10H2.5M10 13.5V10h3.5"
                        : "M2.5 6V2.5H6M13.5 6V2.5H10M2.5 10v3.5H6M13.5 10v3.5H10"
                }
            />
        </svg>
    );
}
