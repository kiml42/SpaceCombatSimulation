# Evasive manoeuvring: findings, November 2026

Measurements behind the evasion points (`approach.evasionRadii`, DECISIONS.md 2026-11-28), kept together for
when evasion needs looking at again. The scripts were throwaway; each measurement says enough to redo it.

[Atomic Rockets' page on space-war defence](https://www.projectrho.com/public_html/rocket/spacewardefense.php)
covers the same ground: a target's possible position at the moment a shot arrives spreads as ½·a·t², and a
shot is wasted once that spread is bigger than the target.

## Why the speed jink did little

The speed jink was removed once these measurements were in (DECISIONS.md 2026-11-28): `evasion` above zero now always
means evasion points. It is described here as what the points were measured against.

`approach.evasion` alone asks for a sideways *speed*, redrawn every flight time or so. Two things undid it:

- **What a hull can push sideways is small.** Across the line of fire, with its bow on the enemy, a Gunship
  has 0.66 m/s², a Corvette 3.1, an X-Wing 1.6. Over a 2.2 s flight a Gunship moves 1.6 m off a lead, against
  a 39 m radius. Once it reaches the speed it asked for it coasts, and a coast is led exactly.
- **It turned the hull.** Asking for more sideways speed than the thrusters give set the helm turning its push
  that way: a jinking Gunship sat 22% broadside on average, against 1% flying straight, which spoiled its own aim
  and showed the enemy a longer hull.

Gun reach makes this worse by design: a gun fires only out to where a target dodging at `EVASION_ACCEL`
(10 m/s²) could not get clear, and no stock hull manages a third of that sideways. Inside reach, no evasion
moves a whole-hull lead by more than about a tenth of the hull's radius.

## Evasion points

A point round the enemy gun aimed at the ship, at its range, a random way and half to one and a half of
`evasionRadii` own radii along the arc; flown to on a braking law and redrawn on arrival. So it is always
speeding up or slowing down rather than coasting, and the side push stays within what the thrusters give, so
it stays bow-on (4% broadside rather than 22%).

**The braking is planned on twice the side push** (`EVADE_PLAN`). Lead error one flight time on, as a share
of the target's radius, and how often it would clear half a radius, for a Corvette and an X-Wing held 3 km
from the enemy:

| Plan on | Corvette miss | > ½ r | X-Wing miss | > ½ r | Bow off target |
| --- | --- | --- | --- | --- | --- |
| speed jink, 30 m/s | 0.60 r | 40% | 0.58 r | 41% | X-Wing 0.31 rad |
| ½ the push | 0.40 r | 32% | 0.34 r | 25% | none |
| 1× | 0.58 r | 42% | 0.34 r | 22% | none |
| **2×** | 0.71 r | 48% | 0.42 r | 33% | none |
| 4× | 0.81 r | 55% | 0.42 r | 35% | up to 0.4 rad at 2 radii |

Planned on half, it eases in and spends the end of each leg coasting. Planned on four times, it overshoots far
enough to turn the hull.

**Planned on the mains instead** (as though it would turn its push onto the point): a Corvette's lead error
rises to 2.2 radii, 73% clear, but its bow is 0.7 rad off target; a Gunship turns 1 rad off and gains nothing,
since it turns too slowly. Left out: the side push it has where it faces is what it plans on.

## In matches

Mirror duels, 1 km radius, 90 s, 16 seeds both ways round, against a plain Corvette:

| Corvette | Wins | Lost to it | Damage taken |
| --- | --- | --- | --- |
| speed jink, 30 m/s | 11 | 18 | 37% vs 34% |
| points, 30 m/s, 1 radius | 20 | 9 | 32% vs 39% |
| points, 30 m/s, ½ radius | 18 | 9 | 33% vs 40% |
| points, 140 m/s, 1.4 radii | 19 | 7 | 35% vs 42% |

The whole-hull lead error at these ranges is small, so most of the gain is likely in which part a round hits:
a gun aims at a part, a core or a mount, and a metre or two off puts it on something else.

Gunships gain nothing either way: a Gunship duel at 2 km is settled by a core hit in 7–9 s, and it cannot move
far enough sideways to spoil that.

## Doctrine-only evolution

Three Corvette founders, plain, speed jink (30 m/s) and points (30 m/s, 1 radius), in one population of 24;
only the avoidance fields mutating (`--doctrine targeting=0,approach=0,escort=0,gunnery=0,avoidance=1`, build
weights all 0, `--ships 1`), duels, 40 generations, two seeds; once as stock, and once with every gun's
`fireRange` at 3 so shots are taken where a dodge can spoil them.

- Every run lost the plain lineage by generation 5, and ended all or nearly all on evasion points.
- Each champion against a plain Corvette, then the same champion with `evasion` set to 0, which leaves it
  exactly the plain Corvette:

| Run | Champion | Wins as evolved | With evasion 0 |
| --- | --- | --- | --- |
| stock range, seed 1 | 141 m/s, 1.44 radii | 16–13 | 10–10 |
| stock range, seed 2 | 30 m/s, 0.45 radii | 21–6 | 10–10 |
| `fireRange` 3, seed 1 | 18 m/s, 0.94 radii | 22–9 | 16–16 |
| `fireRange` 3, seed 2 | 62 m/s, 0.83 radii | 24–5 | 16–16 |

At `fireRange` 3 the speed jink helps too, 19–12, and the points founder beats it, 23–8.

## Which stock ships evade

Each armed stock ship against itself, one side evading (30 m/s, 1 radius), 12 seeds both ways round, 1 km radius,
90 s; the beam and lance ships, which nothing in a mirror makes evade, against a gun ship instead. Wins are
evader–plain; damage is what each took.

| Ship | Side push, m/s² | Against | Wins | Damage taken | Evades |
| --- | --- | --- | --- | --- | --- |
| Corvette | 3.07 | itself | 15–9 | 28% vs 34% | yes |
| TIE | 2.00 | itself | 19–5 | 20% vs 44% | yes |
| Fractal | 1.83 | itself | 14–10 | 7.2% vs 7.5% | yes |
| A-Wing | 0.60 | itself | 13–11 | 31% vs 37% | yes |
| Y-Wing | 1.28 | itself | 9–0 | 17% vs 16% | yes |
| Beam Corvette | 2.59 | Corvette | 22–0, from 15–0 | 34%, from 38% | yes |
| Lance Corvette | 2.11 | Corvette | 2–17, from 0–24 | 32%, foe 24% from 0% | yes |
| X-Wing | 1.64 | TIE | 11–0, from 9–0 | 25%, foe 61% from 56% | yes |
| Rail Corvette | 1.23 | itself; Corvette | 7–9; 7–2 from 9–4 | level | yes |
| Gunship | 0.66 | itself | 3–21 | 43% vs 22% | no |
| Rail Gunship | 0.09 | itself | 7–15 | 87% vs 63% | no |
| Broadside | 1.85 | itself; Corvette | 8–16; 20–4 from 23–1 | worse | no |
| Dinky | 1.17 | itself; TIE | 8–11; 0–23 | 55% vs 38% | no |
| Beam Gunship | 0.97 | Gunship | 0–8 | 30%, from 19% | no |
| Catamaran | 0.44 | Corvette | 0–22 | 34%, from 29% | no |
| Gun Platform | 0.60 | Corvette | 0–23 | 22%, from 18% | no |
| Lance Gunship | 0.19 | Gunship | 0–24 | level | no |
| Laser Frigate | 0.68 | Gunship | 1–5 | less taken, less dealt | no |
| Ghost | 0.36 | X-Wing | 24–0 | level | no |

Side push alone does not sort them: the A-Wing gains on 0.6 m/s², and the Broadside and Dinky lose on more.
The Broadside fights side on, so its side is its line of fire; the Dinky is 2.5 m across, so a point one radius
round is no distance.

## Pushing sideways, against points

A second style, `approach.evasionHold` above zero: push across the line of fire flat out on the thrusters it has
where it faces, one way for one to two times `evasionHold` flight times of the gun, then a way drawn afresh,
leaning back towards no sideways speed the faster it goes across and turning back for certain at `evasion`. The
reasoning: a gun leads on how the ship was moving when it fired, so only acceleration during the round's flight
spoils the lead, and a push flipped about 0.3 of a flight after a shot cancels it entirely, so a push should
last at least a flight.

Lead error, 2 km start: a Corvette evading this way is off its lead by 0.14–0.19 radii against 0.09 for points,
and an X-Wing sits 5% broadside against 29%.

Against a plain copy of itself (12 seeds both ways round; evasion 30 m/s, 1 radius or a hold of 1), and points
against sideways directly:

| Ship | Points vs plain | Sideways vs plain | Points vs sideways |
| --- | --- | --- | --- |
| Corvette | 15–9 | 13–5 | 15–6 |
| TIE | 19–5 | 13–9 | 15–8 |
| Fractal | 14–10 | 11–13 | 10–14 |
| Y-Wing | 9–0 | 1–3 | 4–6 |
| A-Wing | 7–17 | 13–8 | 11–12 |
| X-Wing | 2–7 | 8–10 | 5–6 |
| Dinky | 6–11 | 10–4 | 5–7 |
| Gunship | 3–21 | 11–13 | 12–12 |
| Broadside | 13–11 | 14–10 | 6–18 |
| Rail Corvette | 7–9 | 6–8 | 6–9 |

Against gun ships, the two are much alike: a Beam Corvette beats a Corvette 17–0 either way (15–0 without), an
X-Wing a TIE 11–0 with points and 9–0 sideways (9–0 without).

Doctrine-only evolution, as before but with plain, points and sideways Corvette founders: at stock range neither
style was held on to (plain lineages came back, and the champions evaded at 3 m/s or not at all); with `fireRange`
3 the populations ended sideways, but the champions beat a plain Corvette only 19–13 and 18–13, while the points
founder beats it 23–8, the sideways founder 16–16, and points beats sideways 21–9. Mutation pushes `evasionHold`
above zero from either founder, so a population's share is not selection.

In short: points gains more on the agile ships that use it, and costs more on the ones it does not suit;
sideways gains less but costs almost nothing anywhere.

## The band as evasion's range

Evasion points were dropped for the sideways push (DECISIONS.md 2026-11-29), and the push's speed range became
the attack's band of sideways speeds, `tangentialMin` to `tangentialMax`. With no band an attack holds station and
pulls any sideways speed back, so the push settled at its push times a response time, a few m/s; a band lets the
speed range within it.

Sideways push against a plain copy on its stock band, by band (12 seeds both ways round), with the band alone,
no evasion, as a control:

| Ship | Stock band | Band 30 | Band 60 | Band 60 alone |
| --- | --- | --- | --- | --- |
| Corvette | 13–5 | 13–9 | 19–3 | 18–2 |
| Rail Corvette (overhauled) | 4–14 | 15–9 | 10–7 | 10–10 (30: 10–9) |
| Broadside | 14–10 | 23–1 | 24–0 | 24–0 |
| Fractal | 11–13 | 5–18 | 2–22 | |
| Gunship | 11–13 | 12–12 | 12–12 | |

Against a gun ship: a Beam Corvette beats a Corvette 21–0 on a band of 60 with or without evasion (15–0 plain); a
Laser Frigate goes from 0–6 against a Gunship to 4–1 evading on a band of 60, and 0–9 on the band alone. On their own
bands, an A-Wing beats a plain one 13–8, a Dinky 11–7, a TIE 13–9; an X-Wing beats a TIE 13–1 (8–0 plain).
