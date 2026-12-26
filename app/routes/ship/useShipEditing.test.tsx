import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it } from "vitest";
import { EditorDocument } from "~/editor/document";
import { ObservedStorage, memoryStore } from "~/features/storage/observedStorage";
import { StorageProvider } from "~/features/storage/StorageProvider";
import { DINKY } from "~/scenarios/blueprints";
import { useShipEditing } from "./useShipEditing";

it("opens the next ship in mirror mode if the last was left in it", () => {
    const storage = new ObservedStorage(memoryStore());
    const wrapper = ({ children }: { readonly children: ReactNode }) => <StorageProvider storage={storage}>{children}</StorageProvider>;
    const open = () => {
        const doc = new EditorDocument(DINKY);
        return { doc, edits: renderHook(() => useShipEditing(doc), { wrapper }).result };
    };
    const first = open();
    expect(first.doc.mirrorMode).toBe(false);
    act(() => first.edits.current.mirror(true));
    expect(first.doc.mirrorMode).toBe(true);
    // Nothing was selected, so the ship is as it was.
    expect(first.doc.blueprint.assemblies).toEqual(DINKY.assemblies);
    const second = open();
    expect(second.doc.mirrorMode).toBe(true);
    act(() => second.edits.current.mirror(false));
    expect(open().doc.mirrorMode).toBe(false);
});
