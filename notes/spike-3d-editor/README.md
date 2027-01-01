# Spike: a ship editor in full 3D

A throwaway trial, at `#/spike-3d`, of designing these ships in 3D. Not for merging. What it makes cannot be flown,
saved to the library or opened anywhere else. The pull request that carries it says how it went.

Its code is all in `app/routes/spike3d/`: the model and its sums (`model.ts`, `geometry.ts`, `control.ts`), what is
being edited (`store.ts`), the view and the pointer (`engine.ts`), and the page (`Spike3dPage.tsx`). It reads module
masses, engine figures and settings from `sim/` and changes nothing there.
