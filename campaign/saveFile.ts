import type { SavedBattle, SavedCampaign } from "./save.js";

/** A campaign as a file the player keeps: what is saved, its battles in base64. */

/** Raised for a file that is not a campaign. What is in it may yet be one this game cannot play (`SceneSaver.read`). */
export class CampaignFileError extends Error {}

const FORMAT_VERSION = 1;

export const campaignFileName = ({ scene }: SavedCampaign): string => `${scene}.campaign.json`;

export function serialiseCampaign(saved: SavedCampaign): string {
    const battle = (each: SavedBattle): object => ({ at: each.at, battle: toBase64(each.battle) });
    return `${JSON.stringify({
        about: "A campaign exported from the game: Import, beneath Campaign on the main menu, carries on with it.",
        formatVersion: FORMAT_VERSION,
        ...saved,
        begun: saved.begun.map(battle),
        now: battle(saved.now),
    })}\n`;
}

/** Throws a `CampaignFileError` for a file that is not one. */
export function parseCampaign(text: string): SavedCampaign {
    let file: unknown;
    try {
        file = JSON.parse(text);
    } catch {
        throw new CampaignFileError("it is not a campaign file");
    }
    const { formatVersion, game, scene, steps, begun, now, orders } = record(file);
    if (formatVersion !== FORMAT_VERSION || typeof game !== "string" || typeof scene !== "string") {
        throw new CampaignFileError("it is not a campaign file this game knows");
    }
    if (!Array.isArray(steps) || !steps.every((step) => typeof step === "string") || !Array.isArray(begun)) {
        throw new CampaignFileError("its steps are missing");
    }
    return { game, scene, steps, begun: begun.map(battle), now: battle(now), orders: record(orders) };
}

function battle(value: unknown): SavedBattle {
    const { at, battle } = record(value);
    if (typeof at !== "number" || !Number.isInteger(at) || at < 0 || typeof battle !== "string") {
        throw new CampaignFileError("one of its battles is missing");
    }
    try {
        return { at, battle: fromBase64(battle) };
    } catch {
        throw new CampaignFileError("one of its battles is damaged");
    }
}

function record(value: unknown): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new CampaignFileError("part of it is missing");
    return value as Record<string, unknown>;
}

function toBase64(bytes: Uint8Array): string {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}
