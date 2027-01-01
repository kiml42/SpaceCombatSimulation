# Spike: a battle in full 3D

A throwaway trial, not for merging. The pull request has the findings; this holds the full tables behind them and what
the trial leaves out. The page is `#/spike-3d-battle`, its simulation is in `spike3d/`.

Every row is the same battles on the same seeds. "Plane, as the game" holds ships, shots' scatter and shells' fragments
to the plane. "Plane, shots stray up and down" holds only the ships to it: shots scatter up and down too,
fragments fly every way, and guns choose whether to burst a shell, as in 3D. "Push up as sideways" gives each ship as much
push up as it has sideways. Battles are given up after 480 s, so where some are unfinished the time is a least.

Redo them with `pnpm exec tsx spike3d/measure.ts 16 ranges`, `... 12 scenes` and `... time`.

## Holding far off against closing in

One side holds at the edge of its main guns' reach, the other at 0.3 of it. 16 seeds, ends swapped each time.

**Gunship**

| | Far–near wins | Undecided | Far side's share of damage | Lasts, s |
| --- | --- | --- | --- | --- |
| Plane, as the game | 16–0 | 0 | 93% | 48 |
| Plane, shots stray up and down | 12–4 | 0 | 60% | 76 |
| 3D, no dodging | 14–2 | 0 | 72% | 53 |
| 3D, push up as sideways | 10–6 | 0 | 67% | 60 |
| 3D, full push up | 6–10 | 0 | 48% | 76 |
| 3D, full, shells always burst | 13–0 | 3 | 86% | 329 |
| Plane, as the game, no dodging | 16–0 | 0 | 93% | 49 |
| Plane, shots stray, no dodging | 12–4 | 0 | 67% | 55 |

**Corvette**

| | Far–near wins | Undecided | Far side's share of damage | Lasts, s |
| --- | --- | --- | --- | --- |
| Plane, as the game | 12–4 | 0 | 65% | 60 |
| Plane, shots stray up and down | 6–9 | 1 | 50% | 115 |
| 3D, no dodging | 11–4 | 1 | 61% | 95 |
| 3D, push up as sideways | 10–5 | 1 | 69% | 111 |
| 3D, full push up | 7–5 | 4 | 61% | 236 |
| 3D, full, shells always burst | 7–8 | 1 | 57% | 240 |
| Plane, as the game, no dodging | 10–6 | 0 | 65% | 89 |
| Plane, shots stray, no dodging | 11–4 | 1 | 61% | 95 |

**Rail Corvette**

| | Far–near wins | Undecided | Far side's share of damage | Lasts, s |
| --- | --- | --- | --- | --- |
| Plane, as the game | 8–8 | 0 | 56% | 126 |
| Plane, shots stray up and down | 4–10 | 2 | 45% | 243 |
| 3D, no dodging | 7–8 | 1 | 50% | 239 |
| 3D, push up as sideways | 6–8 | 2 | 55% | 250 |
| 3D, full push up | 0–8 | 8 | 36% | 336 |
| 3D, full, shells always burst | 0–8 | 8 | 36% | 336 |
| Plane, as the game, no dodging | 8–7 | 1 | 56% | 143 |
| Plane, shots stray, no dodging | 7–8 | 1 | 50% | 244 |

**Fractal**

| | Far–near wins | Undecided | Far side's share of damage | Lasts, s |
| --- | --- | --- | --- | --- |
| Plane, as the game | 11–5 | 0 | 59% | 60 |
| Plane, shots stray up and down | 4–5 | 7 | 53% | 346 |
| 3D, no dodging | 9–2 | 5 | 62% | 302 |
| 3D, push up as sideways | 4–4 | 8 | 54% | 404 |
| 3D, full push up | 1–4 | 11 | 49% | 423 |
| 3D, full, shells always burst | 3–7 | 6 | 44% | 360 |
| Plane, as the game, no dodging | 14–2 | 0 | 59% | 64 |
| Plane, shots stray, no dodging | 11–0 | 5 | 65% | 298 |

**TIE Fighter ×3**

| | Far–near wins | Undecided | Far side's share of damage | Lasts, s |
| --- | --- | --- | --- | --- |
| Plane, as the game | 16–0 | 0 | 98% | 68 |
| Plane, shots stray up and down | 3–5 | 8 | 53% | 367 |
| 3D, no dodging | 11–3 | 2 | 70% | 193 |
| 3D, push up as sideways | 5–7 | 4 | 50% | 271 |
| 3D, full push up | 6–6 | 4 | 55% | 286 |
| 3D, full, shells always burst | 0–0 | 16 | 64% | 480 |
| Plane, as the game, no dodging | 16–0 | 0 | 97% | 66 |
| Plane, shots stray, no dodging | 6–4 | 6 | 63% | 396 |

**Gunship far, 4 Corvettes near**

| | Far–near wins | Undecided | Far side's share of damage | Lasts, s |
| --- | --- | --- | --- | --- |
| Plane, as the game | 0–16 | 0 | 32% | 58 |
| Plane, shots stray up and down | 0–16 | 0 | 24% | 144 |
| 3D, no dodging | 2–14 | 0 | 33% | 143 |
| 3D, push up as sideways | 0–16 | 0 | 15% | 121 |
| 3D, full push up | 0–16 | 0 | 10% | 109 |
| 3D, full, shells always burst | 0–16 | 0 | 2% | 107 |
| Plane, as the game, no dodging | 0–16 | 0 | 38% | 65 |
| Plane, shots stray, no dodging | 3–13 | 0 | 34% | 174 |

**2 Rail Corvettes far, 5 Corvettes near**

| | Far–near wins | Undecided | Far side's share of damage | Lasts, s |
| --- | --- | --- | --- | --- |
| Plane, as the game | 0–16 | 0 | 28% | 76 |
| Plane, shots stray up and down | 0–16 | 0 | 13% | 61 |
| 3D, no dodging | 0–16 | 0 | 17% | 66 |
| 3D, push up as sideways | 0–16 | 0 | 16% | 64 |
| 3D, full push up | 0–16 | 0 | 13% | 66 |
| 3D, full, shells always burst | 0–16 | 0 | 15% | 95 |
| Plane, as the game, no dodging | 0–16 | 0 | 34% | 86 |
| Plane, shots stray, no dodging | 0–16 | 0 | 21% | 65 |

## The battles on the page

12 seeds, without the two rows of the plane with no dodging. Hit rates are by the range fired from; a shell counts if it or any fragment meets the enemy first. A dash is
under 50 shots. "Held" is shots a gun kept back because a friend was in the way.

**Gunship duel**

| | Hit | <0.5 km | 0.5–1 | 1–2 | 2–3 | >3 | Damage from, m | Knocked out from, m | Lasts, s | Finished | Held /1000 | Hit a friend /1000 | Bumps (own side) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Plane, as the game | 98% | – | – | – | 91% | 100% | 3069 | 2782 | 71 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| Plane, shots stray up and down | 57% | – | – | – | 50% | 63% | 3038 | 2737 | 78 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, no dodging | 64% | – | – | – | 56% | 67% | 3193 | 2944 | 54 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, push up as sideways | 51% | – | – | – | 48% | 54% | 3000 | 2771 | 84 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, full push up | 23% | – | – | – | 27% | 8% | 2658 | 2595 | 165 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, full, shells always burst | 27% | – | – | – | 27% | 28% | 2675 | 2592 | 342 | 8 of 12 | 0.0 | 0.0 | 0.00 (0.00) |

**Corvette duel**

| | Hit | <0.5 km | 0.5–1 | 1–2 | 2–3 | >3 | Damage from, m | Knocked out from, m | Lasts, s | Finished | Held /1000 | Hit a friend /1000 | Bumps (own side) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Plane, as the game | 100% | – | 100% | 100% | – | – | 1243 | 887 | 68 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| Plane, shots stray up and down | 56% | – | 54% | 63% | – | – | 991 | 858 | 151 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, no dodging | 68% | – | 72% | 63% | – | – | 1035 | 856 | 82 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, push up as sideways | 63% | – | 61% | 70% | – | – | 970 | 865 | 128 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, full push up | 67% | – | 76% | 33% | – | – | 903 | 857 | 174 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, full, shells always burst | 68% | – | 78% | 33% | – | – | 905 | 857 | 164 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |

**Small fleets**

| | Hit | <0.5 km | 0.5–1 | 1–2 | 2–3 | >3 | Damage from, m | Knocked out from, m | Lasts, s | Finished | Held /1000 | Hit a friend /1000 | Bumps (own side) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Plane, as the game | 83% | 97% | 93% | 86% | 80% | 68% | 2105 | 1374 | 212 | 12 of 12 | 2.2 | 11.6 | 0.75 (0.42) |
| Plane, shots stray up and down | 39% | 70% | 57% | 42% | 18% | 6% | 1644 | 1123 | 347 | 8 of 12 | 0.9 | 7.0 | 1.42 (0.58) |
| 3D, no dodging | 39% | 47% | 48% | 44% | 17% | 8% | 1774 | 1190 | 456 | 2 of 12 | 0.0 | 0.1 | 0.00 (0.00) |
| 3D, push up as sideways | 32% | 44% | 50% | 29% | 13% | 7% | 1671 | 1107 | 349 | 7 of 12 | 0.0 | 0.1 | 0.00 (0.00) |
| 3D, full push up | 28% | 46% | 47% | 25% | 16% | 5% | 1742 | 1240 | 431 | 5 of 12 | 0.0 | 0.1 | 0.00 (0.00) |
| 3D, full, shells always burst | 32% | 28% | 57% | 25% | 16% | 4% | 1672 | 962 | 480 | 0 of 12 | 0.0 | 0.0 | 0.00 (0.00) |

**Fighters against a capital**

| | Hit | <0.5 km | 0.5–1 | 1–2 | 2–3 | >3 | Damage from, m | Knocked out from, m | Lasts, s | Finished | Held /1000 | Hit a friend /1000 | Bumps (own side) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Plane, as the game | 74% | – | 84% | 84% | 67% | 45% | 1986 | 1999 | 182 | 10 of 12 | 5.0 | 2.9 | 2.25 (2.17) |
| Plane, shots stray up and down | 53% | 80% | 48% | 62% | 48% | 12% | 1671 | 1240 | 95 | 12 of 12 | 7.0 | 2.9 | 2.17 (2.17) |
| 3D, no dodging | 45% | 46% | 38% | 47% | 52% | 9% | 1569 | 1025 | 124 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, push up as sideways | 45% | 63% | 37% | 53% | 36% | 6% | 1630 | 1221 | 89 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, full push up | 53% | 42% | 31% | 57% | 70% | 5% | 1530 | 1427 | 118 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, full, shells always burst | 63% | 31% | 32% | 80% | 79% | 9% | 1546 | 1270 | 298 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |

**Beam ships against gun ships**

| | Hit | <0.5 km | 0.5–1 | 1–2 | 2–3 | >3 | Damage from, m | Knocked out from, m | Lasts, s | Finished | Held /1000 | Hit a friend /1000 | Bumps (own side) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Plane, as the game | 86% | – | – | – | – | 86% | 4688 | 4381 | 17 | 12 of 12 | 12.5 | 0.0 | 0.00 (0.00) |
| Plane, shots stray up and down | 6% | – | – | – | – | 6% | 4692 | 4411 | 17 | 12 of 12 | 12.0 | 0.0 | 0.00 (0.00) |
| 3D, no dodging | 8% | – | – | – | – | 8% | 4778 | 4641 | 12 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, push up as sideways | 3% | – | – | – | – | 3% | 4653 | 4293 | 20 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, full push up | 0% | – | – | – | – | 0% | 4745 | 4472 | 14 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |
| 3D, full, shells always burst | 3% | – | – | – | – | 3% | 4742 | 4477 | 14 | 12 of 12 | 0.0 | 0.0 | 0.00 (0.00) |

## Simplified

- Fuel and metal never run out. Charge does, from one pool a ship.
- Nothing breaks off, shatters, cooks off, leaks or is mended. A module stops working and stays where it is.
- No warheads, ramming, exhaust burning, reflected beams, docking, bays, claws, robots, asteroids or gravity.
- A round that skids off a hull is mirrored once and flies on. Debris does not break up.
- A hull collision is one push at the deepest overlap, using each module's box, and its energy goes into the modules nearest.
- Barrels turn the shortest way to any direction rather than round and then up.
- Pilots keep the doctrine's range, sideways speed, dodge hold and target weights, and ignore the rest of it.
- A disarmed ship makes off and is let go. A side with no working gun has lost.
- The inertia tensor treats each module as a solid box, and mass never changes.

## Defaults added

- Every ship dodges, in both, though the game's heavier ships do not. Each of a ship's two ways across the line of fire
  is flipped on its own, as the game flips its one.
- In 3D a gun bursts a shell only where that should land more of it than keeping it whole; the last row of each table is
  without this.
- Fighters each take their own side of a ship 8 times their mass or more, all round it.
- A ship rolls its deck towards the nearest other enemy, or level.
