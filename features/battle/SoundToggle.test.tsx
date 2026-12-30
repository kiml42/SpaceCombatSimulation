import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { SoundToggle, soundTitle } from "~/features/battle/SoundToggle";
import type { BattleView } from "~/host/battleView";

it("turns sound on and off through the view, and says when there is nothing picked to hear", () => {
    const look = { sound: false };
    const view = { look, picked: [], setLook: (next: { sound?: boolean }) => Object.assign(look, next) } as unknown as BattleView;
    render(<SoundToggle view={view} />);
    const button = screen.getByRole("button", { name: "Sound" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(look.sound).toBe(true);
    expect(soundTitle(true, false)).toMatch(/pick a ship/);
    expect(soundTitle(true, true)).toMatch(/picked ship's hull/);
    expect(soundTitle(false, true)).toMatch(/off/);
});
