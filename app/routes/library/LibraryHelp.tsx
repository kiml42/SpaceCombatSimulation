import { HelpDialog } from "~/features/help/Help";

/** Where it is kept that the player has seen the Library's help; it opens only on ?, since the page says what it is. */
export const LIBRARY_HELP_KEY = "scs2d.help.library";
export const LIBRARY_HELP_LABEL = "What the Library holds";

export interface LibraryHelpProps {
    readonly open: boolean;
    readonly onClose: () => void;
}

/** What stock and saved mean, and how something comes to be here. */
export function LibraryHelp({ open, onClose }: LibraryHelpProps) {
    return (
        <HelpDialog id="libraryHelp" title={LIBRARY_HELP_LABEL} open={open} onClose={onClose}>
            <p>Every ship design and fleet you can open, in the editors and in the Simulator.</p>
            <ol>
                <li>
                    <strong>Stock</strong> ones are the game&apos;s own. <strong>Saved</strong> ones are yours: saving in the ship editor or
                    the fleet editor puts it here. A saved one with a stock one&apos;s name keeps both, the game&apos;s marked (stock).
                </li>
                <li>
                    <strong>Edit</strong> opens one in its editor; <strong>Test in Simulator</strong> fights it against an opponent of its
                    mass.
                </li>
                <li>
                    <strong>Filter</strong> narrows both lists to what has the words typed in its name or category.
                </li>
            </ol>
        </HelpDialog>
    );
}
