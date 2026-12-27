import { render, screen } from "@testing-library/react";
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
