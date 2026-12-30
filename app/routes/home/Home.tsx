import { styled } from "@linaria/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type { SavedCampaign } from "~/campaign/save";
import { CampaignFileError, parseCampaign } from "~/campaign/saveFile";
import { useCampaignStore } from "~/features/campaign/CampaignStoreContext";
import { ExportKept } from "~/features/campaign/ExportKept";
import { NowhereToKeep } from "~/features/campaign/keep";
import { useNeverFullScreen } from "~/features/fullScreen/fullScreen";
import { useHelp } from "~/features/help/Help";
import { AbandonDialog } from "~/features/skirmish/AbandonDialog";
import { downloadSkirmish, skirmishStatus, skirmishTitle } from "~/features/skirmish/skirmishFile";
import { useSkirmish } from "~/features/skirmish/SkirmishProvider";
import { useStorage } from "~/features/storage/StorageContext";
import { ConfirmDialog } from "~/ui/dialogs/ConfirmDialog";
import { Button } from "~/ui/buttons/Button";
import { Modal } from "~/ui/dialogs/Modal";
import { saver } from "../campaign/saver";
import { keptSettings } from "../skirmish/SetupScreen";
import { DemoBattle } from "./DemoBattle";
import { WELCOME_HELP_KEY, WelcomeHelp } from "./WelcomeHelp";

export interface PageLink {
    readonly href: string;
    readonly name: string;
    readonly purpose: string;
}

/** The free-play tools: no skirmish, no enemy answering back. */
export const SANDBOX: readonly PageLink[] = [
    { href: "#/simulator", name: "Simulator", purpose: "Set up any battle and watch it play out" },
    { href: "#/fleet", name: "Fleet editor", purpose: "Lay out a fleet of ships" },
    { href: "#/ship", name: "Ship editor", purpose: "Design a ship, module by module" },
    { href: "#/library", name: "Library", purpose: "Every ship design and fleet, the game's and yours" },
];

export const MORE: readonly PageLink[] = [
    { href: "#/evolution", name: "Evolution", purpose: "Breed ships and fleets" },
    { href: "#/effects", name: "Effects", purpose: "See how hits, beams, flames and leaks are drawn" },
    { href: "#/icon", name: "Icon maker", purpose: "Draw a design or fleet as an icon to download" },
];

const Main = styled.main`
    position: relative;
    overflow: auto;
`;

/** Behind the menu and out of its way: seen, never read or clicked. */
const Backdrop = styled.div`
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
`;

const Menu = styled.div`
    position: relative;
    z-index: 1;
    display: grid;
    gap: 1.8rem;
    max-width: 40rem;
    margin: 0 auto;
    padding: 3rem 1.5rem 2rem;
`;

const Title = styled.h1`
    margin: 0;
    color: var(--colour-heading);
    font-size: 1.8rem;
    font-weight: 600;
    letter-spacing: 0.04em;
`;

const Pitch = styled.p`
    margin: 0.4rem 0 0;
    color: var(--colour-muted);
`;

const Play = styled.section`
    display: grid;
    gap: 0.6rem;
`;

const Big = styled.a`
    display: block;
    padding: 0.9rem 1.2rem;
    border: 1px solid var(--colour-primary-border);
    border-radius: 6px;
    background: var(--colour-primary);
    color: #fff;
    text-decoration: none;

    &:hover {
        background: var(--colour-primary-hover);
    }

    strong {
        display: block;
        font-size: 1.15rem;
    }

    span {
        display: block;
        margin-top: 0.15rem;
        color: rgb(255 255 255 / 85%);
    }
`;

const Secondary = styled.button`
    justify-self: start;
    padding: 0.45rem 1rem;
    border: 1px solid var(--colour-control-border);
    border-radius: 6px;
    background: var(--colour-surface);
    color: var(--colour-text);
    cursor: pointer;

    &:hover {
        background: var(--colour-surface-hover);
    }
`;

const Row = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
`;

const Heading = styled.h2`
    margin: 0 0 0.6rem;
    color: var(--colour-muted);
    font-size: var(--font-size-small);
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
`;

const Cards = styled.ul`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    list-style: none;

    a {
        display: block;
        height: 100%;
        padding: 0.6rem 0.8rem;
        border: 1px solid var(--colour-control-border);
        border-radius: 6px;
        background: var(--colour-surface);
        color: var(--colour-heading);
        font-weight: 600;
        text-decoration: none;
    }

    a:hover {
        background: var(--colour-surface-hover);
    }

    span {
        display: block;
        margin-top: 0.2rem;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
        font-weight: 400;
    }
`;

const Footer = styled.nav`
    display: flex;
    flex-wrap: wrap;
    gap: 1.2rem;
    padding-top: 1rem;
    border-top: 1px solid var(--colour-border);
    font-size: var(--font-size-small);

    a {
        color: var(--colour-muted);
    }
`;

/** The skirmish under way, as the menu offers it. */
export interface Continuing {
    readonly title: string;
    readonly status: string;
}

export interface MainMenuProps {
    readonly current: Continuing | null;
    readonly onNewSkirmish: () => void;
    /** Start the campaign over, where there is one to carry on with. */
    readonly onNewCampaign?: (() => void) | undefined;
    /** Carry on with a campaign from a file, where it can be read. */
    readonly onImportCampaign?: (file: File) => void;
    /** Drawn behind the menu, as a battle playing out might be. */
    readonly backdrop?: ReactNode;
}

/** The game's front page: the skirmish first, then the campaign, the sandbox, then the rest. */
export function MainMenu({ current, onNewSkirmish, onNewCampaign, onImportCampaign, backdrop }: MainMenuProps) {
    const file = useRef<HTMLInputElement>(null);
    return (
        <Main>
            {backdrop !== undefined && <Backdrop aria-hidden="true">{backdrop}</Backdrop>}
            <Menu>
                <header>
                    <Title>Space Combat Simulation</Title>
                    <Pitch>Design ships, build a fleet, and beat an enemy that evolves to beat you back.</Pitch>
                </header>
                <Play aria-label="Skirmish">
                    {current === null ? (
                        <Big href="#/skirmish">
                            <strong>Start a skirmish</strong>
                            <span>Build a fleet to beat an enemy that answers back</span>
                        </Big>
                    ) : (
                        <>
                            <Big href="#/skirmish">
                                <strong>Continue: {current.title}</strong>
                                <span>{current.status}</span>
                            </Big>
                            <Secondary type="button" onClick={onNewSkirmish}>
                                New skirmish
                            </Secondary>
                        </>
                    )}
                </Play>
                <Play aria-label="Campaign">
                    <Big href="#/campaign">
                        <strong>Campaign</strong>
                        <span>
                            {onNewCampaign === undefined
                                ? "Wake as a lone core with one robot, and build a ship from wrecks. Unfinished: the prologue so far"
                                : "Carry on from where you left off, in the prologue"}
                        </span>
                    </Big>
                    <Row>
                        {onNewCampaign !== undefined && (
                            <Secondary id="newCampaign" type="button" onClick={onNewCampaign}>
                                New campaign
                            </Secondary>
                        )}
                        <Secondary type="button" title="Carry on with a campaign exported to a file" onClick={() => file.current?.click()}>
                            Import campaign
                        </Secondary>
                        <input
                            ref={file}
                            id="campaignFile"
                            type="file"
                            accept=".json"
                            hidden
                            onChange={(event) => {
                                const [picked] = event.target.files ?? [];
                                // So the same file can be picked again.
                                event.target.value = "";
                                if (picked !== undefined) onImportCampaign?.(picked);
                            }}
                        />
                    </Row>
                </Play>
                <section aria-labelledby="sandboxHeading">
                    <Heading id="sandboxHeading">Sandbox</Heading>
                    <Cards>
                        {SANDBOX.map((page) => (
                            <li key={page.href}>
                                <a href={page.href}>
                                    {page.name}
                                    <span>{page.purpose}</span>
                                </a>
                            </li>
                        ))}
                    </Cards>
                </section>
                <Footer aria-label="More">
                    {MORE.map((page) => (
                        <a key={page.href} href={page.href} title={page.purpose}>
                            {page.name}
                        </a>
                    ))}
                </Footer>
            </Menu>
        </Main>
    );
}

/** The main menu, offering the skirmish and the campaign kept in storage. */
export function Home() {
    useNeverFullScreen();
    const skirmishes = useSkirmish();
    const storage = useStorage();
    const navigate = useNavigate();
    const [asking, setAsking] = useState(false);
    const campaign = useCampaignStore();
    const [hasCampaign, setHasCampaign] = useState(false);
    const [askingCampaign, setAskingCampaign] = useState(false);
    /** One read from a file, while asked whether it may replace the one there is. */
    const [offered, setOffered] = useState<SavedCampaign | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    useEffect(() => {
        let gone = false;
        void campaign.load().then(
            (kept) => !gone && setHasCampaign(kept !== null),
            // It says so itself, once opened.
            () => undefined,
        );
        return () => void (gone = true);
    }, [campaign]);
    const { skirmish } = skirmishes;
    // Not over a skirmish already under way: whoever started it has played before.
    const welcome = useHelp(WELCOME_HELP_KEY, { auto: skirmish === null });
    const current = skirmish === null ? null : { title: skirmishTitle(skirmish), status: skirmishStatus(skirmish, skirmishes.history) };

    const carryOnWith = async (imported: SavedCampaign): Promise<void> => {
        setOffered(null);
        try {
            await campaign.replace(imported);
            void navigate("/campaign");
        } catch {
            setProblem("This browser's storage is full or turned off, so there is nowhere to keep it.");
        }
    };
    const importCampaign = async (file: File): Promise<void> => {
        try {
            const imported = parseCampaign(await file.text());
            // Before anything is replaced by it.
            await saver().read(imported);
            // Looked for again, as another tab may have begun one since. One that cannot be read may be there too.
            const isOneKept = await campaign.load().then(
                (kept) => kept !== null,
                (error: unknown) => !(error instanceof NowhereToKeep),
            );
            if (isOneKept) setOffered(imported);
            else await carryOnWith(imported);
        } catch (error) {
            console.error("The campaign could not be imported.", error);
            setProblem(
                error instanceof CampaignFileError
                    ? `${file.name} can't be imported: ${error.message}.`
                    : `${file.name} can't be loaded. It may be damaged, or the game may have changed too much since it was exported.`,
            );
        }
    };

    return (
        <>
            <MainMenu
                current={current}
                onNewSkirmish={() => setAsking(true)}
                onNewCampaign={hasCampaign ? () => setAskingCampaign(true) : undefined}
                onImportCampaign={(file) => void importCampaign(file)}
                backdrop={<DemoBattle />}
            />
            <Modal
                open={problem !== null}
                title="The campaign was not imported"
                onCancel={() => setProblem(null)}
                actions={
                    <Button autoFocus onClick={() => setProblem(null)}>
                        OK
                    </Button>
                }
            >
                <p>{problem}</p>
            </Modal>
            <ConfirmDialog
                open={offered !== null}
                title="Replace your campaign?"
                confirmLabel="Import"
                confirmId="confirmImport"
                onConfirm={() => void carryOnWith(offered!)}
                onCancel={() => setOffered(null)}
            >
                <p>The one you have will be lost, with everything you have done in it, unless you export it first.</p>
                <ExportKept />
            </ConfirmDialog>
            <ConfirmDialog
                open={askingCampaign}
                title="Start a new campaign?"
                confirmLabel="New campaign"
                confirmId="confirmCampaign"
                onConfirm={() => {
                    setAskingCampaign(false);
                    void campaign.clear().then(() => navigate("/campaign"));
                }}
                onCancel={() => setAskingCampaign(false)}
            >
                <p>The one you have will be lost, with everything you have done in it, unless you export it first.</p>
                <ExportKept />
            </ConfirmDialog>
            <WelcomeHelp open={welcome.open} onClose={welcome.close} />
            {current !== null && (
                <AbandonDialog
                    open={asking}
                    title={current.title}
                    status={current.status}
                    onExport={() => downloadSkirmish(keptSettings(storage), skirmish, skirmishes.history)}
                    onAbandon={() => {
                        setAsking(false);
                        skirmishes.abandon();
                        void navigate("/skirmish");
                    }}
                    onCancel={() => setAsking(false)}
                />
            )}
        </>
    );
}
