import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BattleView } from "~/host/battleView";
import { ObservedStorage, memoryStore } from "~/features/storage/observedStorage";
import { StorageProvider } from "~/features/storage/StorageProvider";
import { OrderBar } from "./OrderBar";
import { NO_ORDERS, type OrderState } from "./orderState";

const view = { arm() {}, hold() {}, issue() {}, nearest() {}, setOrdersHeight() {} } as unknown as BattleView;

function bar(state: OrderState): void {
    render(
        <StorageProvider storage={new ObservedStorage(memoryStore())}>
            <OrderBar view={view} state={state} shown={() => null} doctrineOpen={false} onDoctrine={() => {}} />
        </StorageProvider>,
    );
}

const coreOut = (mendable: boolean): OrderState => ({
    ...NO_ORDERS,
    side: 0,
    picked: [0],
    queue: { ship: 0, orders: ["attack Green 1"], held: true, mendable },
});

beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
    vi.unstubAllGlobals();
});

test("offers nothing when no orders are taken, as once a battle is decided", () => {
    bar({ ...coreOut(true), side: null });
    expect(screen.queryByRole("toolbar", { name: "Orders" })).toBeNull();
});

test("says orders wait for a ship whose robots may mend its core", () => {
    bar(coreOut(true));
    expect(screen.getByText(/these orders wait until its robots mend it/)).toBeInTheDocument();
});

test("does not promise mending to a ship with no robots", () => {
    bar(coreOut(false));
    expect(screen.queryByText(/wait until/)).toBeNull();
    expect(screen.getByText(/no robots to mend it/)).toBeInTheDocument();
});

test("offers a probe's circle to be in or out of, and in its bubble only in", () => {
    const issue = vi.spyOn(view, "issue");
    bar({ ...coreOut(true), probe: "here" });
    fireEvent.click(screen.getByRole("button", { name: "Flee probe" }));
    fireEvent.click(screen.getByRole("button", { name: "Approach probe" }));
    expect(issue.mock.calls.map(([command]) => command)).toMatchObject([
        { ships: [0], order: { kind: "fleeProbe" }, append: false },
        { ships: [0], order: { kind: "approachProbe" }, append: false },
    ]);
    cleanup();
    bar({ ...coreOut(true), probe: "bubble" });
    expect(screen.getByRole("button", { name: "Approach probe" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Flee probe" })).toBeNull();
});

test("offers nothing of a probe when there is none", () => {
    bar(coreOut(true));
    expect(screen.queryByRole("button", { name: "Approach probe" })).toBeNull();
});
