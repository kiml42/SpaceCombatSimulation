# Space Combat Simulation — Design

A planar, physics-driven fleet-tactics game with deep ship design, built in TypeScript.
This is the successor to a 2017–2021 Unity project, now in its own repository,
[SpaceCombatSimulationUnity](https://github.com/kiml42/SpaceCombatSimulationUnity/tree/master) (§10).

**These are living documents.** Amend them when decisions change, and record the change in
[DECISIONS.md](DECISIONS.md). Their job is to stop already-settled questions from being re-litigated
after a gap — which is why the record is of _why_, not just _what_.

**Three documents, split by why you would read them.** Section numbers are global and stable across all
three, so a reference such as "§12" means the same section wherever it is written — which is why the numbering
inside any one file is not contiguous.

| File                             | Holds                                                            | Read it when                                |
| -------------------------------- | ---------------------------------------------------------------- | ------------------------------------------- |
| **[DESIGN.md](DESIGN.md)**       | Status, §§1–7 and 9–11 — what the game is, how it works, and why | Deciding how something should behave        |
| **[ROADMAP.md](ROADMAP.md)**     | §8 build order; §12 points at the open questions                 | Picking up work, or deferring a decision    |
| **[DECISIONS.md](DECISIONS.md)** | The Decision Log                                                 | Asking why something ended up the way it is |

---

## Status

- **Built and tested:** deterministic maths (own transcendentals), seeded RNG,
  structure-of-arrays body store with generational handles, kick-drift-kick leapfrog
  integrator, gravity wells — fixed, or moved on rails as a hierarchy of two-body Kepler orbits (`sim/rails.ts`, the Binary scene) — state checksums, a uniform-grid spatial index with segment
  and circle queries, swept-segment projectiles with impact reporting, per-blueprint
  engine allocation, kinematic turrets with lead and traverse arcs, parametric modules
  with their scaling laws, blueprint compilation — mass properties, engine layout
  and firing arcs all derived from a layout, with four ships authored to it as validated
  JSON files, one of them built from a repeated wing segment — and ships
  built from those blueprints fighting: flying their layouts to hold an ordered range
  band, training their turrets with lead, and firing salvoes that recoil. A ship
  holds a _queue_ of orders rather than one order, each naming what would finish
  it — the target disarmed, stranded, both, or simply gone — so a plan can be
  given in advance and worked through as targets are put out of the fight. A WebGL
  viewer draws snapshots of all of it — ships, turret bearings, tracers and the wells
  bending them — with pause, single-step, a scrub bar to wind it back and on, marked in each side's colour with what decided the battle — the first shot, a core out, a capital out of the fight, a warhead cooking off, a ram, a side with nothing left to fight with, an FTL probe coming or leaving (`scenarios/battleEvents.ts`) — each mark naming, while pointed at, what happened there (several together where they fell together), a click on one winding back to just before it and picking out its ship, a speed from a quarter to sixteen times or Auto, which runs fast while the sides close and slows so the first shot is a couple of real seconds off, then holds 1x while anything is in reach or has fired in the last 5 s — counting only what is in shot, and a ship under a third the size of the largest in shot slowing it less in proportion, so a dogfight among fighters beside capitals is a detail at 3x — and goes back to 1x once the battle has settled: no armed ship with an enemy left, or 20 s since the fighting with nobody firing, in reach or closing; it never moves the camera (`host/autoSpeed.ts`; the skirmish and evolution pages start on it), and zoom and pan over an
  auto-framing camera, by mouse or by touch (pinch to zoom). A ship clicked or tapped is picked out — the larger of two under the click while the smaller is drawn too small to see, so a click on a carrier does not pick out a fighter on its deck — ringed, a line to what it is fighting with how far off it is written upright on the line just past its ring — or, while it is shown in a window, just outside the window on the side facing its target, clear of the target's — so the figure stays with the ship and in frame while it is, every arc and
  where its guns will fire drawn for it alone, whatever A is set to — until Escape or a tap on empty space; on the evolution page's battles too. Picking it moves the camera only while it is still fitted, never once it has been moved by hand: then Fit (F) does, framing it with what it is fighting and escorting, the asteroid or hulk it is scavenging, and what it is keeping clear of most. Where it or its target is off screen, or under 16 px across and a close-up would show it at least half as big again (`CLOSE_UP_GAIN`), it is shown close up in a window of its own over the view, sized by its ship at one zoom for every window — so the two are drawn to scale, a Gunship's about 150 px and a Corvette's under half that — between 64 and 240 px, all of them shrunk together so none takes more than 35% of the view's shorter side, and then all scaled by the close-up size in the page's menu, 50% to 150%, remembered with A and C: over the ship if it is on screen, and against the edge if not, where the line between the two leaves the view or, with no line in view, as near the ship as it fits, with a pointer towards it, the picked ship's window framed solid and its target's dashed, with how far the target is from it. With several ships picked, one that drops out of the fight or loses its core stays picked, and framed, while its blacked-out tile stays in the strips, and is let go when that goes, and they are all drawn alike, none leading: each is ringed with the way to its target and its orders drawn, with no bands, arrows, arcs of its own or range, and none gets a window, and their target gets one only if they all share it. Clicking a window picks its ship and frames it. Each side's ships are shown live down the view's edges, a tile each by a camera of its own, turned with its ship so the ship always faces in from its edge, right on the left and left on the right — the even sides on the left, the odd on the right, and past five tiles an edge (`MOST_TILES`) a side's commonest design, fighter or not, sharing a tile that shows the least damaged of them, by the mass of what is left of each, and how many there are, then the next commonest, until five are left or every tile is a design of its own; smaller tiles and then a count of the rest when a side has more than fit — and a click on a tile picks and frames its ship, or every ship a shared tile stands for, and Shift and a click adds them to what is picked, or lets them go if they all are; a tile whose ships' robots are bringing in metal from rock or wreckage says how much a minute, over the last 20 s of battle (`render/income.ts`); each tile has a bar along its foot of how much of its ships is left, lit just inside its frame for a moment when they are hit, and a ship out of the fight keeps its tile, blacked out with when it went, after those still in it; T hides and shows them, remembered with A and C, and the view frames between them. Ships well out of a view are not drawn, so a window costs little. Rounds and beams are drawn as light, or with C in the colours of the side that
  fired them, which the evolution page starts with. A, C and the speed are remembered by each page between visits. Every page has a Menu button. Where a page has something to pause or offer, it (☰ Menu) and Escape (once there is nothing picked to let go) open a menu, which pauses a battle while open and holds the way back to the main menu, asking first over unsaved work, its keys and mouse table (`?` opens it there), and on a battle the arcs, shot colours and fleet strips; on the Evolution and Library pages and the skirmish's setup screen it (◀ Menu) goes straight back to the main menu. The Simulator, the skirmish, the campaign and both editors have a full screen button beside it, where the browser allows one (`features/fullScreen/`); full screen lasts from one screen to the next, but the main menu always leaves it. Behind the main menu a battle plays, dimmed and deaf to the keyboard, a stock scene a minute in turn (`DEMO_SCENES`), unless the browser asks for reduced motion. The landing page is the main menu, and there is no bar across the top. **A core's name is painted on
  it when it is built, and never changes**: its builder's side and which of that side's ships the builder is,
  as "Red 5", numbered by which core of the builder's design it is where that design has more than one
  ("Red 5.1", "Red 5.2"). Being paint, it turns and grows with the hull, is written once the core is big
  enough on screen to carry it, and stays however battered the core, whoever now flies it, and wherever a cut
  takes it. A ship is named for the core it is flown from, so a Catamaran's halves are "Red 5.1" and
  "Red 5.2", and once "Red 5.1" has rebuilt its other half, the core it built reads "Red 5.1.2" beside its
  own "Red 5.1". **A core carries a status light**, in its aft corner beside its generator disc where it
  has one: lit in a gun's ready green while it flies anything, dark once damage has put it out, since a core
  stops working well before it is wreckage and its wear, which grows with its damage, gives no step at that point. The light flickers out rather than going dark at once, and a big blast on the selected ship shakes the view as though seen from it, as much as the blast is big beside the ship (`render/drama.ts`); not where the browser asks for less motion, and switchable, and switched off in the pause menu. **The camera carries itself along with what it is watching rather
  than easing after it**, weighting the ships in shot by radius so a fleet action is steered
  by the capital in it; it falls back from the ships still under control to the hulks and then
  to the wreckage, so a fight that ends with every core shot out is still followed; and it
  keeps a shade less than the pace of a ship out past where a settled frame would put it, so
  something arriving at the edge is allowed to make ground towards the middle before the
  camera matches it — how far out a ship sits being measured to the nearest part of its hull,
  so that a ship wider than the view is held still wherever on it the camera has been zoomed. Each ship also carries an arrowhead in its team's colour, which
  fades in as its hull becomes too small on screen to read, so that zooming out to see a
  battle does not lose the small ships in it or which way they are facing. Under 4 px across
  (`SKIP_BELOW_PX`) a ship is its arrowhead alone, and anything without one is not drawn, though its gun
  arcs, plumes, shots and beams still are where they can be seen. The arrowhead is for a fighter,
  a square for a ship that pushes much alike every way, and for any other ship a hull with a pointed bow,
  a little larger, placed with the ship at the middle of its area (`iconShape`). A fighter, hull and arrowhead,
  is drawn a shade darker than its side's ships, aboard a carrier or not, so it stands out on the pad and
  hull it lands on, which are in its side's own tones. **What the picture asks
  about a ship is whether it is still in the fight, not whether it was built to fight**: a hull with a sound
  core and neither gun nor engine is still a ship, so it is framed and drawn in its own colours, where asking
  whether it could fight drew a whole generation of engineless craft as wreckage and left them out of shot.
  Grey, and framed only with the hulks, is for a core that is out, or for a ship that set out with a gun or
  an engine and has lost them all, or the stores to use them. A severed piece gets no arrowhead at all, nor does a grey ship under 150 t (`HULK_ICON_MASS`, below an intact Y-wing), which is framed with the wreckage too, so a dead swarm of fighters and torpedoes stops reading as a live one; nor does a ship riding another's hull, or a fighter parked on its pad. An arrowhead points the way its ship's core does, which is not always its body's way: a ship that has docked with another keeps the frame of the hull they shared. A ship editor on a second page of its own draws a layout
  through that same renderer and reports what it bought: mass, inertia, how long it takes to turn
  about from rest on full torque, the acceleration available in each direction — as figures, and as a pair of
  envelope curves, what a layout can use while holding a heading in blue and, past it, all it can push each
  way if it lets itself turn, shaded towards red by how hard, the ship burning its
  engines as it would to push whichever way the pointer is over them, with curved arrows round its centre of
  mass as opaque as any turn that makes is hard, and a dotted third curve for how much of its fuel's worth
  each holding push gets — and each turret's calibre, rate of fire, muzzle
  speed and arc. Modules to add are tiles down the left (`AddModule`), all one size, each with a
  picture of the module at the size a click would add it (`thumbScale`: its longer side grows with the square
  root of its share of the largest shown, from a floor, so a bigger part looks bigger and a small one is still
  made out) and that size in metres. The selected module's settings are a panel of their own on the right,
  next to the design's, shown only while something is selected, and folding away to a strip for more room and out
  again when something else is. Where the view is tall enough it lies over the view's top right and ends above the
  firing and thrust rosettes, so they stay where they are and the view keeps its size; on a shorter view it is a
  column beside the view, which holds its left edge still as the column comes and goes, so the ship does not move
  under the pointer. **Clicked**, a module goes on the hull
  where its kind belongs (`editor/placing.ts`): an engine behind, a forward weapon, claw or warhead at the bow, a
  turret on one side and anything else on the other, onto the nearest face there that takes it, the way a drag
  onto the hull puts it; the first module of a ship goes at its origin. **Dragged** from the list onto the
  drawing, it goes where it is let go of, onto the hull as a drag of a module already there does, and is not
  added if let go of off the drawing. Either way it is sized for the ship (`sizedToShip`): as big as the module of its kind last selected, or
  else the last of its kind on it, or with none at its usual size scaled as though the ship were finished but for it — by the square root of the
  ship's module area against 196 m², about a stock corvette's, rounded to 1, 2 or 5 times a power of ten — so a
  turret on a bare core comes at a fifth of its usual length and width, and on a ship built out with structure and
  tanks bigger. It is the same size at any zoom; a pad, port or slipway, sized for the craft it takes, and
  anything on a blank ship keep their usual size, and a robot bay always has room for a robot. Each side is then rounded (`neatSides`) to a multiple of
  twice every grid step the module would be laid out on by hand, so both its edges land on the grid: a 1.5 m
  side comes as 1.6 m, on 5 cm grids and finer. Every weapon's usual size is 4×3, so none arrives bigger than another; the tutorial asks for weapons a fifth of the ship's area, not its mass, since one weapon is far heavier than another of the same size. With an assembly selected it goes into that assembly, and so into every copy. Modules are
  clicked to select, dragged to move — a single module **onto the hull** (`editor/hullSnap.ts`), against the
  nearest face of what can be welded to that takes it without an overlap, by the part of it that welds (an
  engine by its machinery, not its bell), sliding along that face to where the
  pointer holds it, half of the shorter of the two sides always in contact, and lining up with either end, the middle, or a neighbour standing on the face, so it goes
  into a corner against two sides; it keeps the way it faces wherever a side of it lies flat there and it fits,
  and otherwise turns — anything with a facing (an engine, a gun or turret, a claw, a port, a slipway, a
  warhead) to go on by its back, facing out, and anything else as little as it takes for one of its sides to
  lie flat against the face; and on a snapping grid a tenth of the grid drawn
  on screen — so the step follows the zoom, from tens of metres on a Star Destroyer down to centimetres on a
  drone — for a selection of several, an assembly, a module out of reach of the hull, and a module zoomed in on
  until its narrower side fills two fifths of the view (`GRID_FROM_VIEW`), the corner saying which a drag will do — sized by dragging a corner
  or an edge with the opposite one held still, or with Shift held about its middle; a module whose middle
  is on the centre line, square to it, is sized about the line across it without Shift, so it stays on it, unless Ctrl holds the opposite side still — carrying whatever sits against the moving face along with it,
  unless Ctrl is held — and turned by dragging the turn arrow (a curved arrow with a head at each end) beyond the bow, while two touching modules selected
  together get a bar on their shared face that grows one as it shrinks the other, and an engine or hull gun
  gets the same bar across the end of its bell or barrel, which sets how far that reaches without touching the
  block; a tick box turns a piece of
  structure or a tank into a **triangle** — the wedge filling its own box to start with, each of whose three
  corners is then dragged on its own while the other two stay put, and which squares off again into the box
  its corners fitted. The part list also offers each part that can be one as a **wedge**, arriving as its box
  with the top right corner cut off. A drag lands on what is already drawn as readily as on the grid: a move, a resize or a
  corner within a hand's reach on screen of another module's corner or edge goes exactly onto it; a face being
  sized lines up with any other module's edge parallel to it within that reach, touching or not, with a dashed
  guide drawn to what it lined up with; the ship's **centre line** is drawn faintly across the whole view,
  brighter while what is dragged is on it, and is landed on like an edge — a move puts the selection's middle
  on it before either side against it, in a slide along the hull too, and a face being sized lands on it or
  where the module comes to be centred on it — and a facing
  lands on an angle the design is already drawn at — a module's own, or a wedge's hypotenuse — and on that
  angle's square, as well as on the fixed increments. Every snap is escaped by holding Alt —
  with the rest of their values typed into a panel beside the module's own mass,
  capacity, armour and gun — its kind among them, swapped for another in the same space and facing the same
  way, so a gun made an engine has its bell where the barrel was — and a selected engine burns and a selected gun fires at the
  rate its own figures claim, and a selected hangar opens its door and throws its craft out at its catapult's speed, shutting
  the door behind it, then, for a craft that would come back aboard, opens it again and takes it back in (the wait between
  launches cut short), its launch track and its pulse showing as in a battle; unselected, a hangar's craft lies ghosted
  in front of its door, and its berth lights show how many it holds and sets out with; a module can be duplicated into a shared part placed
  twice, and a part taken out of its assembly, leaving a separate copy beside every copy of it, or one copy of an assembly dissolved into
  the modules and assemblies it is made of while the others stay linked, with position, dragging
  and deletion belonging to the copy and everything else to all of them; several modules or assemblies can be
  picked at once and made into an assembly, nesting any assemblies among them, or added to the last assembly
  picked — never into itself — a module added with an assembly selected going into it at
  its origin, and one selected alone turned by a turn arrow of its own about that origin, and an assembly is then
  placed again and reflected
  to build a symmetrical ship out of one side and a mirror of it — in one step with Mirror, which places the
  reflection across the frame it sits in, and on a module makes it a shared part with a reflected copy, or in
  mirror mode, where every module added goes into one assembly placed at the centre and reflected there and never
  picked as an assembly, its left side the original and its right the reflection, a module put or dragged on the
  right written as its twin on the left, one centred on the centreline being single, a loose one dragged off
  it joining a side, and a reflection that lands on a loose module much like it replacing it — and clicked, dragged
  and added to as one thing, carries a name of its own, and is placed in a row or round
  an arc by a count and a step rather than by placing it again and again, the step set by a square and a
  turn arrow on the row's second copy, which move and turn it;
  every problem with the layout is listed rather than enforced — including a module
  that is attached to nothing, which a ship is checked for by tracing every module back
  to the first one through what it touches — and each module a problem names is drawn
  in red on the ship, so the list says what is wrong and the picture says where. Listed, but not let out: a
  design with a problem cannot go back to its fleet or into a battle, nor a fleet with one (ships overlapping,
  or a design it carries that would not fly) into a battle, since a design no ship flies cannot be reached to be
  fixed. Undo and
  redo run throughout. Ships are opened from the built-in library or from browser
  storage, saved back to it, and exported and imported as blueprint files.
  **Every placement has an id** (`ModuleSpec.id`, `AssemblyInstance.id`), unique in its blueprint and kept
  through every edit and every mutation, so one version of a design can be matched module by module to the
  next, for refits (§8 step 12). Nothing hands them out one site at a time: a blueprint read from a file, and
  every version the editor keeps and evolution breeds, is settled (`settleIds`), every id already unique
  kept, and one missing, or repeating one met earlier in the layout and then each assembly, given the next
  above any in it and in the version it came from — so a copy is new and its original keeps its id. A
  module's key (`moduleKeys`) is the ids down its path through the assemblies and which copy of each, so
  each drawn copy of a shared part has a key of its own. **The editor shows a refit**: once the design
  differs from what it was when opened, it tints green what a ship built to it as opened would have built
  if refitted to it, draws dashed where they stood what it would take down, and says how many of each, and
  whether it could be refitted at all, or never finished for want of a robot bay (`refitPlan`, matched as
  `Ships.refit` matches). Redesigning a ship in a battle, it goes from the ship as it is: a part ordered but not
  yet built, or shot off, is one it would build. There it also shows how much of the metal aboard the refit
  uses, all told, as a skirmish shows a budget, and warns, among the design's own
  warnings, of metal lost with a hold that comes down, of too little to finish it, or to keep its main guns firing for half a minute (`refitMetal`). A panel in the
  view's bottom left says what the view draws over the ship: the refit, shown or hidden — hidden to begin
  with — and which firing
  arcs, cycled as A cycles them.
  **Doctrine is edited there too, and is meant to be ignorable**: a section that stays shut, on a weapon for
  what it shoots at and on a core for what its ship does, saying while it is shut only whether this is the
  archetype's own doctrine or how many numbers have been changed. Every box is empty over a placeholder of
  what would happen anyway, so stating nothing is the ordinary case and clearing a box takes the statement
  back out of the blueprint rather than freezing a number into it. A weapon is not offered the one field
  only a hull reads, nor a hull the four only a gun reads. Each page
  builds to one self-contained HTML file.
  A shot's path through a ship is resolved to the modules it crosses, in order,
  with the face each is entered by — the geometry both halves of the damage
  model are built on, and the first thing the bounding circles the broad phase
  stops at cannot answer. **Rounds and beams land on that hull**: the circle is
  the broad phase's question and a module's face is the answer, so a shot
  through the empty part of a ship's circle carries on to whatever is behind it,
  and one that lands reports the module it struck and the face it came in by.
  **Terminal ballistics is built on it**: de Marre's
  perforation law, obliquity as line-of-sight thickness and a critical angle,
  deciding perforate, embed or deflect from a round, a plate and the angle
  between them, and returning the residual speed and the energy the plate took.
  `sim/math.ts` grew the deterministic `exp`, `log` and `pow` the law needs.
  **Hulls are solid**: ships meet each other module box against module box, and the impulse that comes
  out of it shoves them apart and sets them tumbling. What a ram _costs_ is not modelled yet — a
  collision trades momentum and does no damage.
  **The damage model spends what it returns**: a round walks the modules along
  its path, each taking the energy its armour stopped, until it embeds, skids
  off or comes out the far side — at the speed it moves against that hull, the hull's own
  velocity and spin where it meets it taken away, so crossing a long hull takes time and a round
  overtaking a hull strikes softly. **A round that goes through a module breaks up going in** (`debrisPieces`, `breakUp`): it
  goes on from that face as debris, its mass shared between the pieces, in a cone about the way it was going,
  through the module it broke on and on through the hull. Whether it breaks, and into how many, up to 4
  (`DEBRIS_PIECES`), is by its size and speed: not below 300 m/s (`DEBRIS_BREAK_SPEED`), nor into pieces
  under 2 kg (`DEBRIS_LEAST`), and more the more of its energy the plate took and the faster it struck, shock
  alone counting fully at 3 km/s (`DEBRIS_SHOCK_SPEED`). So a Dinky's shot never breaks, and a rail slug breaks
  again at each layer while its pieces stay big and fast. The cone is as wide as the speed the plate took out
  of it sends it sideways against the speed it kept (`debrisCone`, up to 60° either side): one that only just
  got through spreads wide, one that went through with little lost stays narrow. Debris too small or slow to
  break wears a quarter of itself away at each module it goes through, into that module (`DEBRIS_ERODE`); it
  flies half a second at most, and once out of the hull it came through does not strike it again; a beam pours its power into what it is burning
  through, a fifth of it taken in and the rest reflected or radiated away (`BEAM_ABSORBED_SHARE`, a stand-in
  for heat). **The outer face of each hull it meets reflects some of what it stops**, a tenth head on
  (`BEAM_REFLECTANCE`) rising to all it does not take in at grazing, as a dimmer beam of its own that can
  land on anything, the ship that fired it included, bounce again, and is not followed below `MIN_REFLECTED_POWER`
  or past `MAX_REFLECTIONS`; the reflection comes out of what would have been radiated, so a hit does the
  same damage either way. A beam bores deeper as it destroys: **a module burnt past breaking is holed**, and lets more of a
  beam through the more of it has shed, up to half (`FLOOR_TRANSPARENCY`) once it is down to its floor,
  each module in turn taking its share of what is left and the next getting the rest. What gets through the
  last module goes on out of the hull to whatever is behind it, in the same way, so a wreck screens what it
  guards by halves rather than wholly, and a beam held on it goes on burning the plating it has broken. A module that has taken all it can
  stops working and goes on stopping shells, so a battered ship is sluggish and
  quiet rather than lighter, and a ship that can neither move nor shoot drifts
  as a hulk. **Damage sheds mass**: a module has lost a tenth of its structure and fittings by the time
  it breaks (`SHED_AT_BREAK`), and goes on shedding at that rate under further damage until it has lost
  half (`SHED_FLOOR`). The hull is lighter to push and to turn by what it shed, its centre of mass staying
  where it was, and what was shed is counted as discarded, momentum and angular momentum with it. The
  metal each module has shed is what repairing it will put back (`Damage.shedAt`). Hits and gun muzzles flash on the canvas, and wrecked modules are drawn as wreckage. **The picked ship is heard as a microphone on its hull would hear it** (`M`, or the menu; off until turned on): space carries no sound, so only what reaches it through the hull is — its own engines (a rumble for big ones, hiss for small, a knock as each lights or shuts), its own guns firing and beams drawing power, what strikes it (a clang at a plate's modes, a crash and grind for a collision, a sizzle for a beam), fuel venting from holes, and modules giving way. Each is quieter and duller the further across the hull from the flown core it is, panned to the side of the bow it is on, and timed to the step it happened in. All of it is synthesised from the impact log and the snapshot (`render/hearing.ts`, `host/shipSound.ts`), so nothing is heard that did not happen.
  **An engine is a weapon at close quarters**: a plume reaches back a fixed number of its own nozzle's
  widths, further for machinery that feeds it harder and for a bell that collimates it, though a long bell's
  narrow throat passes less to carry, so a flame reaches furthest from a moderate bell, and a big
  engine throws a long flame and a cluster of nozzles throws short ones. How fiercely it burns — its power
  over its area — is drawn as its opacity, fading to its tip as its bite does. Whatever stands in it burns — its own hull if a nozzle was pointed into one, anything that drifts
  behind a burning stern if not. It is the same flame the renderer draws, so what is on the screen is what
  is doing the damage, and it shoves as well as burns. An engine can also be _meant_ as one: an engine
  ticked as a weapon in the editor lights up by itself when an enemy is close enough behind it to take a
  real share of the flame, and the hull pays for it in the push, which the rest of the layout spends the
  step cancelling. An engine that fires part of its exhaust into its own ship gets no thrust for that
  part, so a buried nozzle is a weak engine rather than a free one, and the editor says so beside the
  engine that is paying.
  A weapon engine counts as armament to doctrine: a ship with one is not a hulk, and its reach includes
  the inner half of the flame, where the burn is worth firing — so a craft whose only weapon is an engine
  closes to where it burns rather than parking against the hull or sitting out at the plume's tip. The
  `torchRun` scenario is the demonstration: small Torch ships with a big engine on the bow close fast on a
  laser frigate, planning to stop against its hull on that engine, and the burn that brakes them scorches it
  and then shoves them back out, so they hit and run without any rule saying so. A torch points its whole
  hull at the frigate's centre, so most of its flame lands on armour; the engines and point defence it
  catches go quickly, which is what aiming a hull at a chosen part will make deliberate.
  **Hulls come apart, and it takes a blow to do it.** A ship is held together by welds derived from where
  its modules touch, each rated by its section. Damage decides how much of a weld is left; what spends it
  is the impulse that has to cross it, so a hit on an outlying module takes it off and the same hit
  amidships takes nothing. A round also cuts the welds it passes through, no more of them than its
  energy could, which is a gun shearing a wing off at the root rather than knocking it off. A beam carries no momentum, so nothing it does can _tear_
  anything: what it does instead is boil along every seam its tunnel crosses until one of them is gone,
  and whatever that seam was holding is then simply no longer attached. What comes away is a body of its own with its share of the momentum, the spin
  and the scars — a piece of ship with no core controlling it, which collides and takes damage like any other hull.
  **Torn metal hooks.** Two bodies meeting slowly, with a module on either torn past `RAGGED_INTEGRITY`,
  become one body joined by a seam. A ship can end up towing a wreck, but it commands nothing across a seam,
  and nothing past a ragged module of its own either. Two ships hooked together both ride the one body, each
  flying and fighting with what it brought, so they pull against each other until the seam goes.
  **Craft carry a doctrine, and fight without being told to.** A blueprint can hold a block of named
  numbers saying what its craft picks a fight with and how it wants to fight it; a ship with an empty
  order queue chooses a target through a stack of preferences — what is close, what can still shoot
  back, what can still get away, what is its own size, what is coming at it, and what it is already
  fighting — and closes to a range that is a fraction of what its own guns are good for. A ship still
  worth shooting at earns neither of the first two if it is only _nearly_ a hulk, which puts it behind
  every live one without a rule saying so; a ship that is a hulk outright — no working core, or no guns
  and no engines — is dropped from the list before it is scored at all, both a chooser's own target and
  each of its mounts', because a hulk can never be finished off and a fleet with nothing better in range
  would otherwise park on one forever. A chooser that is itself one stops choosing: with no main gun and no engine that can burn, it holds no target and covers no friend, a ram it had begun included, until mended or restocked; with no mount of any kind left to fire either, it shuts down altogether, flying and aiming nothing, as a hulk's controls do. A torpedo spent on the way in stays armed and coasts on. What size of target a craft goes for is a ratio to its own mass — one meaning
  "something my own size", which sends a fighter after fighters and a capital after capitals without
  either being told. An order given always outranks it, so doctrine is a fallback and never
  a second voice — for the ship and its main battery. **A secondary mount ignores orders** and picks by its
  own doctrine, so a close-in gun goes on swatting whatever is about to hit the ship while the hull is
  ordered onto something big. How it closes is doctrine too, down a stopping curve: it speeds up on `accelerate` of
  the thrust it has towards the band, holds `approachSpeed`, and starts braking where `brake` of what it
  has the other way will just stop it at the edge — both read off the layout in the heading it is
  holding, so a hull that keeps its guns on target brakes on its retros. The `standoff` scenario is the evidence: two fleets a kilometre apart, not one order
  between them, and a battle anyway.
  **Every mount picks its own target**, through the same preferences the hull uses but from the mount's
  point of view. **It fires at nothing beyond its own reach**, which is a limit rather than a preference
  and which an order does not repeal — but it _tracks_ such a target, and one outside the arc it can train
  through, so the barrel is already on it when it closes or comes round. What it can fire on now always
  outranks what is in reach but behind its own ship or out of its arc, and both outrank what is out of
  reach. Reach is against what it will fire on: the whole ship, or the part it picked if its doctrine minds
  what it hits. The same distance bounds the check for a consort in the line of fire, since a friend beyond
  where the shot goes is in the way of nothing.
  **A rock is in the way at any range.** How much a target behind an asteroid is worth less for being hidden is the
  doctrine's `sightWeight`, and a mount does not fire while a rock lies across its shot short of the target.
  Checked against each rock's bounding circle rather than by a cast: there are few rocks, and a round spent
  on one is wasted however far down the line it is.
  For the ship, too, an enemy behind a rock is worth less by its `sightWeight`. Point defence wants that high, or it
  watches a ship it cannot hit while torpedoes come in.
  **A ship whose target is behind an asteroid orbits it** (`orbitWeight`): round the short way towards the
  target, at its present distance, at the speed that holds that distance in the rock's pull, so it coasts round
  on a free orbit rather than burning to hold off; round a rock with no pull, at the speed it has. Blended with
  the approach rather than replacing it, and as loud as the rock is deep in the line, so it gives way to the
  approach as the line clears. A ram does the same, and while a rock — or, for a ship that is not a fighter, a
  friend's hull — lies across its line it keeps the speed it has rather than adding to it.
  **A ship sharing a body is where its own modules are.** Hooked to a friend or welded to a rock, its body's
  middle is somebody else's: it is flown at, ranged on and judged by the size of the modules it works, and a
  mount aims at one of those rather than at the middle of the whole. The check for a friend in the line of
  fire asks whose module the shot meets rather than whose body, out to the target itself when the target
  shares one, since a friend hooked to it is no passer-by. **An enemy hooked to a friend is shot at
  carefully**: only with the barrel on the enemy's own part, never along a line that crosses the friend, behind
  the target or in front, and with shells fused for impact rather than to burst short over the friend.
  **Rounds scatter** (`sim/scatter.ts`). Each leaves at a random angle off its barrel, a bell curve cut off at
  three standard deviations. Its width is the gun's own scatter (`GunStats.scatter`: half a milliradian, plus one
  for a 50-calibre barrel and more for a shorter one, so 1.5 m at 1 km), up to 8 more as the gun is shot up. A gun narrows its firing cone
  by its scatter, and gives a friend beside its line of fire room for it. Beams, lances and warheads do not scatter.
  **A round also takes the swing of its barrel**, the muzzle's speed as its mount turns, so one fired while the gun
  is still coming round is thrown the way it is swinging. A gun's lead allows for the hull's turn and for the
  swing of following its target, and not for the rest, so a settled gun loses nothing by it.
  **A gun's reach is a property of the target as much as of the gun.** Against something that does not
  manoeuvre the solution is exact, scatter aside, and the round merely takes a while. What
  spoils it is the target changing velocity after the trigger, and the spread of where it might then be
  grows as `½·a·t²` — so a shot is worth taking while that cloud is still smaller than the target and not
  once it is bigger. Setting the two equal gives the flight time worth taking, `√(2r/a)`, and the muzzle
  velocity turns it into a distance. A big ship is therefore worth shooting at from far further off than a
  small one — twice the radius is `√2` the range — which is why a fighter has to close and a capital does
  not. **A gun firing faster than a round a second settles for less than a sure hit** (`chanceWanted`): one hit a
  second is enough, so one firing ten a second takes a chance in ten. Past the sure range the chance falls as the
  square of the range, so it reaches further by the square root of its rate of fire, and its firing cone widens to
  everywhere its rounds have that chance, past the edge of the hull only by half the ground the target's push could carry it. A slower
  gun, or a beam, still waits for a sure hit. **Every gun leads a target's push**: it counts on three quarters
  (`PUSH_KEPT`) of its acceleration across the line of fire lasting until the round lands, and does not try to tell evasion from any other
  manoeuvre. How hard it pushes is what can be seen of it (`sim/swerve.ts`), not what it intends: how its velocity has been
  changing over about the last quarter second, less the pull of gravity, which bends the round too. **A bursting shell is measured against what its fragments cover rather than against the hull**, since
  it need only arrive near the target: fragments radiate from the burst, so `m` away the `n` of them are
  spread round a circumference of `2πm`, and one still meets a target of radius `r` while the gaps between
  them are no wider than the `2(r+w)` it presents to a fragment `w` across — `m ≤ n(r+w)/π`. A shell split
  into more, smaller pieces therefore covers more ground and pays for it in what each piece carries. It is
  capped by where the fragments have got to by the aim point, the burst speed over the fuse, so a long fuse
  only spreads the same metal thinner rather than buying reach; and it is never less than the target itself,
  so a burst is a bonus and never a penalty. Without it a gun firing at something fighter-sized concludes it
  must be nearly on top of it, when its shells would in fact be bursting in the fighter's lap. The assumed evasion `a` is a statement about the class of thing being shot at rather than a
  measurement of it, since a gunner cannot know what an enemy has left in its engines; it is set a little
  above what the shipped fleet manages, which errs towards holding fire. **Where there is no target there
  is still a nominal reach**, for a pilot deciding how close to fly and an editor drawing a ring round a
  ship it has never fought: the doctrine's `preferredMass` already names the sort of enemy expected, as a
  multiple of the chooser's own mass, and a hull of `n` times the mass is taken to be `√n` times the
  radius. That last is an approximation — across the shipped fleet the implied constant spans a factor of
  three, mostly because a long thin hull has a large bounding radius for its mass — but it is an
  approximation in service of a nominal figure, and the real reach is worked out against the real target
  wherever there is one. **The pilot flies to its main battery's reach.** Any weapon — a gun, a beam, or an
  engine marked as a weapon — is _main_ unless marked secondary, and only main weapons count, both for how
  close it flies and for whether it is still armed. So a capital that has lost its main guns knows it, however
  much point defence it has left, and enemies weighing `armedWeight` and its own `ramArmed` see it the same
  way; a piece broken off with only secondaries is disarmed, and a carrier can have no main armament at all.
  _Main_ only steers the ship, though: **a battle's decision counts any weapon** (`Ships.canShoot`), so a ship
  with a secondary gun that can still fire is still in the fight, and a carrier that can build a fighter with
  any gun is armed.
  **Running dry counts as being shot out**: a gun without a round's metal on its piece of hull, or the fuel to
  finish reloading, is not armed,
  a beam recharging is not armed unless its piece's batteries, and what its generators make in a cycle, cover
  the rest of the shot, and an engine without fuel on its piece does not make it mobile. Only empty is not
  reason enough to ram, though: a fighter goes on counting empty guns as working while a friend has a pad
  it could rearm or recharge on.
  **Where the main guns bear is which way round it fights**:
  of the bearings off its bow, the pilot holds its target on the one its working main guns bear on most —
  a gun bearing only where it may fire, so a turret that can train to the bow past the one in front of it
  does not count there —
  less doctrine's `turnBias` for every half turn it is from where the target already is, so a Star Destroyer
  fights on whichever beam is nearer and turns the other to the enemy only for enough more guns to pay for
  the turn. The battery is pointed where its shot will meet the target, led by the harmonic mean of its guns'
  muzzle speeds (beams and flames arrive at once and lead nothing). Where a main gun that cannot train right
  round is after a part of its target rather than the whole of it (its doctrine's part weights), the battery
  is pointed at that part, led as the gun leads it: a lance after the enemy's guns points its bow at them,
  not at the middle of the ship. Where the guns bear on the ship's main
  thrust axis — the way its layout pushes hardest — or bear everywhere, it holds the target on that, so a
  ship with turrets that train right round flies at what it is fighting. The editor draws each best bearing
  out to the band and lists it. **It turns from its guns to its engines when doctrine says the push is
  worth more**: `burnWeight` scores the share of the change of velocity it wants that pointing the thrust
  axis along it makes before holding the guns on would, the turn included, against `rangeHold` for keeping the
  guns on target, all of it within its main guns' reach and falling away beyond, so the further out it is the
  longer it has to turn back; nothing for a ship with no main gun. **With nothing to point its guns at, where
  its bow points is the helm's alone**, for its best push, wherever the change it wants is worth turning for:
  on a waypoint or a course, escorting with no enemy about, or waiting. Small corrections it leaves to its
  other engines, so a craft on station does not weave. Docking, landing and gripping still face as they must,
  and an order with no target still holds its heading. A defender weighs turning to
  its charge's attacker the same way, rather than only once on station. Neither side counts thrust past
  what the pilot asks for, so a ship whose guns-on thrust already gives that never turns, and when dodging is
  most of what it wants only what each makes before the near miss counts, so it sidesteps rather than flips.
  The more it wants to change, and the further out it is, the more readily it turns, held either way by a
  margin so it does not flip back and forth, and it starts to turn only when turning makes at least a quarter
  of the change sooner, staying turned while turning is worth anything at all. How much turning buys is
  the helm's to say (`burnGain`, §4), from the push it has left rather than the mains it was built with; once
  turned, where it faces is the helm's, which spins a hull that cannot hold a heading. So a ship whose one
  big engine is its weapon closes bow first and fights stern first, braking on its flame. **A craft coming in plans to stop by the middle of its band**, not its edge,
  gliding on past the edge while it is still closing and braking across the band's width: a wide band is room
  to manoeuvre gently. It turns to burn to brake only when it is coming in too fast for its guns-on thrust to
  stop it by then, allowing for the pilot running a response time behind its curve, and that gets it there
  sooner, the half turn and the turn back included; it is held to that plan once on it. So a Corvette keeps its
  guns on target all the way into its band, which also means two set out alike shoot each other's cores out
  together. `burnWeight` is 2
  by default. **A ship may attack on the move** (`tangentialMin`, `tangentialMax`, m/s, both 0 by default,
  which comes to rest at the band): it holds its sideways speed relative to what it is attacking between the
  two, going round whichever way it already is. Out past the band it flies the line that grazes a circle at
  the band's inner edge, so it comes in aiming to miss with its speed sideways by the time it is in range,
  closing faster than that far out only as fast as it can still slow to it. In the band it circles if it has
  the speed and its thrust can hold the turn (v²/r) at it, and otherwise carries on through on a pass, pushed
  out only once into the inner edge's fade; out past the band, the same line points it back, and on that run its guns wait for its mains
  (`rangeHold` does not count), so it turns and burns for another pass. Whether it circles or makes passes
  comes from its build and its speed, not a setting: the `circling` scenario has a Dinky at its own pass speeds circle a Corvette
  and `passes` a fast-set Dinky make passes at one. Only an attack: a ram, a dock and an escort still close
  to rest. The stock fighters attack at 20–60 m/s. So a ship with an enemy on each beam fights both, and a gun that cannot reach what its ship is
  fighting fights what it can instead of sitting pinned against the edge of its arc. A further preference, for what the ship as a whole
  is fighting, is what keeps a broadside concentrated without tying it together; an order given is still
  obeyed by every mount that can train on it. **A mount acquires targets at a fixed interval**, and so does the
  core for its ship: for a mount half a circle of traverse plus a firing cycle, which is what it costs to
  swing onto something new and get a shot away, and for a ship by its mass, each from 0.25 to 4 s. It is a
  limit of the hardware rather than a choice, so nothing in the fight shortens it: a mount whose target is
  gone, or out of its arc, waits for the next like any other. **A gun or a core can be built with a shorter
  one** (`targetRate`, a whole number from 1 to `MAX_TARGET_RATE`, 8, that divides it; the editor lists the
  intervals), the quickest core still working counting for the ship. What is left of a step is carried over from one look to
  the next (`nextLook`), so every rate is quicker on average even on a fighter, a few steps apart. Each step past 1 adds 1 to its
  complexity, so it takes longer to build and mend. **A weapon starts from its archetype rather than from its ship**: a turret, a beam
  turret, a hull gun and a hull beam each have a doctrine of their own, so a ship drawn without a doctrine
  number on it still fights sensibly — a beam turret after what is small and quick, a hull gun after
  something worth the shell. **A mount can carry targeting preferences of its own** on top of that, written
  beside it in the blueprint as only what it wants differently from its archetype, so the gunship's
  side guns go after the smallest thing coming at them that they can see while its bow gun fights its
  own weight class. What ties a fleet's guns to the fight its ships have picked is one preference rather
  than inheritance — a mount would rather shoot at what its ship is fighting — and it is strongest on a
  hull weapon, which the hull has to be pointed at something anyway. Everything a mount asks is measured
  from the gun rather than from the hull it is bolted to, which is both the truth and what leaves a pair of
  beam guns taking a threat each rather than both piling onto one. A hull's own doctrine answers a
  different question — which ship to fly at — so the two halves no longer have to be written as one
  compromise.
  **A gun holds its fire rather than shoot through its own side**: a straight cast from the muzzle at
  this instant, ignoring everyone's velocity, out to a moment of the round's flight for a gun and the
  whole length for a beam — which arrives instantly along all of it. What it is shooting at is never in
  the way, whoever's side it is on, and neither is wreckage. Whether it matters is a question about
  formation: fleets meeting line abreast have their friends beside them, and the `column` scenario is the
  same fleets in line ahead, where the opening ten seconds go from twenty hits on one's own side to none.
  **A doctrine also says which part of a ship to shoot at**, as a weight per kind of module. The default
  is the core first, then guns, then engines, and structure worth nothing at all: a ship whose core
  is out has stopped fighting altogether, one that cannot shoot has stopped being a threat, one that cannot
  move has stopped being a problem, and cutting plating stops a ship doing nothing — so no weapon aims at
  it, and a hull with nothing else left standing is one every weapon turns away from.
  Picking a part costs accuracy — a part is a smaller thing to miss — so a fleet trades fewer hits for
  hits that matter, and a core is the smallest and best-buried target of the four. It is also amidships,
  which is where the seams are: aiming there cuts spines, so hulls come apart far more often than they
  did when everyone shot at the guns. A doctrine that would rather not choose sets all four weights to
  zero and shoots at the ship. **The sign of a weight says which of three things it means**: above zero is
  destroy this, zero is leave it alone, and below zero is mind not to hit it. A module rated zero is never
  aimed at and does not keep a ship on the list — a hull with nothing else standing stops being a target,
  and the mount finds another or trains back to its rest bearing, because a hull is its modules and firing
  at the hull would be firing at what was passed over. Below zero adds care at the trigger: the mount stops
  firing at anything on the hull and holds until the part it chose is under the muzzle, so a stray round
  does not land on the thing it is sparing. **That last one is for wanting a beaten ship rather than a dead
  one** — more of a hull left to harvest, or a ship a player would rather disable than cut in half — which
  is a campaign's concern rather than a battle's, and it is paid for in rate of fire, since a mount waiting
  for one part is a mount not shooting at the rest. **It is a mount's to say and not a hull's**, since a ship chooses a ship and
  only a gun chooses a part of one. **Among parts of a kind, a doctrine can also prefer the bigger, the
  longer-ranged gun, the gun pointed at it, or the one with least left to take** (`largePartWeight` and its three
  siblings, zero by default): each scales the kind's weight by how the part measures against the best of that ship's,
  so they order a ship's guns among themselves without turning a refused kind into a target. Away from the default is where crippling beats killing: the Dinky's gun
  puts engines first, because a fighter that cannot destroy a capital can still strand one, and a beam goes
  for a ship's guns and engines because it arrives where it is pointed and can afford to be particular.
  **A weapon fires when its shot would land on what its doctrine asked for**, which is the target's own
  angular size rather than a fixed tolerance: a gun no longer waits to be trained on the exact centre of a
  capital it could not miss, and a fighter with five degrees of traverse gets its shots away. **Which thing
  has to be hit is the doctrine's own refusals rather than a setting beside them**: the question is whether
  the shot would land on something the weapon is allowed to shoot at, and a mount that has refused nothing
  is allowed to hit any part of that ship, so anywhere on the hull will do — the whole ship's cone, about
  its middle, whatever part it is aiming at. What counts as the ship is **its hull as presented along the
  line of fire** (`presentedAspect`, tabulated per design at 64 bearings), not its bounding circle: a long
  thin ship seen end on is only its width, and a lopsided one's cone sits over its hull rather than its
  centre of mass. **That cone narrows with the flight time**: it is what the
  round can hit (that span, widened by a burst's reach for a shell) less how far the target may have jinked
  before it arrives (`EVASION_ACCEL`, ½·a·t²), so close in anywhere on the hull will do, while at long range
  a slow-firing sniper waits for the middle rather than spending a round on an edge it will likely miss,
  and at the gun's reach, where the two are equal, only dead centre will do. Further off than that part is worth shooting at, it aims at
  the middle of the ship instead (or, for a mount whose solid shot would pass over the deck, the part
  nearest the middle; a shell's fragments land in either layer, so they count as reaching the hull). A mount that
  fires shells also takes on a ship flying only in the other layer — a fighter, to a hull gun, or a hull, to
  a fighter's gun — since its fragments reach what its own shot would pass by. Within that
  range it picks a part just as it would anyway, and walks onto it as it closes. One that has refused something
  is sure only of the part it picked, and holds until that is under the muzzle. So a refusal says _mind
  what you hit_ in both senses at once, and a beam — which refuses plating — is selective without being
  told twice. It is the trigger and not the aim, so a weapon that fires freely still walks its fire onto
  what its doctrine wanted. A part is aimed at where a shot meets it: a hull weapon at its block, sized by
  it, since the front of its box is barrels or lenses with sky between them (`aimSpot`, `aimRadius`).
  **A ship is flown from a core** (§4), and one whose cores have been shot out is a hulk with sound
  engines and sound guns, all of which fail safe: its engines cut out and its turrets brake to a stop, and
  it drifts — so a mission kill is a place on the hull rather than a tally of mounts, and a
  ship worth its mass carries a second core, because a hull cut between two of them is two ships. A core
  reaches only so far (§4): an engine, gun or other active module beyond every working core's reach does
  nothing, so a long ship needs more than one core to fly all of itself. The
  `split` scenario is that sentence made visible: the Catamaran is two hulls joined by a footbridge of thin
  structure with a core in each, a corvette is sent through the bridge at sixty metres a second, and the
  two halves pick up the enemy across the field on their own doctrine without being told anything.
  **Ships breed.** A blueprint is mutated into another: the numbers in its modules, the numbers in its
  doctrine, and its shape — a module added, copied onto a free face, or taken off. An engine or hull weapon
  is copied as the same thing again beside it, the same way round, so a copy never sits in its flame or line
  of fire; anything else is copied half the time onto a face of its original, and half onto a free face of any
  other module of its hull, clear of bells, muzzles and flames. **Thrusters arrive in groups**: with a chance of their own, rolled again after each, small engines
  are bolted facing out onto free faces (`addThrusters`), since one engine alone mostly spins a ship and so
  is rarely kept long enough for a second to join it. The chance halves for every four engines the ship
  already has, so a ship short of them gains several and a line's engines grow only with its age's logarithm. What decides whether a
  mutant is a ship is the layout rules themselves, which refuse an edit rather than repair it, since a
  repair rule would be a second opinion about what a ship is — **edit by edit**, as someone moving things in
  the editor presses undo whenever it goes red and carries on with the next part, so one bad edit costs
  itself rather than the child. **Every number drifts every generation**, drawn from a bell about a tenth
  wide with a dead zone around nothing — a draw past it moves by how far past it is, so any step however
  small can happen — and a rare tail five times as wide; **each part's geometry changes
  with a chance of its own**, so a ship with more parts has more of them change; and **switches** — a
  kind, a flag, a count of barrels — flip rarely. Geometry is measured against the ship: a face, seam or
  slide drifts by about half the median module, rounded to a tenth of that on the editor's 1-2-5 ladder,
  and a new module arrives a square that size, so a guess is cheap beside the hull it joins without being a
  dot on a large one. Turns are a quarter about a corner, so a module tucked into a corner can stay tucked,
  or, on a kind with a facing, a re-seat: a face of its own drawn at random laid flush on the face of a
  neighbour it is welded to, slid as little as it takes to sit along it fully, since any other angle leaves
  it hanging by a corner. Moving one face at a time keeps the opposite face against
  whatever it was attached to; the face moved is one nothing is welded to where there is one, and it moves
  towards squaring the module up more often than away, the more so the less square it is (`1 − r/2`, `r`
  the short side over the long), so a sliver of a turret, whose bore its short side sets, grows across. A
  module with no free face pushes whatever sits against the one that moves, so it can grow into a
  neighbour rather than be refused; two touching modules can also trade the face between them,
  one growing into space the other gives up. A module written inside an assembly is written once however many copies are placed, so mutating it
  changes every copy and a wing that grows a gun grows it on both wings. Whether a generation is structural
  is settled before the retrying starts rather than inside it, which is what stops the rare, hard edit being
  crowded out by the common, easy one; and a child is written back to a file the editor opens. **What it reaches for is
  weighted by kind, and the weights are a run's to set.** They are not equal things at the size a guess
  arrives in: thrust follows the nozzle's area, so six small engines are six small engines' worth of
  push and, spread about the hull, torque as well — where six small guns are six peashooters that one grown
  mount beats outright, and six small plates are ballast. Guns and hulls want _size_, which the operator
  reaches by growing one module over many generations rather than by adding more, so engines are what it
  tries most often. The same weights govern a module _refitted_ into another kind, which is the only route
  to a large module of a new kind; a run that asked for engines and went on turning its engines into gun
  mounts half the time would be answering a question nobody asked. A refit keeps the space rather than the
  coordinates, because an engine's position is where it is attached and every other kind's is the middle
  of its box — left alone, the numbers slide the module half its own length into its neighbour, which
  refused every refit into an engine there was. The facing is kept, since every kind faces the way whatever sticks out
  of it points — an engine's bell as much as a gun's barrel — so whatever faced outboard still does. The editor's
  kind swap is the same rule (`refitModule`). **Shape is bred as far as a weld survives it.** Structure and
  tanks arrive as a wedge now and then; a box welded on two faces and open on the other two has that
  corner cut off, so the legs of what is left are the faces that were holding it on; and a triangle's
  corner walks along one of the two edges that meet there, which keeps that edge's line exactly and so
  keeps whatever was welded along it. A corner moved anywhere else swings both its edges and unsticks
  both their neighbours, which is why none of the three is the general case. All three share a weight of
  their own, so a run sets them to zero and keeps every module a box — which is also the fastest it can be,
  a hull with wedges in it compiling about half as dear again as the same hull in boxes. **The grouping is bred as
  well as the modules.** A lineage can make a part of a module, dissolve one back into the layout, take a neighbour into
  a part, grow one with a new module — on its outer edge by preference, which is the face likely to be free
  at every instance rather than at one, and the only way a part placed twice grows at all — place another
  instance of one — reflected as often as merely moved, since a ship is symmetric or
  it flies crabwise — drop an instance, and turn one over. Making a part and dissolving one change nothing
  about the ship at all: what they change is what the next generation can do, and there is no single
  mutation that both invents a grouping and pays off at once. Every operator has its inverse, because one
  that can only add structure is a ratchet a lineage has no way down from. A whole ship can be scaled in one
  draw — every size, position, corner and assembly placement by one factor, up to a fifth either way at the
  default magnitude — under `resize`'s weight, so a hull in proportion at one size is tried at another without
  breaking on the way; the scaling laws do not scale with it, which is the question asked. One assembly can be
  scaled the same way, alone, in every copy of it: its modules about its own origin and the step between the
  copies of a row, under the same weight; one placing other assemblies is left whole, since those may be placed
  elsewhere too. A module can be cut in two of its kind, each half of it in the space it filled — down its
  length for one with a facing, so two guns or engines stand side by side, and across its longer side for
  anything else — so a hull can grow in its middle as well as at its edges: half the structural draws that
  would copy a module do this instead. A core, a slipway and a claw are never cut. A child's name
  drifts a letter from its parent's one time in ten, from a generator of its own so the drift never moves a
  draw the design depends on, and lines bred from one founder come to read as relatives rather than as the
  founder with a number on. A doctrine number is perturbed by a fraction of its _default_ rather than of what is held, so nothing that has reached zero
  is stuck there — and where the default is zero too, by a fraction of what a number is worth in that half
  of the doctrine, since otherwise every draw is a fraction of nothing and the field is not slow to find but
  unreachable. A field can also name the least it drifts by, in its own units (`STEP_SCALE`), which a
  zero-default share, distance or speed does: a share of a load drifts by a tenth of a half, not of the
  weights' mean, which would throw it past one in a single step. **A run can start from nothing**: the Bare Core is a single control compartment that cannot
  move, shoot or turn, so everything a lineage from it ever has is something selection paid for — where a
  seed with an engine on it has already been told which way a ship is meant to go.
  **A match is fought and scored.** A handful of designs are put in an arena together — every entrant its
  own side, evenly round a ring, on a heading it did not choose — and the battle is run until one of them is left or
  the clock runs out. The ring's radius and the starting speeds in and across may each carry a spread, drawn
  once a match from its seed, so a run can breed against a range of arenas rather than one. Three things are scored in the one match rather than in separate kinds of match,
  because the trade between them is the interesting part: surviving, damage done, and **how far round a
  course** of goals a craft got — a single goal by default, or several reached in turn. Each goal reached is
  worth more than any progress towards one not reached, reaching it sooner a little more, and progress towards
  the next is the best a craft managed, measured from where it set out for it rather than against the goal
  outright, so standing still is nothing and any closing is something. Every goal of a course is set up as the first is.
  **A course is drawn afresh for every match**, from its seed, as an asteroid field is: how many goals, the
  first in the middle, then each a leg on from the one before (`leg`, metres) turned from the leg before it
  (`turn`, degrees, left or right as drawn), each with a spread either side. So a run breeds for courses of
  a kind rather than over-fitting one, and every entrant in a match races the same one.
  A goal is reached by staying within `reach` of it, skin to skin (100 m unless set), for `linger` seconds
  without leaving (none unless set), and for the last for `finalLinger`, so a course can end in a station to
  be held; staying counts towards it as getting there does. Reaching one sends a craft on to the next. Nearness falls away with distance
  for ever rather than stopping at a range, since a flat region is one selection cannot see across and a
  hull whose engine is too feeble to cross it would score exactly what a hull with no engine scores. Each is scaled to run from nothing to one before it is weighted — a
  whole match survived, the whole of the opposition destroyed, a match spent sitting on the goal — so a
  weight says what an outcome is worth rather than what a joule is worth. **What keeps a ship in the match
  is a working core and nothing else**: not whether it still has a gun or an engine, since those are meant
  to pay for themselves by doing something, and a score that pays for merely carrying them makes the
  cheapest possible improvement to any design a weapon it never fires. Survival is what an entrant's hulls
  could still absorb as a share of what they started with, averaged over the match — a hull whose cores are
  out counting for nothing — so a hull being shot to pieces scores less every step it takes it, being hurt
  later beats being hurt sooner, and a fleet scores one fraction however many ships it has. Beside it,
  **what still works**: thrust, firepower and control, each as a share of what the entrant started with,
  averaged across the three — read through the damage model's own cutouts, so a gun that has stopped firing
  counts for nothing — so armour counts there only for what it keeps working. Its mirror is **function
  taken** from the opposition, credited to each attacker by its share of everything the victim's hulls lost
  that step; a ship's own fire and exhaust are part of that and nobody's credit, so hurting yourself never
  pays. The course
  is by an entrant's furthest ship, so more ships help only by covering the one that gets there. Damage is credited to whoever
  fired, or in a collision to the other hull, each with what it did to the other — so a ram that drives
  armour into an enemy's guns or engines costs both hulls alike but takes function from only one. A craft a pad or slipway builds during the match fights for the entrant whose carrier built it. Who did it is the one thing a fitness function cannot get from what a
  hull has taken. Damage is capped per victim, since a gun must not be paid for firing into something it has already killed. What is left of
  a match that ends early is credited to whoever is still standing: without it, winning outright scores less
  than failing to land a shot for the full two minutes. **A match plays on until every side has gone quiet** —
  `quietLimit` (30 s unless set) without firing, landing a hit, building, or closing on an enemy closer than
  it has been — or nobody is left to fight, and only then is a winner declared: the side last at it on its
  own, if it has landed a hit on somebody. Stopped the moment a side was out, as it was, a ship that grew
  a gun beat one with none before firing it and scored nothing for it, so weapons drifted away; and a drill
  against a bare core ended on its first step. While the goal counts, a match plays on until every craft still
  flown has reached the last goal, or the clock runs out, since a survivor still has the course to fly and is
  scored on flying it rather than frozen where the fighting left it. One ship to
  a match is allowed, and is a test of piloting alone. A four-ship match runs in a quarter of a second,
  about three hundred times faster than the battle it simulates.
  **The objective is an object, and a ship goes to it because it is told to.** The goal is a marker
  hull on a side nobody is on and nobody is against: never shot at, and protected, because an objective that
  can be destroyed stops being one and a doctrine that has learnt to ignore a wreck would learn to ignore
  this. It is a hull rather than a coordinate so that it is solid — sheltered behind, run into, and shoved
  out of somebody's way — and so that a ship can be _told_ to go to it, every order in this game being
  relative to an object. Where the race counts, every ship is given a **waypoint** order on it at the start:
  flown as a defence is, in its escort band on the goal, fighting whatever its doctrine picks from there.
  Left to doctrine, ships of a fleet escorting the goal escorted each other instead. It can instead be a **ghost**, a ship still there to be escorted and scored against
  that nothing collides with, shoots through or moves, so ships either side of it can still fight across it. What takes a ship there without being told is **escorting**: a weight saying how
  firmly a craft holds by something it will never shoot at. **Escorting and fighting are a choice of which
  comes first, not a blend:** while an enemy is within `guardRange` of its own reach of its charge, a craft
  **screens first**, stationing at the place on its band nearest where it would fight that enemy from, held as
  firmly as an order so it burns there; while none is, it **fights first**, going to the fight it chose and
  making for its band only across the line to its enemy, keeping whole what it wants along that line, so a
  group bunches up as it attacks without slowing its closing. Weighed against each other as plain wants, the
  two settled halfway, and an escort trailed an enemy moving away from its charge at half its speed, staying
  with neither. Of two covering each other, the nearer the enemy fights first: both screening, each matched
  the other's velocity and neither the enemy's, and the pair drifted off on what they set out with. The
  choice is by threat, not by score, so the trap below does not apply to it.
  A craft escorting stations on its charge and fights on with whatever its mounts can reach, since where the
  hull goes and what the guns do are different questions, and it holds a band of its own rather than the
  gunnery standoff — where you sit to _shoot_ at something being the wrong answer by an order of magnitude
  for something you are covering. The band is measured from skin to skin, both hulls' radii out, so two
  ships of a size never station inside the circle the pair sweep turning, and a craft keeps clear of its
  charge as of anything else, though no further out than its station, or covering and keeping clear pull it
  back and forth across the line between them. Its band has an inside edge too, `escortInner` of the way
  out from touching — half way by default, so a ring rather than a disc — and at 0 keeping clear alone holds it off. It covers no friend smaller than `escortMinRadii` of its own
  radius — its own size, by default — so a capital does not trail round after the nearest fighter; a neutral objective is
  gone to whatever its size, since a goal is a marker far smaller than anything racing to it. A friend that
  has lost control is covered only while it has robots aboard, which may yet mend its core; wreckage and
  any other hulk are nobody's charge. Each other ship already covering a friend counts `escortCrowding` against it, so by default escorts spread out rather than all cover the nearest. The Catamaran's halves escort each other this way, three radii apart.
  **Where a craft goes is several wants added up.** Holding the station it has been given, staying with what
  it is covering, and keeping out of everybody's way are not alternatives to choose between — but for an
  escort's own fight and its charge, as above: each is a
  velocity it would like to have and how much it would like it, and the pilot flies their weighted average.
  One want is exactly that want, so a craft with nothing to avoid and nobody to cover flies its orders as it
  always did. Weighing them as _target scores_ instead cannot work, and the reason is worth keeping: a
  target's score is a ranking rather than a measure of desire — a craft flies at the nearest enemy whether
  or not its score says it is worth anything, and at four kilometres that score is far below zero, so any
  positive pull at all wins and a fleet locks in place. Measured, every escort weight from 2 to 200 then
  produced the identical battle. Added as velocities, in a currency they all share, a craft does both at
  once: asking for a formation half as tight costs three per cent in closing on the enemy, and the knob
  means something all the way along instead of having a cliff in it.
  **A band's edges are soft** (`bandFade`, 0.1 by default, a fraction of each edge's distance either side of
  it). The pull back into a band — an attack's, a station's, an escort's — eases in across that width rather
  than switching on at the line, and so does an escort's weight. Two wants that overlap there settle where
  they balance rather than bouncing between them: the Catamaran's halves, covering each other and keeping
  clear of each other, come to rest where the two cancel instead of creeping together and flying apart, and
  a fighter circling at the outer edge of its band burns gently and steadily instead of in bursts each time
  it crosses the line. A craft that turned onto its mains to brake turns back to its guns once in the fade,
  when its retros could stop it with them on, and is less keen to turn to burn the further in it is: the last
  of the closing there is no reason to take its guns off, and a Corvette mirror held them off for its whole
  ten minutes before that. The overlay shades each fade as a gradient. Measured on two Catamarans left alone
  too close together, settling cost under half the fuel and no longer overshot the station.
  **A range band is measured from a hull, not from the middle of one.** A gun's reach is how far it can
  throw a round past its own muzzle and what it is shooting at is the hull, which is the same thing on ships
  of a size and nothing like it when a fighter attacks a capital: left centre to centre, a TIE's doctrine
  sent it to 460 metres from the middle of a Star Destroyer whose own radius is 1,073, so the station it was
  holding was a third of the way inside the ship and it flew into it.
  **Craft keep out of each other's way by where they will be**, not by where they are: how long until a pair
  is at its closest and how much room that will leave, since a bubble cannot tell a consort holding station
  a hull's width away from something crossing at two hundred metres a second. How soon is how long until
  they would touch, where they would: for anything large that is far sooner than their middles' closest. A
  ram keeps clear of rocks and of its own side's ships, at its own size, and of nothing else; **every craft
  keeps clear of a rock at its own size**, never the rock's, which kept it a rock's breadth off and flung one
  starting nearer than that out of the well. **Its charge is
  kept clear of with a soft edge**, since covering pulls the two together: inside its clearance and drawing
  closer too slowly to matter within the look-ahead, or not at all, the pair is answered as it stands, and
  asked to open at a speed that grows with how deep inside it is, less what it is opening at already and no
  faster than it can stop from by the edge, so the two come to rest where covering and keeping clear
  balance. **So, from the other side, is an escort by its charge**, which keeps clear of it no further out
  than its station, or a charge ran from its own escorts as long as they held it, and they chased it; **and so
  are two escorts of the same charge by each other**, both pulled to it, which dodged each other flat out as
  the ring drifted round and came back to station kilometres later. Anything else is dodged flat out as before, and so is a rock even when it is its charge, since it
  will not move: applied to every pair, the soft edge pushed moored
  neighbours, a scavenger and the friend it was drinking from, and a tender coming home apart. It is never applied to the
  thing a craft is flying at — where it wants to be relative to _that_ is already decided, and a second
  opinion would have a ship told to ram sheer off at the last moment and call it seamanship. It costs a
  quarter of the contacts in the Star Wars scene and a third of those between a fighter and a capital, half
  in the swarm and two thirds in the column; what it does not do is stop fighters flying through each other,
  whose bubbles are as small as they are.
  **An asteroid is looked for as far ahead as missing it takes.** A pass that would bring a craft within its
  own clearance of a rock grows urgent from `rockMargin` seconds before the time turning its mains aside and
  pushing clear on them would take, and once that is most of what it wants it turns its mains to it, as a
  ram does, rather than keep its guns on target. So a slow capital looks further ahead than a fighter. Not
  while closing to grip or land, when it is among rocks on purpose. Across sixty seeds of the asteroid field,
  ships ran into rocks 6 times where they had 51.
  **A craft with nothing to do in a well's pull orbits.** With no orders and no charge holding it, it wants
  the circular orbit of the well pulling hardest, at the height it is at and the way it already goes round,
  and leaves the pull to bend it there, so it coasts rather than burns to hover until its tanks are dry and it
  falls. As a charge's hold on it grows that want gives way, all of it at an order's weight. Out of any pull
  it kills its drift as before, and so does one told to hold with an order that names no target. The Orbiting scene shows it, and `tests/orbiting.test.ts` checks it (#1020).
  **Generations are bred and run.** A population is seeded from the ships a run is started with and mutants
  of them; matches are drawn until every design has had its hearing — fewest meetings with whoever is
  already in the match, then fewest matches played, then the draw, since a design that has only ever met one
  opponent has been measured against that opponent rather than against its generation; and what breeds is
  drawn by score against a uniform number rather than taken off the top, so a design that drew a hard group
  is not thrown away on the strength of one battle and the worst is never impossible. The winners carry over
  unchanged as well as breeding, so a design that won on a lucky draw has to win again. `pnpm evolve`
  fights a run headlessly and writes it down, again after every generation so a run stopped part way keeps
  what it finished: every generation, every design in it with the blueprint it flew, and every match with the seed it was fought under — which is all it takes to watch any one of them
  again, and a test fights every match of a run a second time to prove it. Three hundred matches take twenty
  seconds.
  **A run is measured against something that does not evolve.** Fitness is scored against the rest of the
  generation, so a rising mean says the population beat itself and a flat one says nothing — a fleet getting
  uniformly worse looks exactly like one getting uniformly better. Every design of every generation is
  fought one against one against a fixed opponent, under seeds paired by slot so that two generations differ
  by their designs and by nothing else. It is measured _afterwards and never during_: it must not reach
  selection, or a run learns to beat that one ship (§7), and a record already holds every design it ever
  bred, so the measurement can be taken again with a different opponent whenever the question changes. A run
  measured against the ship it started from says how far it has come; the same run measured against **its
  own final design** says how bad things used to be, which is the only yardstick available to a run that
  started from nothing.
  **A run is set going and watched on a page.** What a run is scored on, how big it is and how long a match
  lasts are settings on a form rather than flags on a command; it is fought in slices a few milliseconds
  long between frames, so the page goes on answering while it runs, and what is drawn is the match the run
  is fighting rather than a re-enactment of it. The chart is the way in to a generation as well as a picture of the run:
  pointing at it reads off what every line was worth there and names the generation under the cursor, and
  clicking takes the table, the matches and the ships to it — held down and dragged, it seeks, and the ships
  redraw as it goes, so a run can be scrubbed through and watched changing. One button says _latest_, and
  puts the panel back to following the generation being fought — there is no list of generations to pick
  from, a thousand of them being a worse way of doing what the chart does better. The three sources of score are plotted apart as
  well as together, because they move at different times — a population learning to fly reaches the goal long
  before it learns to shoot, and a total hides that behind one rising line. Under it, smaller charts give a fleet's
  mass and, once a run fields more than one ship, its ship count: the generation's mean and its fittest, so
  a run that scores better by growing can be told from one that scores better by paring down. A match
  watched again shows each side's score and its parts as it goes — what it would pay if it ended there — so
  a replay says why it scored what the table says. **What the page shows while a run
  grinds is the population, not the fight.** A run fights hundreds of times faster than real time, so a window
  on whichever match is in progress is a fraction of a second of each and a flicker to the next — a picture of
  nothing, refreshed. A generation drawn as its ships, best first, changes at a pace worth watching: bare cores
  growing an engine, a wing appearing on one design and then on half of them. Every ship is drawn at one
  scale, the one that fits the largest on show, and it eases rather than jumps, so seeking through a run
  shows the ships growing rather than each refitting to its own tile; the editor eases between ships the
  same way. A ship's or a fleet's picture, here or in the skirmish's timeline, opens big when clicked (`host/pictureZoom.ts`). The battle view is still there
  and is for _whole_ battles: any match of any generation is
  fought again from its seed at whatever speed suits, which is the same match that was scored rather than a
  second one assembled to look like it, and one finishing puts on the run's most recently finished match —
  or holds, if nothing newer has finished — so what it shows is a sample of recent battles rather than the
  opening moment of all of them; and the design a run arrived at goes to the editor's library to be
  looked at and taken apart. **What the page will not do is name a best design across generations**, because
  no such number exists: a fitness is a score against that generation's opponents, so a population that
  learns to fly before it learns to shoot peaks while nothing can shoot back and reads as declining while it
  improves. The yardstick is offered instead, fought on the page in the same slices as the run and drawn as
  its own line over the ones that only mean something within a generation, and any design's yardstick match
  can be watched — the same match, on the same seed, that the measurement fought. Measuring against the
  same opponent again carries on from what was measured, fighting only generations closed since. **Settings are a file.** A run is decided entirely by its seed and its
  configuration, so those few numbers are the whole record of what was tried: they are written out and read
  back as JSON, by the page and by `pnpm evolve` alike, so an experiment can be kept beside its result,
  sent to somebody, or designed on the page and then fought overnight headlessly. Founders are embedded whole, a
  blueprint or fleet file each, so the file is the whole experiment wherever it is opened; importing one on the
  page saves any founder the library lacks, beside a different design of the same name rather than over it. Every field is optional
  and anything left out is the default, angles are degrees as they are in a blueprint file, and no limit is
  `null` because JSON has no infinity.
  **A budget is the three things a ship costs** (`sim/bill.ts`, §2): **metal**, its hull and fittings, the
  metal in its holds and its guns' first rounds, and **fuel**, in its tanks and its first rounds, both as it
  sets out, so what a tank or hold starts without is saved; and **build time**, how long one robot would take
  to build every module at `ROBOT_REPAIR_RATE`, its mass and complexity alike, travel aside. **The build-time
  limit is the time before the battle**, which a run's `robots` (one unless set) build in at once, a ship at a
  time, the slowest to ready first; **what the build leaves is each ship's time to ready itself**
  (`sim/readying.ts`): its guns reload, and its generators charge its guns, then its robots, then its
  batteries, and once the whole fleet is built the yard's robots charge its batteries at `YARD_POWER` each.
  Charge is in no budget: it is paid for in that time. A ship short of time sets out part loaded. Each has a limit
  of its own, none by default, so a run can make fuel scarce and metal plentiful; a mutant over any is refused.
  A ship's bill is its own and its fighters' metal and fuel, their build being their pads' in the time before the
  battle, after which they ready themselves; a fighter not built by then does not set out. A fleet's is every ship's. `--budget` sets each to that many times
  the dearest founder's; a settings file's `budget` holds the three, and an older file's `massBudget` is read
  as its metal. A run records each design's bill beside its mass. The editor shows a ship's bill as its Cost
  and each module's build time, and the fleet editor a fleet's. Evolution nudges how full a tank, core or hold
  starts, never a battery.
  **A weapon can be let into a hull rather than sat on top of it.** A hull gun and a hull beam are a
  block with a barrel or a lens out of the front, welded on by the block alone, training about the
  root of the barrel through the arc it is built for: fixed, a pillbox, or a turret on a platform
  ahead of the block, each heavier than the last. They carry two and a half times a turret's bore on the
  same width and five times its muzzle energy, and pay for every degree they can point it.
  **A rail gun** (`railGun`) is a module of its own, a hull gun on power: the same block, barrel and laws
  (`isHullGun`), with rails for powder. Its barrel is its whole run of rails: along its block from
  `RAIL_SETBACK_CALIBRES` (2) in from the back, and on out as far as its barrel extension reaches beyond the
  block, which may be not at all. It throws solid shot `RAIL_SPEED` (2) times as fast as powder would from a
  barrel that long, so with four times the energy, and never fires shells. That energy is charge rather than
  fuel, drawn at `RAIL_EFFICIENCY` (half) from its piece of hull's power as it reloads, as a beam's is, and
  it starts a battle charged. **Its bore is whatever its bank fills.** The block holds its rails, a loader
  `RAIL_LOADER_CALIBRES` (3) long for each barrel, and in what they leave a capacitor bank, `RAIL_BANK_SHARE`
  (80%) of it at `CAPACITOR_ENERGY_PER_VOLUME` (20 MJ/m³), the same capacitors every powered weapon has, the
  rest charging gear and heat handling. A wider bore wants more energy a shot and leaves less room for
  capacitors, so there is one calibre at which a round down every rail, fired together as a volley, uses
  exactly the bank, and that is the gun's. Only what fits caps it, its barrels side by side in the block's
  depth, and the bank always runs out first, so every volley is a full bank. More barrel narrows it, so a
  longer gun throws a lighter shot faster for much the same energy, which its block sets; more rails split
  that energy into lighter rounds, each opening about `1/√n` as wide. **The bank is a store**: it starts a
  battle full, a volley draws it down, and its block charges it again (`RAIL_BANK_POWER_PER_VOLUME`, 1.2
  MW/m³) from its piece of hull's power, as fast as that delivers. So it fires as fast as its block charges,
  rather than as fast as it loads, much the same for every rail gun, a dozen seconds or so, and its ship's
  power decides whether it keeps up. The bank weighs `RAIL_BANK_MASS_PER_VOLUME` (500 kg/m³) of block on top of
  its hull and loader, and the rails weigh `RAIL_BARREL_MASS` (2) times a powder barrel per metre, braced,
  the same all the way along; what reaches beyond the block is drawn braced. Its recoil is its round's
  alone. It does not train, so it carries no training gear and the hull aims it, and its rails are drawn
  running back over the top of its block. The editor offers it as a kind like any other, its barrel field
  read as the extension, in calibres of a tenth of its width, over `√n` for `n` rails; evolution draws it as one, at
  half a hull gun's weight. The Rail Corvette is the Corvette with its bow gun a rail gun, generators and
  batteries along its sides to feed it, and the Rail Gunship the Gunship with its bow gun one too, charged
  from a generator aft and batteries in its outriggers, fighting from far out; each has the shortest
  extension that filled its bank when its bore was held to its opening. The Duel's Rail guns variant has those in place of its
  ships.
  **A plasma lance** (`plasmaLance`) is a module of its own, a hull beam on fuel: the same block and
  outlet and the laws that size them (`isHullBeam`), with two prongs between which a field throws a pulse of
  the ship's fuel, white hot, for `LANCE_PULSE` (a second). **It is a powered weapon, as a rail gun is**: its
  base (`LANCE_BASE_SHARE`, a quarter of its length) is a capacitor bank at a rail gun's share
  (`RAIL_BANK_SHARE`) of the capacitors every powered weapon has, weighing as a rail gun's does, charged at a
  rail gun's rate (`RAIL_BANK_POWER_PER_VOLUME`) from its piece of hull's power, so a pulse every 13 s or so
  whatever its shape, and each pulse spends all of it. On top it delivers `LANCE_FUEL_SHARE` (5%) of its
  fuel's energy as an engine would throw it, half its mass by the exhaust speed squared: what of the jet its
  field holds together all the way there. So a Corvette-sized lance strikes with about 1.1 GJ, half bank and
  half fuel, deadly inside its reach and nothing past it, and gives its enemy a long charge to see coming.
  Its face is its exit, as an engine's is, so a wider lance throws more fuel (as hard as an engine of the
  same exit can push, `THRUST_PER_EXIT_AREA` with its throat choked, over the exhaust speed), hits harder
  and kicks back harder, with the jet's thrust for as long as it burns. Its length is the field and the
  bank, so a longer lance reaches further (`LANCE_REACH_PER_METRE`, 40 m a metre) and stores more. Its
  power falls off along its reach to nothing at the end, and it never reflects, so it is worth firing only
  well inside it (`LANCE_WORTH`, half). It claims a pulse's fuel as it begins to recharge and draws its charge as it recharges, as any mount
  does. **A charged lance leaks**: a fortieth of a pulse's charge and fuel a second (`LANCE_LEAK`), a third
  of what its base charges, and what its stores cannot make up it loses. So each lance is built one of two ways (`ready`): kept charged,
  ready the moment it bears and paying for it, or charged only once it is on target, setting out uncharged
  and risking the target slipping away before it is full. It does not train, so the hull aims it, and it
  welds on by its back and sides as any hull mount does. It has one jet: it ignores `barrels`, which the
  editor does not offer and evolution does not change, though a value it was given is kept for a refit. Its pulse leaves from the back of the gap between its prongs and runs the length of it. It is drawn as a
  base and two prongs with bronze nubs, a gun barrel's colour, narrowing into the gap, lightning across the gap growing with its charge (in the editor
  only while it is selected and shown firing), changing with the clock so it holds still when time does, and
  its pulse as a flame, blue-white at its core and purple at its edge, cut off where it lands as an engine's is. The editor
  offers it as a kind like any other; evolution draws it as one, at a hull beam's weight, and flips a lance
  between ready and not. The Lance Corvette is the Corvette with its bow gun a lance charged only on
  target, holding a bigger ship in its sights long enough, and the Lance Gunship the Gunship with a heavy
  one kept ready to strike a small ship the moment it bears; both close to knife range. The
  Duel's Lances variant sets two Lance Corvettes against a Lance Gunship, head on and at rest 1.2 km apart.
  **A warhead** (`warhead`, `sim/warheads.ts`) is a weapon that fires by blowing itself apart. It is a tank:
  its walls are its casing and the fuel it holds is its charge, at a drain priority below any tank's
  (`WARHEAD_DRAIN_PRIORITY`), so its ship burns it only once every other tank on its piece is dry, refuelling
  fills it first, and it tops itself up from the tanks drawn before it, one rebuilt or holed included. **What
  it yields is what it holds** (`EXPLOSIVE_YIELD` a kilogram), so a torpedo that has burnt into its warhead hits
  weaker. **It always throws both ways, and all round.** A spray throws its casing as `fragments` rounds
  across its `spread` about its facing and as many the same way behind it, never narrower than they need
  (`SPREAD_PER_FRAGMENT`, 10° for 64) and no wider than a half turn, densest in the middle of each lobe and thinning to none at its edges (`sprayBearing`), each pair going opposite ways a tenth faster or slower than the rest together (`WARHEAD_SPEED_SPREAD`), so its arc spreads as it flies, which with the same behind is all round; a slug, one fragment, is a shaped charge: two fifths of its casing is its liner
  (`WARHEAD_LINER_SHARE`), a quarter of which goes straight ahead as a jet, the fastest thing it throws
  (`WARHEAD_JET_SHARE`), and the rest after it as a heavy slug at a tenth of the jet's speed
  (`WARHEAD_SLUG_SPEED`); the rest of its casing bursts at a fifth of the jet's speed
  (`WARHEAD_CASING_SPEED`), as a back plate of 16 (`WARHEAD_BACKBLAST_FRAGMENTS`) over 60° behind it and its
  sides. Outside the arcs, 32 more (`WARHEAD_SIDE_FRAGMENTS`) go round the turn, each as heavy and as
  fast as an arc's edge fragment, a slug's back plate piece, times a grade that eases from one there to a
  quarter broadside (`warheadSideGrade`, `WARHEAD_SIDE_FLOOR`), as though the casing thinned and the blast
  weakened towards the sides, with no step where the arcs end. A slug's go on down ahead of broadside to a
  quarter of that beside the slug (`WARHEAD_SLUG_FORE`), since a shaped charge throws little forward but
  its liner. **The charge goes to gas**, which carries off whatever momentum the fragments do not balance,
  backwards from a shaped charge, and the yield pays for that as well as for the fragments, by the Gurney
  balance (`warheadBurst`). It goes out as 8 parcels over 60° (`WARHEAD_GAS_PARCELS`): rounds of its mass,
  as wide as the warhead, spent within 0.02 s (`WARHEAD_GAS_LIFE`), so it wrecks what is close behind a
  shaped charge, its own carrier included, and nothing further off; a 60° spray of 16 puts nearly three quarters of its yield into its
  arcs. So `reinforcement`, which sets the casing, trades speed for weight, and a warhead
  mounted sideways still harms its carrier. **It is a weapon like a
  gun's mount** (`DesignWarhead`, beside rather than among `design.turrets`, which are guns): its mount's doctrine
  says what size it is for, its reach is how far its fragments are worth throwing at that, until the gap
  between them at the edge of its spread is as wide (`warheadReach`), its `fireRange`, a tenth unless its doctrine says otherwise, so it goes off close, takes its share as a
  gun's does, and a main warhead counts towards its ship's reach and its attack rosette. **Its fuze** is a hull
  gun's trigger, in the same code (`warheadTrigger`): a hull mount whose muzzle speed is its burst and whose
  barrel is its nose. It goes for its order's target, a ram's among them, else the one its doctrine chose,
  and the part it rams; leads it as a gun leads a shot from a moving hull (`solveLead`); and takes the cone a
  gun would fire in (`aimPoint`, `fireCone`), widened by how far its fragments spread across the target,
  measured in noses, since at a burst no faster than it closes a turn of the nose moves its fragments less
  (`noseCone`). It goes off when its nose is inside that cone, within the reach its fragments are worth
  throwing at the speed they close (`fragmentCone`), and no friend is across its line (`friendAlong`). A spray goes off with either end that way, since a fragment thrown at the target flies the same
  whichever end throws it: the battle view draws the one cone, with a line along its nose and one along its
  tail. A slug's backblast has no trigger. Only
  what its fragments' layers can reach counts, as for a gun, so one ramming a part on the deck waits until it
  has dropped to it, and one ramming a turret or thick module goes off from above. Not while its craft is
  parked on a pad, and never on a collision, so a ram is still a ram. **Going
  off**, the charge is burnt; its fragments land in layers as a shell's do, from the warhead's own layer (a
  committed craft's is the hull layer, where it rams), and a lone one always in that layer. **All the harm it
  does is its fragments**, and they strike its own ship as they strike anything, sparing only the warhead
  they came out of: a module shields what is behind it, and one mounted inside a hull wrecks it. What
  they and the gas carry off balances, so the hull keeps none of it. No friend check spares a ship beside it, so a
  torpedo is dangerous to be near. **Damage**: its fuze is dead at half
  its integrity (`DUD_INTEGRITY`); any damage to one holding charge may set it off wherever it points
  (`cookOff`, 5% while sound, certain as it is destroyed and always if a blow shatters it), one setting off
  another; and one parked on a pad is let off it first, its blast going on into its carrier from where it
  leaves the craft. One docked port to port or by a claw shares its carrier's hull, which severing does not
  break up, and does not cook off. It is drawn as a tank with bronze rods, a gun barrel's colour, laid
  over its gauge out from near its middle along the bearings its fragments fly: a spray's arc ahead and its
  mirror behind, the outer lines at their edges; a slug's slug down its centre line with its jet in
  front of it, and its back plate's arc behind; others down each side (`warheadSideGrade`); and spokes all round for a spray whose arcs meet. Each
  is as long as its fragments are fast and as thick as their calibre, the thickest as thick as its casing
  allows, so they show how hard it throws each way. In the editor its spread is drawn as its trigger cone; and the attack rosette sets it off, hiding it until
  the pointer leaves. The KKV is the stock torpedo with an armoured nose and no warhead, which rams; the
  Torpedo has a 16-fragment, 60° warhead in its nose, and the Shaped Torpedo a slug, both still flying the
  KKV's ram, so one whose fuze is dead rams. A craft that rams whatever it carries fights from its ram's run
  however close its warhead goes off (`reachOf`), so it sorties as a KKV does.
  **Two layers** (§3). Every module is in the hull layer. Turrets and anything marked _thick_ stand up into
  the weapons layer as well; a turret only by its dome, a circle as wide as the mount, on a block in the
  hull layer. A turret's rounds and beams meet only what is in the weapons layer, so they strip
  mounts and thick engines and never reach a core below deck; a hull weapon's meet everything. Each
  mount has a traverse — where its barrels may go, stopped by what the row of them would foul within a
  barrel's length, as wide as the outer barrel, and which it slews round the way it allows, however much
  further that is than the short way — and, separately, a trigger mask: the bearings its own ship is downrange of, at any distance,
  where it may point but not fire. Both are widened by how far off the centre line a shot or barrel leaves —
  for a lance, the gap between its prongs, not its whole width — and a module just beside the mount blocks only
  the bearings leaving towards it, while one flush with the shot's edge blocks none. For a turret both count only
  what is in the weapons layer. The editor draws the mask
  as a warm wedge inside the sweep, and warns of a mount that can only point where it is masked, since it never fires. A mount prefers a target it can fire at, but with none it tracks one
  on a masked bearing with its trigger held, so it is on target as the ship turns. A lit beam's drive stops at the edge of a masked sector rather than
  sweep across its own ship. A shot may land on its own ship, but never on the mount that fired it, so
  two enemies hooked together shoot each other. **A gun's rounds burst** just short of their aim point,
  into fragments, **each in one layer**: the shell's own three times in four (`FRAGMENT_STAYS`), else the
  other, and either evenly from a shell in both (`fragmentLayer`). That is how a turret reaches below the
  deck, with a quarter of its fragments; a beam has no
  fuse, so it never does. **An engine's plume stays in its engine's layers** as a beam does: a deck
  engine's flame passes under a fighter, and a fighter's passes over a deck it flies above until it drops
  into the hull layer. One in both layers (a thick engine, or a committed fighter's) is two flames, half the
  power each, so a fighter in the weapons layer takes half and the deck behind it the other half. Each gun sets how many fragments, how fast they leave (which sizes the charge,
  so the shell's mass) and how early; one fragment or fewer is solid shot, all metal and never bursting. A module is as deep as it is across, capped at a deck
  (3 m) unless it is thick. Shipped ships mark every engine wider than a deck thick, and the Corvette and
  Gunship carry their bow guns as hull guns. Every gun sets its barrel in calibres; past fifty it is
  braced and drawn so, and a hundred is the cap (§4). A gun's `bore` multiplies the bore its mount's size
  gives it, up to eight times (a turret's single barrel then about a third of its dome), within the caps in
  metres that already hold it; a heavier shell loads slower, and evolution turns it like the barrel's length. A match is over when at most one side can
  still shoot or push, since most fleets can no longer destroy each other.
  **An engine has a nozzle rather than being one.** An engine is a machinery block with a bell out of the
  back, its length and width sizing the block and its bell measured in widths of its exit: a long bell keeps
  more of the thrust pointed the right way and throws a longer flame, and is more engine to fit in, while the block is what has hit points and what the engine is
  welded on by — on any face but the exhaust. The exit may be divided between several nozzles, on the same
  field a gun counts barrels with, and the count buys expansion rather than power. It cost the shipped
  fleet thrust: their engines are wide and short, which is a bad bell, and a corvette lost 3% of its
  acceleration and a fighter 19%. That is the law being right about hulls drawn before it existed — the
  answer for them is a cluster of small bells, which is a change to the ships rather than to the law.
  **An engine may have a magnetic nozzle** (`magnetic`): a ring at the end of its bell that, powered, holds
  the jet straighter than a bell can. The ring adds no energy (the drive already carries
  gigawatts, which no generator could add to); it aims what is there, so a powered magnetic engine pushes
  and runs as though its bell were `MAGNETIC_BELL_REACH` (3) times its whole nozzle's length: always better aimed
  than a plain bell of its length, and better still the longer its nozzle, so length is worth having either way.
  With no nozzle there is nothing for a ring to stand on, and a magnetic engine with none is a plain one. Its
  field holds the flame together past the ring, which a
  bell's walls cannot: it reaches `MAGNETIC_PLUME_REACH` (1.5) times as far as the same bell's would aimed
  perfectly. That makes a short bell, and the flow and mass it saves, worth having. The field is the nozzle,
  so a magnetic engine keeps the widest throat (`MOST_THROAT_SHARE`) however long its nozzle, for a short bell's
  flow, and its field carries on expanding the jet past the exit as a wall at the bell's slope would over
  `MAGNETIC_BELL_REACH` times its length: a long magnetic nozzle has a long bell's exhaust speed and more, at a
  short one's thrust. The ring draws `MAGNETIC_POWER_PER_EXIT_AREA`
  (0.2 MW/m²) for each exit width of nozzle at full throttle, as thrust's claim on charge, so it is the length
  that costs: a fighter's core runs its main engine's ring,
  and a capital's mains want generators of their own. Short of power the jet leaves aimed and expanded only as
  well as the bell does it. Its bell proper flares at a plain bell's 15°, so it is only as long as it takes to reach the exit
  from the wide throat; the ring and the gap before it take the rest, and at least a quarter of the nozzle
  (`RING_SHARE`), so a short one's bell steepens instead. Thin bars beside each nozzle carry the ring, running back past the bell and the chamber
  to the machinery block, or to the engine's front where it has none, and taking nothing off its exit. So
  unpowered it does worse than a plain bell of the same length. The ring weighs
  `MAGNETIC_MASS_PER_EXIT_AREA` (300 kg/m² of exit), which the bell it shortens mostly pays for. It is
  drawn as a short bell, the bars, the exhaust running full width and undimmed through the gap, and the
  ring across the engine's whole width at its aft edge, over the exhaust, ring and bars in the hull's
  colour, the ring shaded round the jet and the bars as rods; its bell is drawn only as wide as leaves the
  bars room, since the field and not the bell aims the jet, with the same throat and flow; the editor shows
  its power and its unpowered share, and evolution adds and removes it.
  **A fleet is a file too**: its designs embedded whole, its ships placed in the fleet's own frame, and
  named groups of ships — reflected, turned, nested and repeated in rows and arcs as a ship's assemblies
  are — flattened to a plain list on load, so nothing past the parser knows groups exist. A battle is built from fleets round a ring, one team each, with no orders;
  the `standoff` scenario is one fleet file flown by both sides, and its checksum did not move.
  **A fleet editor** places ships from the ship library — each design embedded once —
  and drags, turns, duplicates and repeats them in rows and arcs on the same snapping grid and through the
  same renderer as the ship editor, with undo throughout, a carrier drawn with the fighters it sets out with
  on their pads. A group is clicked as one thing and clicked again
  to step into it, and a member moved there moves in every use of the group. Ships and groups selected in one
  list are made a group where they stand, a group use dissolved back into what it places — every copy,
  mirrored and turned as it was — and a group renamed in every use. A selected ship can be swapped
  for another design, from the fleet's own or the library, where it stands and facing the same way, as a
  module's kind is swapped in the ship editor; a design nothing flies any more is dropped.
  Every design the fleet carries is listed, flown or not, with how many start and how many more its pads
  and slipways build, and opens from there in the ship editor; _Add ship_ offers the same designs ahead of the
  library. Or forked: flown on a copy of its design under the next free name, to change it apart from the rest. It counts ships and dry mass by design, and lists
  rather than enforces what is wrong: hulls overlapping at the start, a design that would not fly, and an
  embedded design that has drifted from the library's copy of the same name, which one button brings up to
  date. Fleets are saved to browser storage and exported and imported as fleet files.
  **A custom battle** in the Simulator sets fleets — or single ships, as fleets of one — round a ring at a
  chosen range, closing and crossing speed, rotation and seed — each but the seed with a spread either side
  that the seed draws from, so a battle file can stand for a family of battles — saved and loaded as a
  battle file, and carried
  whole in a link (Link copies one; opening it sets the battle up paused); one side alone is
  allowed, for watching an escort, and while it is the only one a line by Fight points at Add fleet. Both
  editors' Test in Simulator links, and the Library's, open it with what is being edited as the first side
  and an opponent set against it: a ship's last custom battle if it has one, else the armed stock ship nearest
  its mass, or for a fleet the stock fleet or armed stock ship nearest its mass. It is set up paused at its first step, the
  picture following every change, and started with Fight. It says how each side stands — ships still
  under control, how many armed and how many mobile, and the share of its mass lost — and names the winner once the
  battle is decided, without stopping it. Every battle in the Simulator, a scene or a custom battle, is decided by
  the skirmish's rule (`scenarios/decision.ts`) without its time cap, and says so over the top of the picture:
  who won or that it was a draw, when, and why. It is not decided until two sides have been able to fight, so a
  scene showing off mining or a shipyard never is; a side that never could need not fire before the quiet rule
  counts; and a side joined part way, by a ship added, starts the judging again.
  **Fleet evolution** breeds fleets, scored as one entrant each, under a whole fleet's budget, a deployment
  radius and a ship count — headless with `pnpm evolve --fleet`, and on the evolution page, whose
  founders are ships and fleets alike; a ship grows into a fleet unless the most ships allowed is one. A fleet carries designs it does not fly: a
  ship taken out leaves its design behind, and a ship added is built to any design the fleet carries or to a bare
  core, the heavier the likelier, so it can grow by one small ship rather than only by a copy of one it has, and it goes in any direction from
  the ship it is beside, clear of it by two and a half to five times their two radii, so neither flies through the
  other's plume. **Each child
  mutates each design with a chance of its own** (`design`, 1), so a fleet of four designs breeds each as often as
  a fleet of one does; **moves every one of its entries** by a drift with no dead zone of a quarter of its largest
  ship's radius and 15°, times `move` (1), leaning away from its nearest neighbour the more the closer it is, so a row
  of fighters moves as far as a fighter and a fleet spreads; and **now and then changes what it is made of**
  (`change`, 0.6: a ship added or removed, a design forked or merged, a ship swapped or a pad repointed, the whole
  fleet spread out or drawn in about its middle by a factor drifting `spreadSize` (0.25) either way (`spread`, 0.5), a design made bigger
  or smaller whole, by a factor drifting `scaleSize` (0.2) either way (`scale`, 0.5), a chimera made (`chimera`, 0.5: two of its designs, or one twice, each cut
  at a face of a module with nothing sticking out of it that looks away from the design's centre of mass, everything
  beyond the face dropped, and the halves joined face to face into a new design one ship is rebuilt to), by their
  weights, or, where there is an opponent, a graft (`graft`, 0.5: a chimera of one of the fleet's designs and one of
  the opponent's, the heavier the likelier, under the fleet's own `Graft` name, with whatever the opponent's half
  builds), or where there is an opponent, one of its designs stolen — `steal`, 0 unless set: the player's fleet to a
  skirmish enemy, the other side's champions in a co-evolution run of fleets — the heavier the likelier, and a ship
  built to it with
  whatever its pads and slipways build, under names of the fleet's own, beside one of its ships as an added
  one is). Each design's mutation, the change and each entry's move is undone alone if it leaves the fleet unfit. A design nothing
  flies is not mutated, since nothing selects it — unless a pad of a design it flies keeps it, when it is bred as
  a flown one is. A pad is pointed now and then at another fighter, and a slipway at another ship (`pad`, 0.5,
  only in a fleet with either): another the fleet has, a copy of its own to breed apart, or a new bare core —
  for a pad marked a fighter, a tenth of the pad across, and for a slipway half its width — and how many a
  pad or slipway keeps drifts by at least one under tuning, in a ship bred alone too. Before a run the page shows the founders unmutated and the run's
  first match paused at its start. Entrants can start already moving, towards the middle and across it, at speeds the run
  sets (`--closing`, `--crossing`), the same two a custom battle has.
  **Co-evolution**, headless (`evolution/coevolution.ts`, `pnpm evolve --versus`): two lineages, side A
  and side B, each bred only from its own winners, every match some of A against some of B, with the goal if the settings give one —
  each side's own number a match, allies of each other, clustered on its own side of the ring (A left, B
  right, spread over 45°), scored for what they do to the other side and, where there is a goal, for
  closing on it. **One side is bred at a time**, as the skirmish's enemy answers the player: side A against
  side B's hall of fame until A's best wins `phaseWin` (0.6) of its matches, or for `phaseCap` (10)
  generations, then A's best joins A's hall and side B is bred against that — each turn a round. Bred
  together, each side was scored against a target that moved every generation, and a side that fell behind
  was beaten so quickly and so evenly that selection could no longer tell its designs apart. A side's hall
  is its latest few round champions, its founders until it has them, and every match is against a group of
  them on its own seed, so an answer has to beat what came before as well. Each design also fights
  **drills**, scored only for the damage it does and the function it takes: with its own ships invincible
  against the hall (`shieldedDrills`, 1), so it can learn to hurt them before it can survive them, and
  against bare cores (`bareCoreDrills`, 1), which cannot fight back. A side B that does not evolve is its
  founders throughout, side A bred against them in one unending round; one of it a match against several of
  side A is what a boss battle was, and there is no separate one. Side B may have its
  own population, winners, entrants a match, budget, fleet limits and mutation weights. Its generations are written beside side A's
  (`rival` in the run file), each with its round, and `pnpm yardstick` or the page's Measure button
  measures a run whose sides take turns as a grid of each side's round champions against the other's,
  since fitness against a moving opponent cannot say whether either is improving.
  **The evolution page is two screens**: setting a run up, with every setting laid out across the width
  beside the founders it would start from, and watching it, with the charts, the combatants and the matches;
  Start moves from the first to the second, and the header goes between them. **Open run** shows a run
  `pnpm evolve` wrote, from its `.run.json`, on the second screen as a finished run — charts, combatants
  and matches, each match fought again from its seed — except a side B that did not evolve, whose designs
  the file does not hold. Each combatant's score says how many of the matches it fought it won outright,
  drills aside, a whole side winning where there are sides. **Side A is on the left and
  side B on the right throughout**: the shared settings above, then each side's founders, then every
  per-side setting written once as a row with A's box and B's beside it. Picking side B's founders makes a
  run co-evolve, and side B's boxes follow side A's until one of them is changed; unticking "side B evolves"
  makes side B its founders throughout, a fixed opponent to be bred against. Where both sides evolve the
  charts go by generation of whichever side is being bred, each side holding where it was through the other's
  round, so a long round shows as it is fought and which side is evolving is the one whose lines move; and
  the score chart goes (every score there is against a side that is improving too); against a fixed side B
  they go by generation and the score chart stays. The chart under it, in every run, can show **how far apart
  the scores are** in place of size — the middle half and best to worst on the left, how many tied on the
  right — which says how hard selection is pushing: narrow, or many tied, and it can hardly tell the designs
  apart. The size chart —
  mass on its left scale and, for fleets, ship count on its right, the mean solid and the best dashed —
  carries its lines in each side's colours and is what a point is picked from, and the combatants are
  tagged A or B and ranked within their own side; a side not bred yet shows its hall. The point on show, and the
  one under the pointer on the chart, name the side that was evolving in it.
  **Fuel.** A `tank` archetype whose interior is reaction mass, and every core's interior past its
  computing (see the control radius in §4), so a bare core with one engine can move; a core no bigger
  than half a cubic metre (`CORE_COMPUTING_VOLUME`) is all computing and holds none. **A core's room past its
  computing is shared between fuel, a hold, a generator and a battery** by weight (`fuelShare`,
  `holdShare`, `generatorShare`, `batteryShare`, each set in the editor and drifted by evolution). Left to
  its default (`CORE_FUEL_SHARE` 0.75, then 0.05, 0.1 and 0.1), each steps in, in that order, only once its
  share would be worth having (`CORE_FUEL_LEAST` 0.25 m³, then 0.1 m³ each) without leaving one already in
  short of its own; until fuel does, the core is all computing. One set is kept however small, and 0 leaves
  it out. A core's complexity is 8 for its computing, and 1 more for fuel, 1 for a hold, 4 for a generator
  and 2 for a battery, so a fighter's bare core is half a full one's. Each engine has an exhaust velocity:
  `EXHAUST_VELOCITY`, more or less as its bell expands its gas (`expansion`), less what its bell throws sideways
  (`divergence`) and what a small engine loses to its walls. **A bell weighs its sheet**, `BELL_MASS_PER_AREA` (50 kg/m²) of wall with coolant channels through
  it, so a long bell costs mass as well as the flow it takes from the machinery — about 1,900 s of specific impulse on a capital's main engine and 1,650 s on a fighter's, and
  never under 700 s. **An engine with a throat under `PRESSURE_FED_THROAT` (0.25 m), or a block shorter than
  `PRESSURE_FED_BLOCK` (0.25 m), is pressure-fed**, with no room for pumps: it passes half the flow (`PRESSURE_FED_FLOW`), so half
  the thrust, leaves at three-quarters of the exhaust velocity (`PRESSURE_FED_EXHAUST`), its machinery weighs half a pumped one's (`PRESSURE_FED_MASS`), its bell three fifths (`PRESSURE_FED_BELL`), being bare sheet with no pump to drive coolant through it,
  and it is complexity 1 rather than 4 — a step rather than a slope, so a thruster is a different thing from a small
  main engine. It burns the gas it throws over that, throttle by throttle, from the tanks on its own
  piece of hull, in proportion to their size so that tanks starting full run dry together; tanks are
  drained in tiers, highest `drainPriority` first (a whole number on a tank or a core, set in the editor and
  nudged by evolution, zero by default), so a ship can empty an outboard tank before the one behind its
  armour. A ship weighs its fuel and gets lighter
  as it burns, its centre of mass held where the full ship's was; an engine with nothing left to burn
  pushes nothing, and **a tank too broken to feed it** (integrity at or below `FEED_CUTOUT`, 0.3, where an
  engine's own plumbing gives out) is left out of what it burns, its fuel still there for a claw, a pump or a
  robot, and fed from again once mended; fuel goes with its tank when a hull
  comes apart or is welded. A round through a module with fuel in it is slowed by liquid drag over the
  depth of fuel it crosses, and what it loses goes into the tank. A round through a face of a tank open to
  space can hole it, the likelier the more the tank has already been hurt; the hole is the round's width,
  fuel leaves through it by orifice flow at the pressure left behind it, the ship is pushed the other way,
  and a white plume is drawn from it. A hole goes with its module through a sever or a weld. A tank or
  core may have a self-sealing lining (`sealing`, set in the editor in millimetres): it weighs and takes room
  from the fuel, and closes a hole steadily, faster the thicker it is, up to ten times its own thickness
  across — a wider hole narrows by that much and stays open. None by default, and none never seals. Mending
  closes any hole whatever its width: robots, a pad or a slipway mending a module patch every hole in it first,
  and a patch closes a hole as a lining does, all the way, at `PATCH_SPEED` (0.2 m/s: a 40 cm gash in two
  seconds), so a leak narrows to nothing rather than stopping at once. A tank or
  core may start part full (`fill`, a share set in the editor as a percentage and nudged by evolution, full by
  default): the ship sets out lighter, and every budget counts it as it sets out (`launchMass`) rather than
  full, so fuel a ship means to find is fuel it is not built with. The editor has a Tank, and shows an engine's Isp and fuel flow, a tank's fuel,
  and a ship's fuel, endurance flat out and Δv. Every stock ship has one or more modules made tanks. Fuel can
  be pumped between two pieces of one hull (`Fuel.transfer`): drawn from the source as an engine draws it,
  and put into the receiver's lowest drain priority first, the hull's mass unchanged and its inertia following
  the fuel. **A claw** (`claw`) is a block with a pump in it, pumping
  `CLAW_PUMP_PER_METRE` for every metre of its width, and arms reaching out of its bow face, `reach` metres
  or as far as it is wide (`clawReach`). `length` and `width` size the block, as a hull gun's do. The block is all of
  it that is solid: what stops shots, takes damage and is welded to. Shots pass between the arms, which hang
  slack when the claw is destroyed and stay where they were when no working core reaches it or its fittings are
  going in or out. Their movement is only drawn (`render/clawPose.ts`): each spreads as something
  comes in ahead and draws in as it sinks among them, its point kept on the surface. It closes on whatever its arms meet within 45° — a
  wreck's or an enemy's module, sound or torn, never a friend still under control. **Whether it closes is rolled all the while its arms are in** (`clawRate`), up to `CLAW_GRIP_RATE` times a
  second on a sound module and twice that on a spent one, so one that stays in contact takes hold and one that bounces
  off seldom does, the less so the faster it came, having less time in. It closes most readily with its arms `CLAW_GRIP_DEPTH` of their
  reach in (§4 Collision) and pressed in at `CLAW_FIRM` or more for each metre of its width. Driven deeper than that, its
  arms bend, which damages it, and one going in too fast for them to stop hits with its block. So a pilot leans on a
  claw that is in, for `CLAW_LEAN_TIME`, before backing off to come again. Closing takes `CLAW_BITE` of the module's capacity, and the two become one body joined by a
  seam across the claw's whole jaw that holds `DOCK_HOLD` times a hook's. Where there is fuel to be had, tank or
  ice, a tube then goes out from the middle of its block, taking `CLAW_TUBE_REACH_TIME` to touch and
  `CLAW_TUBE_CUT_TIME` to cut through (`sim/clawTubes.ts`); nothing is pumped until it has, and it goes back in once
  there is no more. A claw letting go for any reason of its own holds on until it is in, committed to going. It is drawn clear, the fuel seen flowing down it, with sparks as it cuts and a hot tip while it
  melts ice (`render/clawTube.ts`). While the claw works it pumps
  what the other piece holds into its own (`Ships.pump`), and once its piece is full or the other dry it lets
  go, cutting the seam. Gripping a live enemy makes the two ride one body, pulling against each other. A
  claw grips only for fuel it has room for.
  **A claw on an asteroid moors to it instead**, as a fighter is parked on a pad (`Ships.moor`): the ship keeps
  its own body and design, pinned each step in the rock's blueprint frame, meeting neither the rock nor what is
  parked on either, and weighing on a rock that moves. Its robots walk to the claw and cross onto the rock to
  mine it, and back across with what they carry; the module the claw grips is left to hold it by. It lets go
  once neither its robots nor its claw can take any more, or it is given an order, waiting for robots out on the rock, or at once for
  an armed enemy in reach, waiting then only for the companion. A blow beyond what its claw holds, the seam's strength the shock
  spent with distance as through a weld, knocks it off, the excess its own. **Robots a ship leaves on its rock
  are stranded there**, with what they carry, rather than lost: a ship of their side moored to that rock with
  a robot berth free takes them aboard, the ship that left them first, and they walk to its claw and home. Only
  the rock going takes them with it.
  **A pilot takes its claw to wrecks** once its claw's piece of hull is down to its doctrine's
  `scavengeFuelBelow` of a full load (zero, never, by default), and goes from source to source until it is full.
  It picks the wreck, or the enemy with no main guns left, that pays the most fuel, less what the trip burns,
  for the time it takes to reach and drain, each second of the trip counted as `tripWeight` (ten by default)
  seconds of draining, divided by one more `scavengeDanger` for every armed enemy within reach of it. The trip is reckoned at what it can close at, `approachSpeed` less however fast the source is
  going away, and burns what matching the source's motion and then speeding up and stopping again costs at its
  engines' exhaust speed; a source going away faster than it can follow, or holding no more than that, is
  not gone for, nor one spinning so fast that being carried round with it at its gate would take more than
  half its thrust towards its jaws (`SPIN_HOLD`), the pull in that carries it round. **It goes for metal too**, with robots of its own, once its claw's piece of hull is down to
  `scavengeMetalBelow` of a full load of metal (zero, never, by default), until its holds are full: a wreck,
  a hulk nobody is mending, or an enemy that can no longer move, armed or not, is then worth what its robots would bring home of it as well, its mass less
  its fuel and `DISASSEMBLY_WASTE`, counted at `fuelPerMetal` kilograms of fuel a kilogram (one by default),
  since whether a tonne of metal is worth a tonne of fuel depends on which is scarce. The stock **Salvager**
  flies it: a claw on the bow, a robot bay, and two holds sent out empty, going for metal below nine tenths
  of a full hold and for fuel below half a tank; the `salvageRun` scenario has it fly out to a dead corvette,
  grip it, drink it and take it apart. A claw goes only for what it shares a layer with: a thin one never for a fighter or a piece of one, which flies above the deck. The time to take it
  apart is reckoned at its robots' `ROBOT_REPAIR_RATE`. The claw grips it and holds on while its robots work. It points
  its claw at the source and comes in down a stopping curve that ends not at rest but at
  `clawArrival`, planned on the thrust it actually has astern; touching without taking hold, it backs off for
  `CLAW_RETRY` and comes again. A ship under control and larger than itself lying across its way — the friend
  it has just left, say — it first circles outside that ship's radius, as a fighter does a carrier for a pad,
  until the line is clear; not one so near the source that circling it would reach the source, nor a rival
  after the same source.
  Holding, it idles, but for an enemy it has chosen within reach of a main gun that bears past what it holds: it turns
  that gun on it and fires, coasting where it was. **What it was told to scavenge it takes along.** Told next to attack,
  defend, go somewhere, keep in or out of an FTL probe's circle or fetch its companion, it keeps hold, whatever danger is near and
  however heavy the wreck, and keeps the order to scavenge last in its queue: it flies and fights as the one body the two are, its
  robots still taking the wreck apart, and carries on with that order after the rest. A gun the wreck is in front of does
  not fire, and the ship turns to one that bears. **It lets go for Stop, or for an order that holding on makes no sense
  with**: to flee, ram, dock, deliver or scavenge another wreck, an enemy near or not, once the companion is back across. After Stop, what
  it does is its doctrine's, which may go for the same wreck again. **Full holds
  neither end the order nor put it off**: it goes for a wreck or rock it was told to with no room for any of it, and keeps it by
  to draw on once a refit or its guns have used some. Knocked out of its claw, it goes back for it. With other orders queued
  behind, it gets on with them once it can take no more, the wreck in tow on those it can be, though never a rock. Told to scavenge
  anywhere, it holds on while there is more there than it has room for, and otherwise goes on to the next. What it took by
  doctrine alone, never told to, it lets go of when full or with nothing left to take, and for danger, as below; a friend
  still flying, once that is down to its reserve. Only a blow parts them early: no push or turn of its own loads the grip. An order outranks scavenging, and a fighter closing on a source
  commits as it does to ram. The stock **Scavenger** is built for it, its tank starting a fifth full, and `scavenge` has two of them drain
  three wrecks; evolution draws claws at a weight of one.
  **What a ship keeps for itself**: its doctrine's `fuelReserve`, `metalReserve` and `chargeReserve` (a
  quarter of its fuel and of its charge, and no metal, by default) are shares of a full load kept for its own
  engines and weapons. Nothing it gives a friend through a pad, port or slipway, and nothing its robots are
  built or refilled with, takes it below them; mending, on a pad or by robots, may. They are not the
  `refuelBelow`, `rechargeBelow` and `rearmBelow` that send a ship to a friend for more.
  **What a ship spends on first** (`sim/supply.ts`): every part has a `priority`, a whole number, and
  both what it draws for its work and mending it are claimed at that priority: an engine's fuel, a gun's rounds
  and charge, a pad's or slipway's filling, mending and building, a port's passing, a robot bay's building and
  charging robots, and mending or rebuilding the part itself. A higher priority gets all it wants before a
  lower one gets any; parts of one priority split what is left in proportion to what each still wants. What a
  claim wants is what it wants in all — the room a fighter on a pad has, the metal for the robots a bay is short
  of, the metal to mend a module whole — so a lower priority waits until a higher one is done. Each step a
  piece's stores are shared out at the first ask, by what each claim asked for the step before; one asking for
  the first time has what nobody else wanted until the next. A part that states none takes its kind's: cores,
  engines and weapons 3, robot bays 2, slipways 0 and everything else 1. Robots and pads mend and rebuild in
  priority order too.
  Only engines, weapons and mending may draw below the reserves.
  **A pad** (`pad`) is a deck a friendly fighter lands on: never thick and never in the weapons layer, with a
  pump of `PAD_PUMP_PER_METRE` for every metre of its width. A fighter with no claw whose fuel is down to its
  doctrine's `refuelBelow` of a full load, or its charge to its `rechargeBelow` (a quarter each, by default),
  makes for the free pad, of those it
  fits on, that pays it most for the time, divided by one more `dockDanger` (zero, so no matter, by default)
  for every armed enemy near it and by one more for every other fighter already making for that pad. It flies
  there as a ram does, mains along the change of velocity it needs, matching how the pad is speeding up as
  well as how it is moving, as if it keeps on (`DOCK_ACCEL_SETTLE`), so a fighter keeps up with a carrier under
  thrust; it plans its braking on what thrust that leaves it, and docking at a port does the same. It brakes with a half turn allowed
  for. It comes in by one of the pad's **ways in**: each of its four sides and four corners that is clear of
  the weapons layer all the way out of the carrier, or, a pad with none, the one direction with the longest run
  before anything in the weapons layer and of those the one opening onto empty space — worked out once as the
  carrier is compiled (`ShipDesign.approaches`) and turned with the pad into whatever hull it is part of. Of
  them it takes the one whose end, where the way leaves a circle of the carrier's radius and two of its own,
  is soonest reached round the carrier, keeping the one it is on unless another is `WAY_STICK` sooner, and
  keeping it outright once inside that circle; a way something in the weapons layer now stands in, a fighter
  on the next pad say, is passed over while another is clear. It heads straight for the pad only once
  nothing in the weapons layer stands between, asked from afar as well as inside the circle, so one whose
  way in runs across the carrier starts round in time. It makes for where its outline, not its centre of
  mass, lies centred on the pad, so a fighter heavy at one end fits a pad only just long enough for it.
  Which way it faces on the way is the helm's (§4, engine allocation): it asks only to arrive, with no
  heading of its own, and plans its braking on what the helm says it can push, so a fighter whose damage
  has it spin in plans for that; a pad it fits at any heading it can settle on spinning. One with no turn
  left at all does not try to land. With arcs shown, every way in is drawn on the pad as a
  small arrow pointing in from the middle of its side or from its corner, along the way, in amber for a pad's
  one longest run, so the editor shows how easy a pad is to reach — and from the wrong side it
  first circles the carrier outside its radius, `HULL_ORBIT_STEP` at a time, rather than fly through what is in
  the way. Within `PAD_ALIGN_RADII` of its own radii it eases in at no more than `PAD_SPEED`, slowing as it
  closes, lined up with the pad if it would not fit at any heading. It lands — never committing, the pad and the fighter meeting at the boundary
  between the layers — once its whole bounding box lies inside the pad and it moves with it to within
  `PAD_SPEED`, and it is **parked** (`Ships.park`): it keeps a body of its own, which rounds and beams in the
  fighters' layer hit, but it is pinned where it settled, and while it is there the
  carrier carries its weight, the fighter counted at the carrier's middle. It meets what its layer meets —
  other fighters, their wreckage, a turret alongside — but never its carrier or another fighter parked on
  it, and since it cannot move, **its carrier takes the blow** at the point it was struck, while the
  fighter takes the damage; it is never welded to anything. Ships keep clear of it as of any hull but
  their own carrier's. The two move off together with
  the momentum they had between them, and it lifts off moving as the pad was. Nothing it has is made part
  of the carrier's hull, so filling, mending and building it remake only the fighter. It idles while the pad fills it from what the
  carrier can spare above the carrier's own reserves, and **mends it**, slowly: `PAD_REPAIR_PER_AREA`
  (400 J/s) of damage a second for every square metre of the pad's deck, a tenth of a fighter bay's rate for
  its floor, since all that does the work is out in space, whatever its proportions, cores first, then engines and weapons, then the rest,
  each joule taking `REPAIR_ENERGY_PER_JOULE` of the carrier's charge and the metal the module had shed and
  `REPAIR_WASTE` more, the waste counted as discarded — reserves and all, since repairing and rebuilding
  draw on what a ship keeps back for itself, where refuelling, rearming and recharging a friend do not. Once
  nothing is left to mend, **it builds back what the fighter has lost**, as robots do and at the same work
  for its rate: fittings first, then a shell's walls, then a module lost, against what is left of the
  fighter, cores first, paid for in the carrier's metal and charge. The pad lets it go when it is full,
  mended and whole, when there is no more to spare and the carrier is not anchored (an anchored carrier is
  mining or scavenging, so more is coming, and the fighter waits for it), or at once when it is given an order — unless the
  fighter has nothing to fight, or its target is further off than its `sortieRange` times its reach (4 by
  default), when it stays aboard. A fighter that cannot fight never waits. The `padRebuild`
  scenario has two Dinkies, each short of an outrigger engine, land on a Workshop, a Tender with a hold, and
  lift off whole; the engine's complexity makes that the work of about forty seconds. A fighter goes in
  to be mended at its `repairBelow` (below), and is mended while it is down for anything else. A pad lets
  go of a fighter it is not building once that fighter has no control, and of anything on it once it can no
  longer grip or is no longer its carrier's. The `rearm` scenario has three Dinkies take
  turns on a two-pad Tender; evolution's weight for a pad is a small 0.5, since it pays only in a fleet with fighters.
  **A robot bay** (`robotBay`) berths as many robots as squares of `ROBOT_BERTH_PITCH` fit along its length
  and across its width (`berthGrid`), priced by their weight (`ROBOT_MASS`) and its racks, and builds and
  refills them faster the more of its interior there is behind each berth, at the rate in `ROBOT_BUILD_TIME`
  and `ROBOT_REFILL_TIME` for `ROBOT_BERTH_VOLUME` (`berthRate`). **It builds in every free berth at once,
  metal to start and charge to finish:** a robot's metal is taken when it is started, and is aboard from then
  as the robot, so the metal it has decides how many it starts; each then draws `ROBOT_BUILD_ENERGY` of charge
  over its `ROBOT_BUILD_TIME`, so charge decides how fast, the most nearly finished first when there is not
  enough. Only from what is over its reserves. A robot taken aboard off a rock
  takes the place of the least finished one it is building, whose metal goes back. **While its ship is moored to a rock it keeps
  `robotsPerBerth` robots to a berth** (one by default, any number from one up, whole robots only;
  `robotsKept`), building the extra only into a free berth: the extra work the rock, and a robot coming home to
  a bay whose berths are all taken waits at the claw for one, so there are never more aboard than berths; it
  unloads only in a berth. Told
  to go (any order, or an errand to anything but its rock), the ship calls its robots in and goes once they are
  back; one with no berth to come home to is taken apart into its holds, metal, cargo and all. Those out on the
  rock when the ship is parted from it otherwise are stranded there, as any robot left on a rock is. It is drawn as a deck with a round pad, all
  of one size, for each berth, spread evenly over it in the berths' grid, a robot
  home sitting on its pad as itself, and the pad of one being built filling round as a ring. A robot is not a body but a place on its hull: it crawls module
  to module across the welds the hull was built with, and across a seam only onto wreckage, at `ROBOT_SPEED` over a
  ship's modules and faster over broader ones in proportion past `ROBOT_ROOM` across, up to `ROBOT_TOP_SPEED` over an
  asteroid's rock (`robotSpeedOver`, the narrower of the two it crosses between), and is drawn there as
  facing the way it crawls, swinging round as it turns, at its own spot on each module, on its block (`blockIn`) and never on a bell, a barrel or a claw's arms, from which it crawls to its spot on the next by
  where the two meet (`doorBetween`), so it arrives where it works, stays on the matter, and a body's robots stand spread over a module rather than in a heap. Its spot in its own bay
  is its berth, so it walks home onto its pad; on its way across a moored ship's claw to the rock it
  grips, or back, it is where the claw grips, on both, so it steps from hull to rock without moving. Over a broad module it
  keeps its own pace, up to `ROBOT_PACE_SPREAD` of the speed the module allows beyond `ROBOT_SPEED` slower, so a
  crowd out on rock spreads out rather than marching in step. It is drawn over every capital hull and its mounts and under every fighter, flying or landed. It carries up to `ROBOT_LOAD` in its hold and `ROBOT_CHARGE`, goes to
  the damaged module of its ship's that matters most — cores and robot bays, then engines and weapons, then the rest, the
  one fewest robots are after, the nearest of those, and never one already with as many robots as its block
  has room for (`robotsOn`, one to `ROBOT_WORK_AREA`) — and mends it at `ROBOT_REPAIR_RATE`, at a pad's costs:
  `REPAIR_ENERGY_PER_JOULE` of its charge, and the metal the module shed and `REPAIR_WASTE` more, **all of it
  out of its own hold**. It goes straight on to the next job, and home once it is short of either. Only at home
  does metal pass between it and the holds of its bay's piece of hull, a full load in `ROBOT_REFILL_TIME`: it
  picks up what all the mending and building there is to do would take, and a little over (`METAL_OVER`), reserves and
  all, if what it would do next takes metal, and otherwise puts down what it has, so an idle robot holds none and
  the rest is there for the guns. What it holds is the hull's mass. It moves the metal itself, whatever state its bay is in; the bay
  charges it, a full charge in the same time, slower as the bay is damaged, and keeps it until it is full while the piece has the charge. Robots work only for the ship working their bay, on that
  ship's modules, but on what they carry: a ship with no control, or a bay broken or cut off from command by
  a spine torn ragged, stops none of them — only a bay that cannot charge them once they are spent, which is
  how robots mend the very spine that cut their bay off. Spent, with no bay to charge them or no metal left
  on their piece of hull, they go home and stay there until something on the hull changes. They never set out
  to mend or build what needs more metal than their piece of hull can give that work for a trip (`affords`,
  by its claim's allowance and what the robot already holds), and a moored ship's go mining instead, and look again when metal comes aboard
  as well as when the hull is hit. A weld or a cut
  remakes the hull and every robot that stays with it carries on where it was and about what it was about.
  One whose module, or whose bay, goes with another
  piece of hull is lost, and so is one on a module destroyed under it — a bay destroyed takes the robots
  home in it — though not one that goes to mend a module already destroyed. A lost robot's mass leaves the
  hull, counted as discarded. A working bay short of robots builds one at a time, over `ROBOT_BUILD_TIME`
  and slower as it is damaged, from a robot's mass of metal and `REPAIR_WASTE` more off its piece of hull,
  waiting for the metal if it has none to spare; a new robot sets out only once its bay has charged it. The `mending` scenario has a battered Mender's four robots mend it whole in four
  minutes; evolution's weight for a bay is a small 0.5, left to selection to keep where it pays.
  **Robots rebuild what their ship has lost**, once nothing is left to mend, back to the design it set out
  with: every module of a design remembers which module of a compiled design it is (`DesignModule.origin`),
  so a hull cut down or welded up still knows what is missing. A piece that flies off as a ship of its own
  rebuilds to the design the ship it came from set out as, so a hull cut in two can grow back into two
  whole ships; wreckage sets out as itself and rebuilds nothing. A lost module is rebuilt only against a
  whole module of the hull it shared a weld with, in the same tiers as mending. In each tier the one nearest to
  finished comes first, of those with room for another robot, so that one gun works before the next is begun, one held up coming last:
  then the one fewest robots are after, and the nearest. **Its walls go up first**:
  a shell (`DesignModule.shell`), drawn and hit as structure, laid along the face it is built against and
  growing across the module in `SHELL_STEPS` steps — a strip of a box, a triangle of a triangle — each step
  a remade hull, as a severed one is. A kilogram of wall is the work of mending a kilogram's worth of
  damage, at a robot's rate and charge. A step takes its share of the module's walls in metal and
  `REPAIR_WASTE` more, which robots lay out of their holds as they work (`Rebuild.laid`, off the hull's mass
  until the step goes up); a pad pays for whatever has not been laid as the step goes up. A step waits while anything else
  is in the way of it, wreckage included. **At the last step it is the module itself, whole but for its
  fittings**, which the robots then put in at the same rate and price; until they are all in, the module
  does nothing (`Damage.unbuiltAt`) and is drawn as broken as it is. A shell or a module being fitted that
  is hit is mended before any more is built, and one cut away again is lost again. Each hull of the Catamaran carries a bay, a hold and a generator enough to rebuild the
  other, so either half of one cut in two grows back into the whole ship, in about three quarters of an hour.
  **A ship can be refitted to another design** (`Ships.refit`, a command), and from then on builds to it:
  a module of its hull that is a module of the new design by key (`ShipDesign.keys`) and made the same
  is kept, as that module, and failing a key, one made the same that nothing else is kept as, so a
  module moved out of an assembly is kept too. Its **settings** (`sim/refitSettings.ts`) are not how it is made, and
  change at once with no work: its doctrine, priorities, main battery and weapon engine marks, what a gun's shells are
  set to, a turret's traverse limits, and what a pad or slipway builds. Changing anything else rebuilds it, which the ship
  editor in a battle says on the module's panel as it is changed. What the new design has that
  the hull has not, its robots build, as they build back what is lost; and the rest of its own hull is wreckage to them, taken down as a wreck is, a module
  at a time from the far end inwards. Building comes first, as it does before taking a wreck apart, but not
  where anything of the hull is in the way: that comes down first, and a wall waits while anything is. Its own hull
  comes down before a wreck does, as far as there is room round it for the robots, whatever `stripPriority` says. What is to come
  down empties its fuel and metal into what stays whenever that has room, from the moment the refit is ordered, and a
  module coming down first pours the rest of what it holds, charge too, into the other stores on its
  piece of hull, as far as they have room (`Store.spill`), and what its robots bring home that the holds
  have no room for is thrown away. A refit leaves the working guns on that piece the metal each is to go on firing
  with, all of them added up: its `ammoReserve` in seconds, 10 unless the gun says otherwise (`AMMO_RESERVE`), a shot at the
  least, and none at 0. Its robots build only with what is over that, and with
  nothing to salvage it waits part built. Mending may still use it. A module whose walls, shape, place and mass, are those of one the new
  design builds there is refitted in place instead: its fittings come out and the new ones go in, so a
  turret that could not come down without cutting loose what is built on beyond it becomes a beam turret.
  A refit may move or replace its cores and robot bays: they and its
  generators go up first and come down last, only once nothing else of the old hull is left to take down,
  and never the last core or bay, so it is flown and worked on throughout; a core goes only once another is
  fitted out and working, and a bay once another is and has robots of its own, its own robots home first
  and taken apart for their metal. One to a design with no robot bay never finishes, keeping its last old
  bay, and the order bar warns of it. One that keeps nothing of the ship to build against is refused. The
  `refitting` scenario has a Rebuilder
  refitted as it sets out to the same ship with its fin a tank, its engine gone and a new fin the other
  side, done in two minutes; `catamaranRefits` has a Catamaran and a Beam Catamaran each refitted to the
  other.
  **Every module has a complexity** (`complexityOf`), work over and above its mass that making or mending it
  takes, the same whatever its size, at `COMPLEXITY_WORK` a unit: structure, tanks and holds 1, a battery 2,
  claws, pads and ports 3, engines and hull weapons 4 (a pressure-fed engine 1), turrets 7, generators and robot bays 6, cores 8 to 16 by what they hold, with
  2 more for a self-sealing lining, 1 for every barrel or nozzle past the first and 1 for every step of a gun's or
  core's `targetRate` past the first. Building a module spreads
  it over every kilogram of walls and fittings (`buildWork`), and mending one over the damage that breaks it
  (`repairWork`), so it costs time and charge alike, in proportion. A Dinky's outrigger engine is almost all
  complexity and a Catamaran's main engine almost all mass, so small parts are slow to replace without large
  repairs slowing much: it adds 7% to the `mending` scenario.
  **Robots take apart what is not their ship's own**, once nothing is left to mend or rebuild: hull on the
  same body that nobody flies, that a ship with no control, or an enemy that can no longer move, armed or not, flies and no robots of its own are mending, or a
  piece their own ship hooked on rather than set out with — never any other ship under control, friend or foe, nor
  one being built on a pad or slipway, which has no working core or robots of its own yet either, save a ship
  lodged on the rock a moored ship mines: an enemy's whatever it can still do, a friend's once it is mission
  killed. It is
  wreckage welded on or a hulk in the claw, reached across the seam it hangs by. **Taking it apart is building
  run backwards**: the robot loads any metal the wreck holds as it is, then takes a module's fittings out,
  leaving it standing full size and doing nothing, and then its walls down a step at a time, a shell
  shrinking towards the face it hangs by as a rebuilt one grows, until the last step takes what is left of it
  off the hull. A kilogram is the work of building it (`buildWork`), at a robot's rate and charge, and only a
  module whose going leaves the rest held on (`staysWhole`) is started, so a wreck comes apart from its far
  end inwards and never drifts loose. Of those, the ship's robots spread out over the nearest, or, by its
  doctrine's `stripPriority` (0 by default), crowd first onto the parts with the highest `priority`: a wreck's
  gun before its plating. Its own hull, coming down in a refit, is not taken in that order. What comes off goes into the robot, less `DISASSEMBLY_WASTE`, up to
  `ROBOT_LOAD`; full, or short of charge, it carries it home and puts it in the holds on its bay's piece of
  hull, as far as they have room, and a robot goes out to strip only while they have some. With a
  full load and something to mend or build, it goes straight there instead. The waste, and anything else a module held, are discarded. A ship with
  nothing left of it is gone, and the body passes to one that has some. A claw closes on a wreck its robots
  could take apart, as it does on one with fuel it has room for, and holds on while its robots have the
  charge and the holds the room.
  **A pad tends one fighter** (`ModuleSpec.craft`, naming a design: the ship's own, or a copy in the
  blueprint's `hangar`, as a fleet carries its designs; an older file's `fighter` reads as `craft`). **What a
  pad or slipway builds is found by name and compiled once**: the hangar is flat, so what a hangar's designs
  build is found in the same hangar, and designs that build each other, or a ship that builds itself, are one
  design each rather than copies nested without end, and **may set out with it docked** (`docked`). It is spawned lying along the pad,
  centred on it, and parked as one that had landed, so it is topped up from the carrier and lifts off once
  full. A fighter too big for its pad, or one that is missing or not a fighter, is a blueprint problem, and a
  budget counts the carrier and everything it sets out with (`billOf`). An older file's `docked` naming the
  fighter reads as that fighter, set out docked. **In a fleet a pad's fighter is the fleet's design of that
  name**, and so is whatever that builds in turn (`sim/fleetHangar.ts`), so a fighter flown from the start and one a carrier builds are one design,
  bred together: a carrier joining a fleet, by the editor or from a file, gives its hangar up, a fighter the
  fleet lacks lifted into it and one it has the same dropped, and one it has differently left behind as a
  fleet problem. Opened in the ship editor, a fleet's carrier carries the fleet's fighters again and is
  offered them first; renamed, a fighter is followed by every pad that keeps it, and one that only a pad
  keeps is not dropped as unflown. **Bred on its own, a ship's craft are bred with it** (`mutateHangar`), each with
  the chance a fleet's designs are, keeping its name, so a carrier evolved alone does not build its founder's
  craft for ever.
  **A pad builds the fighters it keeps** (`keep`, none by default): short of them, counting the one it set
  out with, it lays a fighter's core down where a docked one would lie, as a shell's first step from the
  face nearest the carrier's middle, once it has put that step's walls' work in at its mending rate and
  has the metal; the rest the pad builds as it builds back what a landed fighter has lost, and it holds the
  fighter, whatever comes near and whatever it is told, until it is whole, then fills it and lets it go,
  or keeps it aboard while it has nothing in reach, as one that landed (`Ships.build`). Any fighter sat on
  a pad idles, its engines off, however it came to be there; lit, they would burn over the deck, since
  a piece that came aboard a fighter is in the weapons layer alone, for the plumes of its own engines and
  of its carrier's alike. One pad builds one at a time. A shell with no whole module of its design to be laid out
  by carries where it goes (`Shell.placed`). A pad's fighters are those it set out with or built, wherever
  they land: one being built on it, one under control and not mission killed, and one under control aboard
  a friend count; the dead and the rest are replaced. It starts no core while a fighter of its side that could
  still get there, under control and with an engine working, is making for it, nor while its carrier is out of control, and the budget pays nothing for what it keeps:
  the carrier's holds are the price, and the build time is paid in the battle. For a battle's decision, a
  ship that could still build an armed fighter, its pad working and holding the metal for the fighter's
  core, is armed, and a pad building is busy though not firing (`scenarios/decision.ts`). The editor sets
  the fighter, whether it sets out docked and how many it keeps. A pad or slipway can be given a new craft,
  a bare core (a fighter, for a pad), and what it builds opened in the ship editor as a design of the fleet,
  a ship on its own made a fleet of it and what it builds for the purpose (`Mothership` in
  `editor/handoff.ts`). That editor warns, in the battle's own words, when the pad or slipway it is built on
  could not build it, rather than refusing it, since the fix may be the pad; _Up to_ takes it back to the
  ship, the pad selected, and a skirmish's limits come down with it. The `factory` scenario has a Factory, a
  Workshop whose bow pad keeps three Dinkies and sets out with none, build them one at a time, about ten
  minutes each: a pad builds as a stop-gap, and a fighter bay is what builds fighters in earnest.
  **A slipway** (`slipway`) is a shipyard in the hull: it names a ship that is not a fighter (`craft`, from
  the `hangar` as a pad's fighter is, and the fleet's design of that name in a fleet) and how many of it to
  keep (`keep`), and never sets out with one, since it is a place ships are built rather than one they are
  kept; it may name the ship it is on, which then builds copies of itself. The ship is built out of its face
  along its facing, on its centre line, finished when its far end reaches the face (`slipwayStrip`): bow
  first, unless the slipway lays it turned (`craftAngle`, degrees in a file). A quarter turn builds it side
  first, so a ship broader than it is long comes out across a slipway as wide as it is long; a mirrored
  slipway turns it the other way (`berthOf`). It is a blueprint problem for the ship to be wider across the
  slipway, as it lies, than the slipway is, to stand in the weapons layer when the slipway does not (one turret makes it want
  a thick slipway), or for anything of the builder to lie in the strip it builds into. Nothing welds to its building face (`weldBox`, `SLIPWAY_FACE_GAP`), so a module against
  it is not attached by it and the ship editor does not snap one onto it. A slipway's fittings
  are `SLIPWAY_MASS_PER_AREA` of its floor, and it pumps `SLIPWAY_PUMP_PER_METRE` for every metre of its
  width. The editor sets the ship, offering the one being drawn among them, how many it keeps and which way
  it lies, and turns the slipway for a ship that fits only side first. Evolution adds one as rarely as a pad
  (0.5), nudges the count, turns it a quarter now and then, and in a fleet points it at a ship, itself
  among them, as it points a pad at a fighter. **A slipway builds like a printer** (`Ships.build`, `sim/slipway.ts`): short of the ships it
  keeps, counted as a pad counts its fighters, it builds `SLIPWAY_STEP` (a metre) of the ship at a time
  from the end that leads out, every module the cut crosses a shell from its foremost face as far as the
  cut and every module wholly ahead of it whole but for its fittings (`printedCraft`). A module turned off
  the slipway's axis, whose shell would reach back past the cut into the builder, waits until the cut has
  passed it and is built whole. A ship building itself builds a twin of its design (`twinOf`): the same
  design, so it builds itself in turn, but one whose modules neither it nor its builder mistakes for its own
  while the two are one body. Each step is a remade hull: the
  part built is taken out and put back pushed out by a step, its cut at the slipway's face, one body with
  the builder, held by a slipway dock on each piece it is in, since a design that joins up only further aft
  is in pieces until it does. A step's work is `SLIPWAY_BUILD_PER_METRE` of the slipway's width, its walls
  paid for in metal and charge from the slipway's piece of hull at robots' prices, and it waits while
  anything is where the part built would go. **A slipway reaches only what is within a step of its face**,
  and finishes it before the next step pushes it out of reach: before every step it fits out, and mends,
  each module of the ship there that is not whole, cores first, at the same rate and price (`tendAtFace`),
  so a module comes away from the face whole and none is left to fit at the end but the stern's. With its
  walls all up and its stern whole it fills it from what the builder can spare as a pad does, and lets it
  go once it holds its own doctrine's `launchFuel`, `launchMetal` and `launchCharge`, or the builder has no
  more to spare and is not anchored to get more, pushing the two apart at `SLIPWAY_PUSH` (2 m/s) as a stage separates; the ship it built keeps its
  engines off while any of their flames would play on its builder, for up to `SLIPWAY_CLEAR_TIME`, unless
  it is drifting back into it, as a well under a builder anchored to its rock pulls it. Until then it is held doing nothing, its engines off, its guns silent and its own pads and slipways idle; let go, it builds what its design does. A builder that could still
  build an armed ship is armed, and a slipway building is busy, for a battle's decision, as a pad is.
  **A pad or slipway may build only anchored** (`buildAnchored`): it lays a new craft down only while its
  ship's claw holds something, a slipway works only then, and the claw holds on until what it builds is
  let go, so a miner builds held still where it mines rather than flying about with half a ship on its
  stern. A ship that wants to build so goes to anchor whether or not it has room for anything the rock
  holds, and its claw grips for that alone. Set per pad and slipway, so a ship can build its escort
  anywhere and its own kind only anchored; evolution flips it. The
  `shipyard` scenario has a Shipyard build and fit out a Scavenger in a little over three minutes, fill it,
  and let it go at about four and a half.
  **A fighter bay** (`fighterBay`) is a hangar in the hull, the proper way to build a carrier where a pad is the
  light one ([SCS-330](https://linear.app/space-combat-simulation/issue/SCS-330)). It is always thick, so it must
  be more than a deck across both ways, and its **door** is the face it points along, as a slipway's building
  face is. It holds any ship that fits, a fighter or not, but one setting out with craft of its own
  ([SCS-378](https://linear.app/space-combat-simulation/issue/SCS-378)): one that is not a fighter it builds and
  lets out as soon as it is ready, as a slipway does, under cover, and it does not come back, since only a fighter
  lands; such a ship flies in its own modules' layers, so its bay's doorway must be clear of anything of the ship.
  Fighters fly over the hull layer, so a thin module may be welded across the front of it, which lends
  it none of the bay's depth (`depthBox`) and so stays thin
  ([SCS-377](https://linear.app/space-combat-simulation/issue/SCS-377)); it is a blueprint problem for anything
  raised into the weapons layer to lie in front of it, as wide as the bay and as far out as its craft is long or
  its door's leaves stand open (`bayDoorway`). It names a fighter
  (`craft`, from the `hangar` as a pad's is, the fleet's design of that name in a fleet), and is laid out round it
  (`bayLayout`): **a slot** the fighter's size for each it holds (`slots`, as many as fit by default, set apart
  from how many it sets out with), in lanes across the door and rows down its depth, lying nose to the door if it fits that way and
  across it if not, with `BAY_CLEARANCE` to spare so one that fits can be flown in; one that fits neither way is
  a blueprint problem. **Its catapult** takes the lane it launches from, from the door in (`catapult`, a share
  of the way from one fighter's length to the whole depth, the whole depth by default): its first slot lies at the runway's back, and the
  catapult pushes a fighter until its middle is at the door, with a force of `CATAPULT_PRESSURE` over the slot at
  its back (as wide as the fighter's narrower side and as long as it lies), so a longer catapult launches faster,
  as the square root of its length, and a lighter fighter faster than a heavy one: about 10 m/s for a Raider off
  one the whole bay long, and 16 m/s for a KKV. Each launch draws its fighter's launch energy over
  `CATAPULT_EFFICIENCY` in charge from the bay's piece of hull, and a fighter waits until there is enough. Once a
  launched fighter is clear of the door, the bay waits before the next: for its catapult to charge up again, the launch's charge over `CATAPULT_POWER_PER_VOLUME` of
  its rail, and for the next fighter to be brought onto it from a magazine by the runway, `BAY_HANDLING_TIME`
  by the share of the bay's floor its fighter covers (`bayHandling`), whichever is longer: about 5 s for the
  Torpedo Boat and 8 s for the Replicator. More
  slots than fit beside the runway is a blueprint problem. A smaller fighter takes a whole slot, and a bigger one
  that fits the bay takes as many as it covers. Its three walls are each a tenth of its smaller side thick
  (`BAY_WALL_SHARE`), drawn and met alike: a hull meets only the walls, so a fighter can fly in between them. Its slots and
  runway are empty room, a fighter's box for each slot and past the first the runway as wide as the fighter's
  narrower side, each as high as the fighter, and weigh nothing; its catapult's rail runs the whole runway, as
  wide as that and `CATAPULT_RAIL_DEPTH` deep in the floor, at `CATAPULT_DENSITY`; the rest is workshop, at
  `BAY_WORKSHOP_MASS_PER_VOLUME` (`BayVolumes`). With its thick walls it weighs well over a pad for the same fighter.
  **What its slots, runway and rail leave of its interior is its workshop**: it mends and builds at `BAY_WORK_PER_VOLUME`
  of the workshop's volume, so a bay trades holding many against building fast, and pumps `BAY_PUMP_PER_METRE` for every metre of
  its door. It sets out with up to as many as it holds stowed (`docked`, a count), and builds the fighters it
  keeps (`keep`). **Its door shuts it** ([SCS-375](https://linear.app/space-combat-simulation/issue/SCS-375)): a
  panel `BAY_DOOR_SHARE` of its smaller side thick across the front of the module, the bay's inside stopping
  short of it by as much, so a shut door is seen and anything not using the bay meets a solid front. Each half
  is two leaves: the outer hinged in its side wall, its face flush with the module's side, and the inner hinged
  to it, its free edge running along the door's line out to the side wall's face. They fold out as the door
  opens until they stand forward in a shallow V, clear of the doorway but in the way of a fighter coming in off
  its line (`bayDoorLeaves`); open, only the leaves are met, and the hull's bounding circle takes them in. A door opens or
  shuts in `BAY_DOOR_TIME` by the square root of its width in metres (a wider one has bigger motors), drawing
  nothing. It opens only for the bay's own traffic: once a fighter is ready to launch and wants to go, which
  waits for it, and stays open between launches while one does, until one let out has drifted clear, and while a fighter making for the bay is within three standoffs of the
  door; a fighter waits out in front until it is wide open. Shut otherwise, and shut on a bay broken away or a
  carrier gone. In front of an open door, fighters keep clear of the carrier from past the leaves' ends, and
  between them only of the leaves. The view draws the leaves as they stand. In 3D a bay is the hollow it is: a floor and a roof as thick as its walls
  are drawn, its back and side walls the module's whole depth, its workshop a block against its back wall as big as the
  workshop's volume and the room behind the launch slot allow, and its front open where the leaves swing, so a craft
  is seen inside through the open door and nowhere else. **Behind an open door a bay has a holding field**, as a pad
  has (`padField`), over its inside and out of its door as far as `BAY_FIELD_REACH` of its catapult's runway: it
  takes hold of a fighter coming in to land, which hands itself over and cuts its engines, and draws it to
  where it is stowed, squared up to lie the way it fits, pushing as hard as the catapult does (the catapult is
  what moves fighters in a bay), fading to nothing at the end of its reach, for charge as a pad's field costs. The editor draws the door as a gap in its walls with an arrow out through it, and sets the
  fighter, how many set out, how many it keeps, its slots and its catapult, and shows how many slots fit, how
  fast it launches and its workshop's share. Evolution adds one as a pad (0.5), nudges the counts and the
  catapult, and in a fleet points it at a fighter as it does a pad.
  **A fighter comes into a bay through its door, and stowed it is not a body**: it picks a bay with a place free
  as it would a pad, flies round the hull to a point out in front of the door and stops there, turned to lie the
  way it fits the bay: nose or tail to the door where it fits that way, else across it. One small enough to fit
  whichever way it is turned, its furthest corner from its centre of mass inside the bay's walls, need not turn,
  so one that cannot stop spinning still gets in. Then it centres on the door and creeps in to the middle of the
  bay. Out in front of the door, in a wedge flaring at 45° from its
  edges, it does not keep clear of the bay it is entering, as it would of anything else raised on the hull;
  from any other side it does, and once through the door it keeps clear of nothing of that ship, whose walls
  are all round it. Once the whole of it is inside the bay's walls, moving with the carrier to within
  `BAY_SPEED`, it is taken in, if it is alone on its body; so is one of the carrier's own fighters that has
  come to lie in one of its bays without making for it, as one that gave up landing partway through the door: its body leaves
  the world and the bay keeps it as a record (`Stowed`) of its design, name, and of each module what it holds,
  how much of it is built and the damage and missing fittings it has, which weighs on its carrier at the bay; a
  shell part built or a module spent is not kept, and goes as discarded. Inside, the bay works on one fighter at a time,
  the one nearest ready first: mends and builds it back at the bay's rate, paid as a pad's mending is, then fills
  it from what the carrier can spare. A fighter the bay keeps but is short of it starts as a record owing its
  whole build. One whole, or as whole as the carrier can pay to make it, and loaded, leaves when a pad would let it go, but
  not one still being built, nor one without a core and an engine to fly with: it is
  spawned at the back of the catapult's runway, nose to the door if it fits that way and across it if not,
  carrying the damage it still has and without any module it still lacks, and carried out by the catapult,
  the push given back to the carrier, moving and turning as the bay does until the whole of it is past the module's front, clear of the door's thickness as well as through it (short of that
  it overlaps its carrier and would take itself for having fallen against it, lighting its engines there), so the carrier manoeuvring does not knock it about the
  bay's walls; one at a time, never while
  a ship under control lies in the bay or over the doorway (wreckage there does not stop it). Like a ship off a slipway, it drifts clear with its engines off while they
  would burn its carrier, and always while it is still being carried out of the bay, unless it falls back against
  it once out, as a well can pull it, and the bay lets the
  next out only once it has, or a fighter burning out of the door would play its exhaust on the one behind it. A bay that can no longer grip loses what is
  stowed in it, as a robot bay destroyed loses its robots, and so does a carrier gone; what is lost is discarded.
  For a battle's decision and a match's score, a stowed fighter counts as the fighter it is while its carrier is
  under control: armed if it can fight, surviving with the hull it went in with, able to do all its design can,
  and the ship it comes out as takes over its place in the match. The view draws a berth light across the bay's
  back wall for every one of its fighter it holds ([SCS-381](https://linear.app/space-combat-simulation/issue/SCS-381)),
  one lit for each craft in it, ready ones first: green ready to go, amber being serviced (mended, refuelled or
  rearmed) and blue being built, those two filling as the work goes and faint while the bay cannot pay for it.
  Down its catapult's runway runs a launch track, on every bay (one that names no craft has no slot to start it
  at, so it starts half the module's width in from the back), drawn as a hull gun's load is: amber filling as the wait for its
  next launch (`bayReadyAt`) runs, green once a craft is ready and waiting, grey with none ready. A pulse as long
  as each craft the catapult is throwing out, or the field pulling in, lies where it does along the track,
  brightest at the end it moves towards, so one thrown out runs off the track at the door as the craft appears from
  under the roof. Where the field reaches out in front of the open door while it pulls a ship in, it glows across the
  doorway, brightest at the door and fading to nothing at its reach, and a glow surrounds each core with landing gear
  of whatever a pad's or a bay's field is holding, as bright as it is working. What a bay sets out with is counted in the
  budget whole, its build time included, since nothing builds it in the time before the battle as a pad does.
  **A port** (`port`) is a coupling on a hull's side, never thick, with a pump of `PORT_PUMP_PER_METRE` for
  every metre of its face. Anything but a fighter with a working port that is down to its
  `refuelBelow` picks a
  friend's free port as it would a pad — from a friend under control and not refuelling itself — comes to a
  point one of its own radii off it, flown mains-first — from anywhere but out in front of the port, first
  circling the friend's hull as a fighter does a pad, to a point a radius of the friend's off the port — lines
  up face to face on the port's axis, and closes
  the last stretch at half a metre a second. Two ports mate when they meet within 30° of face to face at no
  more than `PORT_SPEED` and one of the two ships was making for exactly that pair; fuel then passes, through
  the narrower coupling, into whichever is refuelling from what the other can spare above its own
  reserve, and they part when it is full, nothing more can be spared, or either is given an order. A
  ship with a claw as well docks only once it is that low, and is filled until full; above it, it scavenges
  by its `scavengeFuelBelow` instead, so a tender with `scavengeFuelBelow` set high scavenges whenever it has room worth
  the trip and takes fuel from its carrier only when it is nearly dry. Which ship a port fills is the one
  that is docking for fuel, not one that is out scavenging (`Ships.docking`). **A ship can deliver fuel
  unasked** (`deliverFuelAbove`, zero, never, by default): with a port and more than that share of a load,
  once it is full or can find nothing left to scavenge, it takes what it holds over that share to the
  friend's port that takes the most for the time, docks, and pumps it across whether the friend is asking or
  not, parting once the friend is full or it is down to that share. Of
  two ships docked by ports the smaller idles and the larger flies the pair. A ship does not shy away from a
  friend coming to land on it or dock with it, nor from its own fighters at all — those that last set out from
  or landed on it — trusting them to keep clear, so a carrier does not run from its wing. The stock **Tanker** carries a great tank and a port on each
  beam; the `tanker` scenario has two Pickets dock on either side of one. **Any dock lets go the moment an
  armed enemy is within reach of the pair**, when the ship being filled minds danger (`scavengeDanger` above
  zero for a claw, `dockDanger` for a pad or a port) — a pad once the fighter holds what it leaves with
  (`launchFuel`, below) — and while one is, no claw grips, no fighter lands and no
  port mates for it. Docking is with a friend and stealing fuel is from a wreck or an enemy, so the two are
  wary by separate numbers, and by default only a claw is. **No ship parts from another, nor from
  a rock, while its companion is off its core's piece of hull**: whatever would have it let go, danger or an order,
  it calls the companion in first, job or no job, and lets go once it is across. So does a slipway or a friend's
  dock, and a refit leaves the claw it is moored by until then. Only being shot, torn or knocked loose leaves it behind.
  **A repair robot looks like the companion's kin** (`render/robot.ts`, drawn alike in 2D and 3D): the same faceted head and
  abdomen, 1.2 m long, but with its head tucked a third of the way into its abdomen, two eyes, and a flat bottom just off the hull, a little below its widest, so it sits low. Its gauges are
  the same cells, charge on its left and metal on its right. It has legs, but they never show past its body, as there may be hundreds of robots
  and all of them are drawn at once. At work it stays level, with a small flickering light and a few sparks at its tools (`render/robotWork.ts`),
  drawn over the hull without lighting it; further out the light is a point, so a hull being mended twinkles, and further still nothing. Zoomed out, its panels go first, then its shape, for a dot.
  **The companion is a construction robot that happens to look like a spider** (`render/companion.ts`, drawn alike in 2D and 3D): a small head, a bulbous
  abdomen that is its metal store and battery, and eight long thin legs for next to no gravity, the front two shorter as they are its
  hands. Its gauges are cells in flat panels round its abdomen, charge on its left and metal on its right. It stands 1 m off the hull to
  its middle, its shadow falling well clear, and folds down onto its pad whenever it is home. **Its body and feet are simulated**
  (`sim/companionBody.ts`): four feet stay planted while the other four step, in long strides, quicker the faster it goes; a planted foot
  never slides, and each is put on the nearest hull to where it would rest, or held up where there is none in reach. **Its legs are kept from tangling:**
  each has a wedge of ground of its own, between lines that spread out from midway between its hip and the next, and puts its foot nowhere else, so no two
  legs cross. A foot about to leave its wedge, or whose leg is out straight, is up and stepping at once, while three others hold. Only skidding in to land do they trail across each other. It takes
  0.8 s to rise off its pad before it goes anywhere, and as long to settle. **At work** it stands on the hull beside the job, its whole
  body tipped nose down and its hands either side of two short points under its eyes, which weld what it builds or mends and cut
  what it takes apart, with light and sparks (`render/companionWork.ts`), shuffling round to another side of it every few seconds, unless it is too small for it to stand on. **Any robot stands on what a part is welded to, to work on one too small to
  stand on** (`footholdOf`, `sim/robots.ts`): its block less than 0.8 m across, or 1.2 m for the companion, which so builds an engine from its core. Starting a module, a repair robot stands at the edge that will join on to, spread along it with the rest, and reaches over it. As the module grows, one more of them walks onto it for each `ROBOT_WORK_AREA` it has, the rest still working from beside it until all are on or it is up; and they come back off one they are taking apart the same way (`shareOut`). A repair robot is lost with what it stands on.
  **The companion crosses open space where the campaign gives it a part to fetch, and only then** (`sim/shipLeap.ts`): it
  leaps for a wreck near its ship, takes that part off it and leaps back. It walks to the edge nearest its mark, sets its feet, draws back, rocks
  forward once as if to go and thinks better of it, then springs (`sim/companionJump.ts`), its ship neither turning nor burning until it is off, nor, while it is on its way back, correcting the last 2 m/s of its speed under it.
  It pushes off from the hull, unevenly, which leaves it turning at about 55° a second, and cannot steer after, so the leap goes a
  little wide, by more the further it is and the more the two hulls drift, and what it leaves and lands on is pushed by it. In flight its legs are spread out all round it, and as it reaches for the hull none folds in under its body. It leaves only when
  a miss is under 1 in 500, from the furthest out that way if something stands in the way from everywhere, judged by how its mark will have turned by the time it gets there, and until then says whether its ship has to be closer or slower; laden, it leaps slower. **It skids in to land**
  (`sim/companionSkid.ts`): it meets the far hull as fast as it leapt and slides on over it, still turning, its feet dragged along behind on
  taut legs. Each foot takes its own chances: it glances off, scrapes along and loses contact, or gets a hold, which either stops it with a
  jerk or is torn loose, and none is picked to be the one that holds. Each tug pulls as hard on the hull as on it. Its weight is in its abdomen, behind its hips, so a pull on any leg swings its abdomen on round past what has hold, and it mostly ends up facing back the way it came, much as somebody sliding who grabs hold with their hands would. It clings harder where the hull runs out, and always
  stops; then it hangs from its hold, eases its body over the feet that have hold, and back far enough over the hull for the rest to go down where they naturally would, and stays there another second or so, shaking itself. Those that had hold never let go until that is over, and it does nothing else before then. Its feet strike sparks, and what they scrape off its
  speed goes into the hull as damage: far too little to matter, but each scratch shows until that part is mended (`sim/scars.ts`). It holds on to the
  block of a module alone, never an engine's bell, a gun's barrel or a claw's arms.
  A foot with no hull in reach as it lands is held out towards the nearest, ready to take hold. If it misses it scrabbles for a hold, then curls up and goes still, its knees out all round it, uncurling to reach for its ship when that comes near. It is then adrift, and any part of
  its own ship passing within 2 m picks it up, which is what the order to recover it flies for. In open space a
  round or beam through it destroys it, once it is clear of the hull it left.
  **The companion outlives what it stands on.** Destroyed under it, the part throws it clear at 1 m/s, and it is adrift. Broken off with it on, the piece carries it along, and the same
  order brings the ship close by and still, for it to jump back; or the ship takes the piece in its claw, and it walks home. A piece carrying it round
  faster than 1.2 m/s cannot be jumped from, so it lets go of that once its ship is beside it, and is picked up. It waits rather than step onto a part that will burn through within 3 s, whosever flame it is.
  It is lost for good only if hit in open space, caught in a circle of space as a probe comes, or left behind as one leaves. While it has a part to fetch its ship lets no more than 0.3 m/s of drift be, where it would otherwise let 5 be. **A claw also lets go of a hulk bearing down on
  it**, one that will hit within its `avoidHorizon`, for a ship that keeps out of the way at all: anything
  under control keeps clear of it, but a hulk cannot, and dragging a wreck it cannot dodge. Closing on a
  source, it keeps clear of hulks and of nothing else.
  **A layout may set out as ships docked port to port.** Where the only thing joining two parts of a layout
  is a pair of ports face to face, and every part has a core of its own, it is spawned as one ship per part,
  docked at those ports, rather than welded: each flies its own part and can let go. The fighters on its pads
  launch onto whichever part carries them. The stock **Beam Carrier** is built this way: eight pads, each
  with a battery beside it, a Dinky Beam on every pad, and a tender with a claw docked amidships. It is
  reinforced and armed only with two light turrets, so its fighters do the fighting. In the
  `beamCarrier` scenario its tender, above the carrier's fuel reserve of a tenth, casts off at once to scavenge
  from two wrecks, and once full brings what it holds over three fifths back to the carrier; its fighters fight
  a wave of eight Dinkies on their batteries and come back to the pads, leaving with every store full.
  **Metal.** A `hold` archetype whose interior is metal (`METAL_DENSITY`, steel racked about half solid), and
  by default a twentieth of a core's interior past its computing (`CORE_METAL_SHARE`), the rest of it still fuel, so
  a bare core with one gun can fire a few rounds. A gun loads each round whole from the holds and cores on its
  own piece of hull, as an engine draws fuel from its tanks, before it reloads, and waits empty, its reload not
  begun, while they have less than a round's casing. **Fuel is a gun's propellant and a shell's bursting charge**: a gun claims its next
  round's whole from the tanks on its piece of hull as its reload begins, with the round's casing, all of it or
  none, so it either reloads or waits empty and is never left stuck part way, and an engine cannot burn fuel a
  reload has begun on. Its charge it draws as it reloads, so it reloads only as fast as its batteries and
  generators supply it. It starts a battle as far through its
  first reload as the time before it allowed, the budget having paid for that round's metal and fuel. The
  propellant is the muzzle energy at `PROPELLANT_ENERGY`, 1.2 MJ/kg (the 16"/50's 297 kg charge), so it goes
  with the square of muzzle speed: about a fifth of the round's mass at 700 m/s, nearly all of it at 1500,
  which is what a long barrel costs a shot. Its gas recoils too, leaving `GAS_RECOIL` (1.5) times as fast as
  the round. A ship weighs its metal and fuel and gets lighter by every round that leaves and everything that
  fired it, so a shot keeps the momentum of hull and round together. Fuel and metal are kept
  by the same per-module, per-piece store (`sim/store.ts`): metal goes with its hold through a sever or a
  weld, and a hold or core may start part full (`fill`). A hold may be shaped, is shot at as plating and has
  no failure mode of its own. The editor has a Hold and shows a module's metal and a ship's, how many rounds
  a selected gun can load from what its piece of hull sets out with, and how many rounds of its main gun — the
  main battery's heaviest — the ship sets out with; the battle draws a hold's gauge as it draws a tank's, and
  evolution draws holds at a weight of two. The Dinky and the TIE, whose
  cores are too small to carry any, each give a slice of a tank to a hold.
  **A fighter rearms on a pad.** Once its metal is down to its doctrine's `rearmBelow` of a full load — at
  zero, the default, once it cannot load another round; below zero, never — it makes for a friend's pad as
  it would for fuel, and whichever of the two thresholds sent it, it comes back for both. A pad pumps metal
  alongside fuel, each at its rate, from what the carrier can spare above its own `rearmBelow`, and lets go
  once the fighter holds its doctrine's `launchFuel`, `launchMetal` and `launchCharge` of a full load of
  each — all of it by default — or the carrier has no more of one to give. So a fighter can come back early
  for fuel and still leave full. A pad is scored by the fuel and metal it would hand over. The `rearm`
  scenario has three Dinkies fire themselves dry at a hulk and take turns on a Tender's two pads.
  **A fighter goes to a pad to be mended.** Once it is no more whole than its doctrine's `repairBelow` —
  the lower of its weakest core's integrity and the share of the mass it set out with that is still sound, a
  module lost counting for none — it makes for a friend's pad as it would for fuel, and comes back for fuel,
  metal and charge too. It goes only to a pad whose piece of hull has the charge and metal to mend with. The
  default is 0.6, a little above where a core's control cuts out (0.4); zero never goes. It goes as well once
  no more of its main guns work than its `repairArmed`, however whole it is otherwise: a gun is not always
  much of a fighter's mass. Below zero, the default, never; one with no main guns never goes for this.
  **Power: generators and batteries.** A `generator` makes power by its interior
  (`GENERATOR_POWER_PER_VOLUME`) for as long as it works, needing nothing and giving off nothing. A
  `battery` holds charge by its interior (`BATTERY_ENERGY_PER_VOLUME`) and passes it in or out at a rate set
  by its sides, perimeter times depth (`BATTERY_POWER_PER_AREA`), so several small batteries in the room of
  one big one hold less but deliver faster. Charge is the third store (`sim/charge.ts`, on `sim/store.ts`):
  per module and per piece of hull, weighing nothing. Each step a piece's generators make what damage leaves
  them; loads draw from that first and then from the batteries, each battery limited by its rate (a robot, a
  pad or a slipway, drawing between one step's flying and the next, takes from the generators first and
  then from the batteries however fast); what nothing used charges the batteries as the next step begins, as
  far as their room and rate allow, and the rest is lost. A battery
  holds less as its cells break (`DamageEffect.Storage`, charge past that lost) and passes less as its wiring
  goes (`Discharge`); a generator gives out as an engine does (`Generation`). A battery may start part full
  (`fill`). The editor has a Power group and shows a ship's generation, storage and peak discharge; the
  battle draws a battery's gauge in violet and a generator as a violet disc. **A beam's reload is paid for
  in charge**: over its reload it draws the energy its bank holds from its piece of hull, the main battery
  first, and reloads only as fast as that comes; with power to spare it reloads at its own gear's rate as
  before, and with none it fires once. **A core carries a generator and a battery**, by default in a tenth of its spare
  interior each (`CORE_GENERATOR_SHARE`, `CORE_BATTERY_SHARE`), taken from its fuel, the generator no bigger
  than `CORE_GENERATOR_MAX_VOLUME` (2 m³) and the rest of its tenth left as fuel, so a core runs a small beam
  but a big one is not a power plant; damage takes them as it takes a generator's and a battery's. **A core
  draws what it holds**: its own fuel, charge and metal as gauges in three of its corners and its generator as
  a disc in the fourth, each sized by the square root of its share of the room so that a small share still
  shows, and the middle left for the ship's name. The Laser
  Frigate and the Beam Gunship, whose cores alone would run their beams at an eighth and a fifth of their
  rate, each give a slice of a tank or plating to a generator. The editor shows what a ship's beams draw
  firing flat out beside what it generates. Severed chunks take their own power: charge goes with its
  module, as fuel and metal do. **Docks pass charge**: a pad fills what has landed on it, and a port the ship that is
  refuelling, at `DOCK_POWER_PER_METRE` of the part's width, from what the giver can spare above its
  reserve; a dock holds until charge is full too, and a fighter whose batteries are down to its
  `rechargeBelow` goes to a pad for charge alone. A battery's room is what damage leaves it, so a pad never
  holds a fighter to fill cells that are broken. Evolution draws batteries and generators at a weight of
  one each, and a mutation does not turn either, since neither has a facing that matters.
- **Next:** §8 steps 17–18 in order — the WebGL viewer (PixiJS), then the campaign (ROADMAP.md §8 has why). Every
  step before them is built, step 16, the React UI, last: every screen is a route of one React app, built by
  Vite to `dist/index.html`, one file that opens from disk, with Linaria, Storybook with a story and
  accessibility check per component, and ESLint with the import boundaries. Its routes go by the hash
  (`#/library`) inside a shell that links them, and read one shared library and view settings
  (`features/storage/`), re-rendering on any save, another tab's included. A ship has a category, which every list of ships groups by, and is known by its category and name together, so two can share a name in different categories. The stock ships are Stock or Star Wars, and Stock is kept for them; a player's ship with no category of its own, or Stock, is saved under My ships, while one saved under Star Wars sits beside the stock ships there, and a ship made or changed in a skirmish is filed under the skirmish's name. The Library route lists every ship and fleet, each with Edit, which opens it in its editor, and Test, which fights it in a custom battle. The Effects route shows the battle's effects on their own — guns firing and their shells bursting, hits, collisions, beams, plumes, burns and leaks — each a small scene (`host/effectsScene.ts`) drawn by the battle's renderer, looped, slowed down, scrubbed and lit by any scene's light, for checking how they are drawn by eye. The Icon maker route (`#/icon`, `host/iconPicture.ts`) draws any design or fleet with the battle's renderer on a transparent background — facing any way, in any side's colours or its own, pushing any way and turning either way as hard as asked, with its engines burning as the battle would allocate them to, each of its guns at rest or pointed its own way within its arc and, if asked, firing since a given time ago, its muzzle flashes, rounds in flight, bursts or beam drawn as they would be by then, in any scene's light, drawn at a chosen size so a small one comes out bolder, with the grid, arrowhead, names, selection ring and gun arcs each on or off — then crops it, fits it to a square by its hull alone, its flames and markers left to run out of the frame — zoomed in past its edges and moved about the frame if asked, by dragging or by number — with an outline round its hull but not its flames or gunfire, a background of any size and stronger colours if asked, and hands it over as PNGs at the usual icon sizes or a favicon.ico. Its settings are saved and loaded as a JSON file, naming a stock design or fleet and carrying any other whole; `app/routes/icon/icon.json` is the one it starts from, which `pnpm icon` draws headlessly through the page, so the icon can be made again after a change to the renderer. The Battle route runs any scene on
  the wall clock through `BattleCanvas`, a canvas React mounts and leaves to `battleView`, with figures read
  off it at 10 Hz: pause, step, reset, fit, the scrub bar and the speed, a custom battle set up beside it, kept between visits, each side a step from its editor and back,
  orders, doctrine and ships added from controls over it; old shared battle links open it. The Fleet and Ship
  routes draw through `fleetCanvas` and `shipCanvas`, engines of the same kind, with their panels in React,
  and hand designs and fleets to each other in the address. The Skirmish route fights its rounds on
  `BattleCanvas`, while the skirmish, its history and the enemy's search live in a provider above the routes,
  so the search goes on while the player is elsewhere. The Evolution route fights its run in a worker, held in a provider above the routes
  as the skirmish is, so it goes on while the tab is hidden or the player is elsewhere and is found as it was on coming back, breeds the opening it previews in another so the page never hangs on it, holds a copy built from what the worker sends, replays its matches on
  `BattleCanvas` from that record, and kept the old page's settings. Nothing of the old pages is left.
  Repair, construction and salvage, one mechanism, is built in all six stages:
  damage shedding mass, pads mending landed fighters, robots mending their own hull, lost and built anew,
  lost modules rebuilt by robots and by pads, and robots taking wreckage apart into metal, with doctrine that
  sends a fighter in to be mended and a ship out to wrecks for their metal, flown by the stock Salvager.
  In-battle construction (§8 step 12) and harvesting wrecks (step 13) are built on it. So are orders
  (step 14), built in full: telling ships what to do mid-battle, from the paused battle. The viewer's battle
  can be wound back from checkpoints. Picked-out ships are told by right-click or an order bar, and the
  orders are logged so a rewind or a link replays them: attack, defend and ram, each with a distance and
  speed over doctrine's if told; a waypoint, to go close to anything and stay there, or, queued one after another, a route
  passed on from goal by goal, which evolution gives every ship for the course of a race; dock, scavenge and deliver; and Flee (W, or Enter for every enemy), running
  from every armed enemy, from one, or hiding behind a friend or wreck until told otherwise. Doctrine, build
  counts and remodelling are settings beside them, from a doctrine panel and a design picker. _Redesign_ edits a ship
  where it is: the battle is held, its view swings round to have the ship square on, and the ship editor comes up
  with the battle still drawn round the design. Under doctrine
  a ship withdraws at `fleeArmed` of what it fights or works with, or with nothing to fight or work with
  while an armed enemy is about, hiding within `hideRange` or fleeing. The skirmish's rounds take orders
  too, for the player's ships, and can be wound back; its enemy still answers the fleet as doctrine flies
  it, by a margin. For trying things out, the Simulator can also add a ship from the library to any side
  mid-battle (Add ship: press where it goes, drag for how fast), a sandbox tool no game mode offers. What
  is left of orders is in ROADMAP.md §12. Mining (step 15) is begun: wells move on rails, and an asteroid's
  `kernel`, an indestructible convex polygon on no side, rides one on a pinned body (the Kernels scene); round it
  are rings of rock wedges, each a share ore and ice, drawn with minors from a seed into a battle's map,
  clear of the ships (the Asteroid Field scene), and offered by the custom battle, evolution and the
  skirmish. Rock that meets rock slowly sticks, torn or not, and the two go on as one body: a minor onto a major rides its rail, and two majors never weld. A claw moors its ship to an asteroid, as a pad parks a fighter, and its robots cross onto the rock to mine it into one hold, ore as metal and ice as fuel, and a claw alone melts ice;
  scavenging goes for asteroids by what they hold (the Mining scene). An asteroid picked out in the
  viewer shows what is left in it, and while it is being taken how soon it will be mined out at that rate — as it does for the asteroid a ship picked out alone is mining — and a right-click on one sends the picked ships with claws to mine it, and the rest to it. A right-click on a ship's tile in the fleet strips, or on its close-up, orders as one on the ship itself does.
  A claw ship closes jaws first, round asteroids in its way, at doctrine's `clawSpeed`, and passes over an
  asteroid an enemy has hold of, and a source friends already take the room round, moored to it or on
  their way: each takes doctrine's `claimSpacing` (four) of its own widths of the ring its middle sits on
  round it (`claimsOf`), so a small rock is one big ship's, and a small ship does not crowd a big friend
  off it. **It comes in square to the surface** (`chooseGrip`, `squareUp`): it
  picks a point on an outside face of its source, preferring one wide enough for its jaws and
  with room out in front of it, four of its radii deep and its width across, so not the floor of a notch or beside a gun,
  and among those the shortest way round for how rich its rock is in ore and ice, so its robots start on the vein;
  one facing away from it only if it has that room;
  never a hull mount's barrels or lenses, nor another claw's arms, nor the face of the block they stand on, which a claw does not
  close on (`Contacts.outlet`), so it goes round to another face; keeps it in the source's frame, so it turns with a tumbling wreck, and looks again each second until
  near its gate, or once the face's module is spent. It makes for that gate, a radius out along the face's
  normal, going round its source rather than across it. **Where its source is turning it plans where to meet it**
  (`planEntry`): it comes on to the gate's circle as fast round as the source turns there and as fast in as it
  means to touch down, so straight in at no spin and nearer the tangent the faster it turns, and picks the face
  that will be there as it arrives. Its jaws are on the source's middle until near and then turned on to the face, and once on that
  line and square to the face closes straight in at the speed it means to touch down at, braking for it on
  the way to the gate rather than near the face, where its retros' exhaust would shove and spin what it was
  closing on; all moving as that point of the source does, carried round with it if it spins, once it is near
  the gate, the turning of its own way in allowed for (without which it circled the gate rather than settling there), and held against its well's pull, which it otherwise lagged by a metre a second. **One spinning too
  fast to be carried round with** (`spinsTooFast`), which it is sent after only by an order, it does not line up
  with: it closes straight in, its claw rather than its own middle on the middle of it (`jawsBearing`), and takes whichever face comes round to it, until it has slowed by a sixth more. It
  touches down no faster than its claw's arms could stop it by the depth they close at (`clawArrival`): 1.5 m/s
  for a light ship that can brake and push sideways, so as to crush little of what it takes hold of, the middle of the
  claw's band for one that cannot, and slower for a heavy one, whose claw was otherwise driven
  home and torn off. Its pilot backs off from a source it is pressed against, to come again, but not while its claw's arms are still going in. One that cannot turn both ways closes on the middle as before, and so does **one with nothing to push it
  sideways, or on the way its claw points** (`turnToBurn`), which first turns to burn while there is time to turn back. With
  nothing to push it on, it gathers only the speed it can turn back and brake from, burns off all its drift in the same turn,
  coasts in jaws first, and if it misses backs off for another run (`backsOff`). While it brings
  its claw to a source, none of the rest of it catches on a torn edge, so an engine that knocks against the source does not
  hold it there, and a hulk the far side of that source is not in its way. A miss alongside
  its source no longer counts against that source the speed the bounce left it at, so it comes round
  again rather than going off after another. The Rival Mines scene has a Replicator on each of two
  majors, which mine them and build copies of themselves anchored. Their fighter bays build Dinky Raiders, which
  set out at ten times their reach and do not escort, so the two sides fight within the golden's run.
  Mining is built; what is left of it is in ROADMAP.md §12, for later.
  Alongside it, §8 step 5's skirmish: an endless loop against an enemy fleet that evolves to beat the
  player's, planned in ROADMAP.md §8. Evolution keeps the skirmish's sense of quiet, though it plays a match on until every side is quiet before naming a winner. Its loop is built without the evolving enemy (the Skirmish route,
  `scenarios/skirmish.ts`): pick a stock enemy, whose bill is the budget unless the player sets their own, under a limit on ships, cores a ship and spread (20, 1 and 500 m unless set; the enemy keeps every ship, core and the spread it starts with, but the player is held to the limits, as they build after). A ship with one core breaks into pieces that drift, so the core limit stops a fleet winning by pieces of its ships that fly on and fight each on its own, without having paid for a ship each; a skirmish saved before it goes on without one, each round's gap and starting speeds drawn from optional ± spreads on its seed; fight a fixed round — which, like every battle the skirmish shows (a match watched again, the search, the answer), picks out every ship of the player's still under control once it is under way, framed with what they fight, unless the player has picked first, so they are followed rather than specks; Escape still opens the menu until the player picks for themselves — decided by
  `scenarios/decision.ts` once one side has fired or rammed in the last 30 s and the other has not, which
  counts only once both have fired, so slow ships closing from far off are not out before they are in range;
  ramming counts as firing only while the rammer gets closer to its target than it has been, so one that
  circles goes quiet, its mark following it out after the start or a hit it lands until it turns back,
  and while it closes the side it is closing on is not quiet either, so an unarmed rammer still on its way
  in cannot win by outlasting a ship waiting for it to come into reach. The round's result says why, a ship at a
  time (`scenarios/decision.ts`, `standings`): what put each of the losing side's ships out of the fight —
  its core out, its guns wrecked, out of ammunition, fuel to reload or charge, and whether its engines were
  dry or wrecked — or how long each had gone without firing and how far off the nearest enemy was, and what
  the winners still had. A round lost also names the one design fault most likely to have lost it, with
  something to try (`skirmish/lossDiagnosis.ts`): a fleet with nothing to shoot, a ship that could not move
  holding its heading, a gun its own ship blocks, or a budget mostly unspent against a heavier enemy, from
  the designs as compiled, the budget and the shots fired;
  and go
  to the fleet editor, which shows the budget, and back between tries. A ship of a fleet opens in the ship
  editor from the fleet editor's _Edit_ and goes back to the fleet, skirmish and all. A round won, the
  player picks where the next is fought from three changes drawn from its seed (`skirmish/destinations.ts`:
  further apart or closer, more asteroids (no more than two majors, which orbit truly, unless the setup asked for more) or none, closing, crossing or from rest; and
  whichever is picked, the light wanders a random step from the one the round won was seen in, unannounced:
  the sun's strength (never below a tenth), colour, bearing and height (never overhead nor on the horizon), and
  the ambient light's strength (down to none) and colour, which tints what is in shadow. It changes how a round
  looks and nothing about how it is fought), kept in the skirmish's
  settings from then on; then the enemy evolves an answer in a worker (`evolution/answer.ts`), which deals each generation's matches out to a
  job worker a spare core, coming out the same as fought in one, watched as each generation's best fights the
  round, and the answer — the best of the first generation with a mutant that beats the player's fleet on a
  new seed, picked as the round is won, to the round's own decision — is the next round's enemy, fought on that seed, so the fleet that
  lost must change to win it. Beside its real matches each enemy fights drills that only add to its score:
  against a bare core, and against the player's fleet with itself made invincible (`Damage.protect`),
  scored on how much it destroys and how soon, so an enemy that cannot yet hurt the player's fleet before
  being stripped by it still has something to climb. Every match, real or drill, also scores the damage
  the enemy does, hits on anything but bare structure three times as much, on a log scale so the first few
  hits of an enemy that can barely hit count. Its matches are decided by the round's own rule, a side gone
  quiet for the quiet time while the other fights being out: the round itself to its decision, by the margin
  asked, and those on other seeds up to the match length, where the side ahead is taken to win. How far ahead a side finishes is the share of its starting
  mass it still has, less the other's, each never more than all of it, so a side that mines or builds is
  not counted as more than whole. A timeline
  lists every match, newest first, each side drawn as the evolution page draws a combatant, the player's
  side stamped victory, defeat or draw, runs one side lost folded away, and any match can be watched again or either fleet saved
  or exported. **What the enemy changed is said**, in two or three sentences against the fleet the player beat
  (`skirmish/enemyChange.ts`): the ships it fields, the modules it added and dropped, weapons first, how much armour it
  carries and whether it moved towards the bow or the stern, and the range it now fights from; as the answer is found, and
  under each answer in the timeline. **Each try is said against the last on its round** (`skirmish/tryOutcome.ts`): how much longer it
  lasted, how much of the enemy fleet it knocked out by mass, and whether it lost the same ship first, with the best try so far
  where that was another and what changed in the player's fleet between them; under the result, and under each try in the timeline. **Its numbers are the player's to set**, on a setup screen like the evolution page's before
  a skirmish starts: the round's quiet time, time cap, gap and starting speeds, the answer's mutants,
  matches, match length, growth and the margin it must win by, and the ship, fleet and doctrine mutation odds the enemy is bred with,
  remembered for the next skirmish, kept with this one so it is played out under those it started with,
  and put back by picking a preset. The screen leads with two presets, one for the enemy and the most ships a side, one for the
  battlefield (open space, an asteroid field, a small universe, a radiation field of fast mutation and wide draws), each showing
  the preset the settings match, its hint beneath, and _Custom_ only once they match none; a first visit starts on the first of
  each. A skirmish left unnamed is named for them ("Small ships in an asteroid field"), or a two-player one for its players ("Ann vs Bob"). _Start_ always goes on to the fleet
  editor to build the player's fleet, within the budget it states. _Customise_ holds any enemy from the library, the budget and
  the limits; _Advanced settings_ holds the rest. _How a skirmish works_, just what it is and how to start one, opens over the screen the first
  time it is seen, and again from its ? button or the ? key; the first round shown, the first defeat, the first round won and the
  first hand of upgrade cards each open a note of their own once, saying what it means and what to do next. The mutation fields are written
  once (`evolution/mutationFields.ts`) and both pages draw them. _Export_ saves the setup, the skirmish under way and its whole
  history as one `.skirmish.json`, to look into a run or ask about one, and _Import_ reads one back in place of
  all three, asking first if a skirmish is under way. A skirmish can be named, on the setup screen or above
  its round, and the file is named for it and the round (`Name-round-3.skirmish.json`). A skirmish opened with
  its round already won — imported, reloaded or handed over in a link — opens on the enemy as it stands fighting
  the player's fleet on the round it is answering, not on the round won; with _Stop watching_, the history
  covers the battle view instead, each match's two sides side by side, the player's on the left. **Both sides' budgets grow by upgrade cards**
  (#691), from the same start, the enemy's never below what it already costs. The cards are data, in
  `skirmish/cards.json`, read by `skirmish/cards.ts`: each moves metal, fuel or build time by a share of
  where the skirmish started it, or the ship count, the cores a ship may have or spread by a step, none below half its start nor ships or cores
  below one; a card for cores is offered only where the skirmish limits them. Three losses in a row on a round (a setup setting), each with a fleet that has not lost it
  before, draw the player a hand of three from the round's seed, held in the fleet editor until one is
  picked, before the next try. Each time the search goes 4 generations without an answer, the enemy draws
  three simple cards and keeps the one for the limit its best fleet uses most of. **Earning a hand also unlocks _Evolve my doctrine_ for the rest of the round** (`evolution/tune.ts`, SCS-164): the player's fleet is bred against the enemy as it stands, its doctrine and load-out alone, in the answer's workers, until a version wins the round, or until _Stop_ offers the best so far; what it found is offered with each number it changed, to use or not, and with the round fought once with the fleet as it was and once with what it found, the player's fleet first as the round sets it: who won, when, and how much of each side was left, and so how much longer the player lasted, or how much more of the enemy they destroyed, where it still loses. Its changes are listed with the clearest trends first: each generation, every version bred is set against the one it was bred from, and a number whose moves one way went with doing better, past what chance would give, is listed first with that trend beside it. Then it measures which changes matter: the round is fought with them all undone, and each group that makes a difference split in two and fought again, down to single changes; those that matter are listed with how the round went without each, the rest folded away as making no difference. All of it but the button that starts it is in a dialog over the page, from the search starting till its offer is used or turned down, as nothing else there is to be touched meanwhile; while it runs, the dialog lists what the best version so far changes. **A skirmish has a tech
  tree** (`skirmish/techTree.ts`): the player starts with the module kinds chosen in its setup (Structure,
  Tank, Core, Engine and Hull gun unless changed), a hand can deal an unlock card for any kind whose prerequisites they
  have, the ship editor offers only what is unlocked, and a fleet built of a locked kind cannot fight. **The
  fleet editor offers a skirmish only the player's own ships unless its setup ticks _Stock ships_** (SCS-241;
  a skirmish saved before the setting has them); a ship it offers that the player cannot field yet, for a
  module not unlocked or more cores than a ship may have, is listed greyed out as locked with why, rather
  than added and the fight refused. Its cost is left to the budget, as a fleet can be cut to fit. The
  enemy has what its first fleet was built of and whatever the player unlocks, and is bred only with those;
  a skirmish saved before the tree locks nothing. A card is drawn by
  `host/cardFace.ts`, one face in ems at any size, bordered in the colour of the cost it adds to
  (`render/resources.ts`, which the battle's gauges use too): large to pick, small in either side's hand on
  the skirmish page as one deck, the last taken on top and the count on it, which opens to show every card, copies stacked, and in the timeline beside the match it came before. Both sides' limits — metal, fuel, build time, ships, cores a ship where limited, and spread — are shown
  side by side with what each fleet uses of them, on the skirmish page and in the fleet editor (`BudgetTable`). Step 5 is built; what is left of it is
  tuning its numbers (ROADMAP.md §12).
  **A skirmish can be played by two people, taking turns** ([SCS-15](https://linear.app/space-combat-simulation/issue/SCS-15);
  _Players_ on the setup screen, `Skirmish.players`): by default both build their own fleets, the fleet picked only
  setting the budget: the first player builds an opening fleet with nothing to fight (`Players.opening`) and hands it
  on once it fits (`openingBuilt`), and the second builds a fleet to beat it in round 1 blind (`Players.blind`): the
  opening fleet is not shown, nor its cost, nor its designs in the library, until round 1 starts, so the second player
  cannot copy it. Fought, it is seen: a loss or a draw leaves the second player answering it in the open. A file
  carries the hidden fleet, so apart, blindness is on trust. Or, under
  _Opening fleets_, the second player flies the fleet picked, in place of the evolving enemy, and the first builds to
  beat it. A round won, the turn passes (`handOver`), and on the last round in a place the winner first picks
  where the next is fought. A place lasts an odd number of rounds, three unless set (_Rounds in each place_,
  `Players.stay`), so both players attack in it and the pick passes between them: they win rounds in turn, so an even
  number would give every pick to one. The player it passes to is told where the other chose. When the turn passes,
  the sides swap, each keeping its own cards and module kinds, and the other player must beat the winning fleet on the round's new seed, held to the same limits, the opening fleet's extra
  ships included. The page covers the battle until the player whose turn it is starts it, so it can be played at one
  screen, or by exporting the skirmish and sending the file, which is named for whose turn it is
  (`Name-round-3-Bob.skirmish.json`), and importing it from the pause menu or the cover. Everything else — tries, cards
  earned by losing, _Evolve my doctrine_, the history — works as against the enemy, each match labelled by who flew each side, and each player's ships are filed apart (`Duel · Bob`).
  See ROADMAP.md §8.
  §8 step 3 is done, withdrawal left open (ROADMAP.md §12), and step 7, two layers, is built. What a chooser is already facing (`facingWeight`) and whether anything is in the way
  (`sightWeight`) are weights, zero by default; a hull already fighting something judges facing along its
  line to that, not its nose, which turned away to burn says nothing of what it would rather fight. Evolution is built and runs both headlessly and on a page
  of its own; what it has left open is in ROADMAP.md §12, the arena radius being an absolute where a ratio
  belongs chief among them. ROADMAP.md §8 lists what is left of each partly built step, then the steps not started. The blueprint
  editor, step 1, is built. It has no test flight of its own: testing a ship from it opens the Simulator, and
  Edit there brings it back (DECISIONS.md 2026-12-15).
- **Blocked on:** nothing.
- **Owed:** nothing outstanding. The `duel` golden scenario discharges the coverage that was owed
  for engine allocation and turrets: it drives both through the same loop the game uses, so a
  change in either moves its checksum. Blueprint compilation is not owed one — it is pure derivation
  with no state to drift, and is pinned by unit tests against independently worked values.
- **Measured:** breeding is neutral about how big a ship is — 800 generations deep, a gunship's line
  added 62 modules and took off 59, at 3.7 candidates drawn per child, with a structural edit landing in
  121 of the 800. That balance is a calibration and not a coincidence: a module is harder to bolt on than
  to take off, so drawing the two evenly breeds a line that loses a module whenever it gains one and ends
  as a hull with no guns on it.
  Integration costs ~0.19 microseconds per body-step. Ray queries
  against 140 bodies at 2,000 casts per step cost 0.16 ms through the grid versus
  0.79 ms brute-force — 5x, and about 1% of a 16,667 microsecond frame budget at
  60 Hz. Neither is the bottleneck at this scale; the gap widens with projectile
  count, which is the direction of travel. A whole gunnery step — bodies, index
  rebuild, and projectiles under gravity — costs ~7 microseconds with 9 bodies and
  ~65 rounds in the air. Listing a ship's modules in a different order moves it
  8.2e-13 m over 3,000 steps of manoeuvring and gunnery, and grouping them into
  assemblies moves it not at all, bit for bit: module order reaches engine
  allocation and firing, but both are order-independent in substance. Shots fired
  and hits scored are identical too. Measured by `scenarios/ordering.ts`, which
  flies three gunships of one geometry both stacked in one battle and one to a
  battle each.
- **Last updated:** 2026-12-01

---

## 1. Goal

A game I'd enjoy playing and want to show people. Hobby scale is a success; a small
release is the hope. The research/sandbox side that the original project grew into is
kept as a _mode_, not as the point.

**A second goal, and a real one: this should stay useful for work.** The stack was picked partly to
learn TypeScript, React and WebGL — the day job is moving that way and this project gets there first
(see §5). React in particular is set up as it is used professionally (ROADMAP.md §8 step 16), so what is
learned here carries straight over. So where a technical choice is otherwise balanced, the one that teaches something
transferable wins, and running _ahead_ of the work toolchain is a feature rather than a risk.

**Non-goals:** empire-scale RTS, base building, resource-management-as-main-verb, real-time
competitive multiplayer, photorealistic art, mobile phones.

---

## 2. Game shape

Real-time with pause. Homeworld-structured: a mothership plus a small fleet. Depth lives in
**ship design, target prioritisation and manoeuvre doctrine** — all configurable while paused,
so decisions are never under time pressure.

| Aspect          | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crews           | **None: every ship is automated** unless something says otherwise. Its core flies and fights it, and robots build, mend, refit and forage for it. Nobody is aboard, so there is no crew or life support to design around — a ship may turn, burn and be thrown away as hard as its hull allows.                                                                                                                                                                                                                                                     |
| Capitals        | ≤ 10, including the mothership. Each one precious; losing one always hurts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Strike craft    | Up to ~100. No hard distinction between fighter and guided torpedo — one has a gun, the other a warhead.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Production      | Edit a blueprint and _future_ production uses it. Fleets transition gradually, so design changes are visible as a shifting mix rather than a step change.                                                                                                                                                                                                                                                                                                                                                                                           |
| Doctrine        | Editable per craft, with "propagate to all identical craft" as a tactical verb — flip a whole swarm from defensive to aggressive mid-battle.                                                                                                                                                                                                                                                                                                                                                                                                        |
| Cost            | **There is no abstract cost value for anything.** A ship costs the materials that make up its dry mass, the time to build it (its mass and its modules' complexity, which repair, rebuilding and evolution's budget all use), and the propellant and raw materials it consumes running. Those are the only currencies, and every budget — a skirmish allowance, an evolution fitness penalty, the price of a better material — is denominated in them. Points values are what a game reaches for when it has not decided what a thing really costs. |
| Scarcity        | Ammunition and propellant are limited. This is what makes engagement-range and manoeuvre doctrine matter rather than being sliders nobody touches.                                                                                                                                                                                                                                                                                                                                                                                                  |
| Orders          | Every order is _(target object, allowed distance range, allowed approach-angle range)_, mostly defaulted from doctrine — so issuing one collapses to picking a target. Fixed points in space rarely make sense; orders are relative to objects. A ship holds a **queue** of them and works through it in the order given, each carrying the condition that finishes it.                                                                                                                                                                             |
| Scale rationale | Small numbers are a design requirement, not a technical limit: you must be able to attribute a battle outcome to a design change.                                                                                                                                                                                                                                                                                                                                                                                                                   |

**The campaign** (§8 step 18, begun: its prologue plays to the end, in the bubble of the FTL probe the player gets away in) is story driven: the player is a core with one companion robot,
starting with nothing but an engine and growing by salvage, since stripping a part goes towards unlocking its
kind: **experience** (`campaign/experience.ts`), which comes as the companion takes the part apart, all of it only once the last of its walls is down, and more of it the sounder the part was, one no worse than a claw's bite leaves it counting as untouched. Each kind takes its own
number of parts, one of most of the first few and six of an ordinary core. The prologue's one claw is smashed from the start and all of it is just enough, and its gun wreck has two guns, either enough if it is not much damaged. A gun knocked off whole is circled and can be grabbed by itself. A player who gets too little from them meets a raider low on fuel, to be outlasted and its gun taken; without that one either, the last two raiders come regardless, and whoever outlives them goes on to the FTL probe (`SceneStep.skips` leaves out the steps between). The ship editor shows how far a kind has got from the first part stripped, and nothing of it before then. The player loses with their own core,
the companion, or a ship out of control for a minute with an enemy still about, and can wind the battle back at any time, to the start of any
step or between them. Scenes are joined by FTL probes, which carry off everything in a circle of space exactly as it was,
and the next scene starts from that. There is one campaign in progress. It saves itself as each step begins and every
few seconds, each save being the whole battle written out, so the player always carries on where they left off
and can go back to the start of any scene they have reached.

What the companion says as a step begins comes a line at a time, and the battle is held from that very step until the player has clicked, tapped or
pressed a key past the last (`useTalk.ts`), in a fight as at any other time. Its remarks on how they are getting on hold nothing up. What it calls out for whenever it happens, whatever the step, is waited for
too (`Scene.calls`): that it has missed its jump, been thrown off, or gone with a piece that broke off, and needs fetching. A scene wound back does not wait over words already read.
The prologue opens in the dark on restart attempts that keep counting until the player does anything at all, the first there at once with its start cut off, as the core comes on partway through it. Nothing counts as an answer until the second has been typed out; from then on one is answered at once, cutting off whatever try is being typed.
Then the lights of the player's core come on over the black, one at a time as the companion speaks of each, to teach the game's colours: the generator powering up, the battery filling from empty (the battle goes on while these steps' words are read, `SceneStep.runsOn`, so that it keeps filling), the fuel and the metal. The short-range sensors show the ship they are on, and its status light catches last, as control comes back (`SceneStep.lights`, `host/coreLights.ts`).

The player's ship is picked whenever nothing else is, so it cannot be let go of by accident. Orders go to whichever of the player's ships are picked, and to the
one they are while anything else is, so a wreck or a raider can be looked at without losing hold of it (`BattleView.playAs`, `toldBy`).

As the long-range sensors come on, the view opens out with the ring of what can be seen until the ship and the nearer wreck are framed (`frameOpening`). Once the long-range sensors are on, the wrecks there are to salvage are listed in the fleet strips, across from the player's ships and framed in grey (`wrecksIn`, `render/canvas2d.ts`). From then on every ship is listed whatever state it is in: one that has lost its guns or engines but is still under control keeps its tile until it is a wreck, and no wreck is left out for want of room.

A tile in the fleet strips shows its ship without the arcs, ranges, rings, arrows and order marks the main view draws over it, selected or not; being selected only brightens its frame.

In the fleet strips ships of about a size share a scale, up to 2.5 times between them (`spansOf`,
`render/fleetStrip.ts`), so they can be compared by eye. The largest ship of either side fills its tile. A smaller
lot is drawn closer up, its largest filling a share that goes by the cube root of how it compares, never under about
a third and never so much that a ship looks larger than one that is. It goes by ships as built, so damage changes no
scale. One joined to something, as by its claw, is drawn far enough out to show both, which changes no other tile's
scale, and it is compared with the others without it. A tile at another scale than the ship compared with
(`comparedWith`) has that ship in it too, to scale and in its side's colour, friend or foe: a shape in the corner,
running off the edge if it must, or an outline round the tile's ship where it is over twice as large; where that
would not fit the tile, its bow comes in behind the tile's ship instead, so that an edge of it always shows
(`hullReach`). It is the ship the player is in the campaign, else the one selected, else the largest on their side.
Its guns' barrels are in the picture, as they point at rest, but are not counted in whether it fits. The ship
editor's rosettes draw the ship by the same code (`drawSilhouette`).

Until the wrecks come into sight, the menu has Skip the introduction, for a player who has seen it.

**The companion is good at building and poor at planning**, which is why the player designs the ship. Told to go with no engine, it builds one off centre, then another beside it, and
the ship spins. A player who sends a design of their own first, which they can from the moment the wrecks come into sight, has that built instead. It never says what is wrong with a design: a player who is stuck gets a nudge (`SceneStep.hints`), once, after a while of trying.
The ship under control and close to the wreck with the claw, however fast, it tells of the claw, and a few seconds later that it will have to jump. A ship that is steady, or is within ten seconds, is jumped from with no more said; one that is not gets the suggestion to work on its design some more.
It warns once, the battle going on, that a wreck the player has sent the ship after is spinning fast (`Scene.hints`); the ship keeps trying for it.

The last of the prologue's raiders beaten, an FTL probe is seen coming, 500 m from whichever of their wrecks is least trouble to reach and drifting as that does, or from the player's ship if none is near: long enough off to strip the wreck.
As it lands three raiders set out from 5 km away and a gunship from 8 km, and only the raiders are in range before it leaves, two and a half minutes later. The scene goes on in the bubble, against any raider that came along, and ends once it is safe; the player may stay, and fly, mend and redesign there. A player the probe leaves without plays on where they are, to fight the gunship if they like, and is told beside the timeline that they can go back. Beating it brings another probe, and another each time one goes without them.

**An FTL probe** (`sim/probe.ts`) stops at a battle for a time fixed when it is first seen coming, as is its place, which
may drift. As it comes, every module in or across its circle is gone, with no debris left of it, and so is any debris or fuel there already. As it leaves, every module across the edge is,
which cuts a hull there in two, and what is inside goes with it whoever it belongs to: `Battle.carried` is that part of
the battle, which plays on by itself and is what the next scene starts from. A battle can instead go with the probe itself (`ridesProbe`), always or only if a given ship is aboard, so a viewer sees the place change round them. The artifact is a body nothing damages or
moves, so ships are sent to it as to an asteroid. An asteroid's kernel is out of its reach, though the rock round it is not.

A wave of gravity goes with each jump, strongest at the circle's edge and fading beyond it, pushing hulls, rounds and debris alike. Before it comes,
a push outwards builds for ten seconds, enough to throw clear all but what is in the middle of the circle, then flips to a short, hard pull that takes back about half the speed it gave. A white glow spreads from the middle as the push builds, lighting what is near. Before it leaves, a gentler pull builds, then
a kick outwards, and nothing in the circle feels either. The wave does no damage, though being thrown into something does. A pilot it is too strong for rides it out.

Until it comes, pilots keep clear of its circle as they do of a rock (`avoidProbe`), and go round it to what is beyond. One inside flies out, and one sent to something
inside waits just outside.
In a bubble they keep off its edge from the inside (`keepInside`), starting to stop in time for it. They keep off the probe and the edge by no more than leaves room to be between them, so a big ship in a small
bubble still settles. A ship that means to fight from further off than the bubble has room for (`roomBehind`) backs off only as far as it can and fights from there, bow to its enemy. In ordinary space nobody minds the edge unless told: being left behind, or cut in two, is the player's mistake to make.
A ship can be told to **approach the probe**, from the start of the countdown: it waits outside until it comes, then holds in the part of the circle clear of the probe and of the edge, and goes on doing so in the
bubble. Or it can be told to **flee the probe**: it gets out of the circle and stays out, until the probe has gone. Either way it fights what comes in reach from there. A right-click on the probe tells ships to approach it.

Nothing can move, damage or join onto it: what runs into it bounces off, torn or not, damaged as by any hard collision. While it is there it also pushes gently on whatever is within a third of the way out to its edge. In ordinary space the edge of its circle is a hump, which
turns back what comes at it slower than 10 m/s either way, so wrecks and rocks roll off it instead of being cut as the probe leaves. It pushes everything alike, as gravity pulls; a pilot asks for as much more push as cancels it where the ship is, so a ship strong enough climbs over and does not shoot in past it, and one too weak needs a run at it. In a bubble the edge is a
wall: nothing for the first 40 m, then ever steeper, turning back a hull at 50 m/s or more. A round is turned back at the edge as off a mirror unless it comes straight at it
faster than 1000 m/s, so a gun fired in a bubble may well hit whoever fired it, and pilots know nothing of that; a fused shell mostly bursts by its target first. Beams go straight out. Whatever reaches the edge is destroyed without trace.

It is drawn (`render/probe.ts`) as two square pyramids of grey bars with glowing white faces between them, one pointing straight
up and one straight down, turning opposite ways, with a sphere between them that only the 3D view shows. From above, the lower
one's corners stand out past the upper one's sides as they turn. From the start of the
countdown until it leaves, a white ring marks its circle and the time left stands beside it, or beside where it will come. While that is off
screen it has a close-up, whatever is picked: the whole circle until it comes, then the probe. Clicking it before then moves the view to the circle.
The view is framed to take the circle in only while a ship being framed is carrying out an order to approach or flee the probe, and never to take in a bubble (`withProbe`).
Wherever it pushes things away it glows white, brighter the higher up the hill the push rolls things down: beside it, brightest right along its circle's edge and fading either side, and up to solid white at a bubble's. Past a bubble's edge there is only pure white: no plume, beam, firing arc or glow is drawn out there.
As it comes and as it leaves, its whole circle turns solid white, with a glow round the edge that lights what is near, and fades over a couple of seconds.
In a battle that went with it, everything beyond the circle is then white, and the grid in it is rings and spokes about the probe, so it is plain that
the ships are in the probe's **bubble**, and how much room they have there, rather than in ordinary space.

The campaign's prologue is specified in [campaign/campaign.allium](campaign/campaign.allium).

---

## 3. World model

**Planar simulation, deck-plan projection.** The plane is a deck plan viewed from above —
hull has unmodelled thickness — _not_ a cross-section slice.

**Two layers:**

- **Hull layer** — capital structural hull and internals (power, magazines, fuel, computer cores).
- **Weapons layer** — all weapons, all strike craft, all ordnance, all projectiles.

Implemented as **one physics simulation plus a per-capital internals data structure**, not as two
simulations. Penetrating ordnance walks the internals along its ray. There is no moment where a
projectile changes layer, so no discontinuity to reason about.

Rules:

- Guns fire over friendly and enemy decks alike. Per-mount **firing arcs**, derived from the ship's
  own layout, are what constrain them — which is how naval gunnery actually works.
- **Guns mission-kill; ordnance destroys.** Guns strip mounts, sensors and engines and leave a
  drifting hulk. HE shells give small guns light hull damage (lasers cannot), so the asymmetry is a
  _loadout choice_ rather than a hard immunity — hard immunities frustrate players. The mechanism
  under that, and the engine split that decides how thoroughly a stripped ship is disabled, are in
  ROADMAP.md §12.
- A **turret module includes the bit of hull it mounts to**, so the ship editor stays a single
  2D view and "is this shootable by guns" is a property of the module you picked.
- **A weapon may be let into the hull instead of sitting on it.** A hull gun and a hull beam are a
  block with a barrel or a lens out of the front of it, and the block is the only part other modules
  may be welded to — a gun is not a girder. They carry a far bigger bore than a turret of the same
  width, because a turret's is small in order to fit inside a ring and then be swung, and they pay for
  it in the arc: a hull mount trains about the root of its barrel through an arc it is built for and
  pays for, from fixed, aimed by turning the ship, to a turret on a platform ahead of its block.
- **A module is as deep as it is across, up to a deck.** Across is the smaller of length and width for a
  box, the width for a hull weapon, and one nozzle's width for an engine. A module marked **thick** drops
  the deck cap, so a 60 m wide structure is 60 m deep. Marking one no more than a deck across changes
  nothing, and the editor disables it. Turrets are always held to a deck.
- **Most modules take their depth from what they are welded to** (`inheritsDepth`): as deep as the
  deepest module they touch, up to a deck, and without that limit when marked thick, which is why such a
  kind may be marked at any width. Engines (round), cores (sized for the ship), turrets (held to a deck)
  and rock keep their own. Held to its own, a strip of plating laid along a citadel would stand a fraction
  as high as the thing it was meant to be covering and stop nothing aimed at it, and a wedge angling an
  engine would be a sliver welded on by a sliver — so each is as deep as the deepest module it touches,
  and no thinner than it would have been on its own. It is paid for at
  that depth: a plate standing as high as a citadel has a citadel's area of wall to carry, so applique
  armour costs what the steel in it costs and the plate's narrowness buys only the deck space it saves.
  **Depth does not travel**: a neighbour offers the depth it has of its own and never one it borrowed, so a
  run of plating stands as high as whatever is under each part of it rather than carrying the best module's
  depth along the run.
- **Which layer a module is in** follows from that. Every module is in the hull layer. What is thick is in
  the weapons layer as well, and so are turrets, whatever their depth — by their domes alone: in the hull
  layer a turret is its box, the block it stands on, and in the weapons layer only the circle that turns
  (`domeRadius`, a true circle: a shot crosses it by one quadratic and a contact is a distance from its
  centre), which is what a shot, a beam or a fighter above the deck meets there. A thin engine is not, so only hull
  weapons can strip it, and a craft built entirely of modules under a deck across is out of turrets' reach
  altogether: the Dinky is. Thick structure is cover
  for the turrets behind it and pays in wall, in being within reach of turrets, and in the arcs of every
  turret it stands in front of. A thick core is in turrets' reach. A thick hull gun fires at deck height
  unless its bore is at least half a metre (`BOTH_LAYERS_CALIBRE`), when its slug is in both layers, the only
  round that is; **a thick hull beam fires a beam in each layer, with half its power each**, as a thick engine's
  flame burns in each: a thick module stands in both and takes all of it, while a deck-level module or a
  fighter takes its half and the other half goes on past it.
- **A barrel or nozzle is never wider than the module is deep.** A turret's tubes (and a beam's housing)
  are held to a deck, and a hull weapon's outlets to its depth, so a barrel is always a cylinder the hull
  can hold. A bell is square, as wide as it is deep, so a thin engine's is at most a deck across whatever
  its width, and thrust goes as the bells' total exit area. A thin engine wider than a deck needs more bells
  to use its face. So thick buys a hull weapon a wider bore and an engine a bigger exit, with machinery
  that keeps growing as the square of the width. A thin module's grows only
  linearly once it is past a deck wide. A beam's bank fills the block's volume, so it grows the same way.
- **A turret is a dome on a box, and which way round the box is drawn does not matter.** What turns is
  the circle inscribed in the footprint, its diameter the smaller of the two sides, and that dome sets
  the gun: the bore budget is a twenty-fifth of it, split between the barrels, which spread across it —
  small enough that the row and its bracing always fit on it. The rest of the box is loading gear, as a
  hull gun's block is: a square turret loads at the turret law's rate for its bore, and area beyond the
  dome's own square (and depth, when thick) loads it faster, towards the same four-times ceiling.
- **A turret trains and fires over the deck.** What stops its barrel is weapons-layer modules within a barrel's
  length. What stops its trigger is weapons-layer modules at any range down the line of fire: its _trigger
  mask_, a set of sectors it may point through but not fire into. The mask is always wider than the
  traverse limit, so the traverse limit only ever decides which way round a mount turns. A hull weapon
  asks the same two questions of every module, since it fires at deck height.
- **Strike craft fly in the weapons layer; a committed craft occupies both.** Under a deck-plan
  projection the weapons layer is _above the deck_ and the hull layer is _the deck and below_. A
  strafing run skims the deck, so its gunfire stays in the weapons layer and can only strip mounts and
  protruding modules.

    A craft that **commits** drops to deck height and occupies _both_ layers, so it can strike hull. What
    it fires goes in the hull layer, where it meets what it rams, not in both.
    Whether to commit is a doctrine choice: to ram, or (not yet built) to dock on another ship's side.

    **A strike craft is a ship flagged as a fighter.** The flag rules
    out turrets and thick modules, which is what keeps a craft small enough to skim a deck, and a
    mothership's modules — a robot bay, claw, pad, port or slipway — whose work it leaves to the pad it comes
    home to; and puts the ship in the weapons layer for the battle. A ship that evolves any of them flies as
    an ordinary ship, its flag ignored. It commits when it rams, by its doctrine's decision or by a ram order, but not until it is
    due to strike within `approach.ramCommit` seconds (two by default): until then it flies the ram in the
    weapons layer, over the hulls in its way, and goes back to it if it misses. Any ship's doctrine
    can decide to ram: `approach.ramRadii` is how close its target's edge has to be, in the target's own
    radii, and `approach.ramArmed` how little of its own armament it must have left; while that little is all it
    has, `targeting.ramMass`, where set, is the size of target it goes after in place of `preferredMass`. Uncommitted, it collides only with weapons-layer modules — other fighters, turrets and thick structure —
    and hull-layer fire passes under it; its own hull weapons fire in the weapons layer until it commits, and in both after.

    **Occupancy is added, never swapped.** A committed craft does not leave the weapons layer, so
    everything that could shoot at it still can — every turret is weapons-layer, and a craft
    that dropped _out_ of that layer would become untouchable by CIWS and lasers exactly when it ought to
    be most exposed.

    **Occupancy may only change while clear of every hull**, in either direction. This one rule does a
    great deal of work:

    - It stops a craft committing while already over a capital's interior and striking the citadel
      without ever meeting the armoured edge. An attacker has to come in from outside, so the perimeter
      is always the first thing it reaches.
    - Being symmetric, it governs waving off too: a craft cannot abort while overlapping a hull, and so
      cannot slip back out of one it has already struck.
    - It supplies the fiction for nothing: **commit is arming.** A torpedo leaving a bay cannot commit
      until it is clear of its own mothership, so a launching ship is never endangered by its own
      ordnance, with no special case for it.

    What committing costs is worth stating precisely, because it is _not_ extra incoming fire:

    - The craft flies a **predictable terminal course** with its evasion given up, so it is far easier to
      hit. That is a consequence of the doctrine, not of the layer.
    - It can now **collide with thin hull** it would previously have overflown. Turrets and thick
      structure stand above the deck, so they obstruct a strafing run and a dive alike.
    - Reaching a hull without ordnance therefore usually costs the craft, which is the right price.

    This is what makes "a torpedo is a fighter that crashes into things" literal — the crash is how a
    craft reaches the hull layer — so a pure kinetic-kill vehicle needs no warhead at all.

    **A hull a collision would destroy outright goes on as rounds** (`spendHulls`), whatever it was doing:
    where its half of what a bounce would lose is more than its `toughness`, `SHATTER` times all its
    modules' capacity, it is not bounced. Every module goes on as a round of its mass, at the velocity its
    place on the hull had, as wide as it is across the way it is going, from just outside what it struck.
    The nose meets the plate first and the tail after it, each by the law any round meets armour by, so a
    dense, narrow nose penetrates and a hollow body piles up on the plate; what gets through walks on into
    the internals. The rounds carry the hull's mass and momentum, and are credited to its ship though it is
    gone (`Credit.attackerShip`). A torpedo at 150 m/s goes this way; two capitals that bump do not. A piece
    broken off a fighter that had dropped to the deck stays there, as occupancy changes only clear of a hull.

    **Ram versus dock is a closing speed**: under the §4 weld threshold a craft has landed, over it the
    craft has rammed. What it lands _with_ is a pad, a port or a claw, each with rules of its own (ROADMAP.md
    §8 step 9); the weld built so far hooks only torn metal, so a sound craft just bounces. **A fighter lands
    on a pad without committing**: the pad is on the deck and the fighter above it, and they meet at the
    boundary between the layers, so landing is not an exception to the occupancy rule. A claw takes at a
    faster contact than a landing, and short of a ram.

    In implementation this is one bit per body — _hull collision enabled_ — read by the collision filter,
    plus a guard on changing it. **A projectile carries one bit, fixed when it is fired**: the layer of the
    mount it left. A turret's shot meets only weapons-layer modules, and a hull weapon's meets every module,
    since what stands above the deck also stands on it.

- Strike craft carry **edge-mounted weapons**, because a craft is small enough that its own hull is in
  the way of anything else.
- Docks on capital surfaces let strike craft land, rearm and recharge.

### Why not 3D

What keeps this planar is ship design, then what it would cost to change:

- **What matters most in a ship is buried in it.** Cores, tanks and magazines are put deep inside on purpose, and
  the player has to see them, pick them and set them there. In a plane everything is in view. In 3D it is behind the
  hull, and a cutaway or a slice to reach it is a deck plan again. KSP's drag-a-part-onto-the-hull carries over to 3D
  well, and the part list here already works that way, but KSP's ships are mostly stacks with parts on the outside, and
  picking something inside a big one still means pushing the camera through its skin. Ships here are far denser.
- **A ship needs more to work.** Fixed engines need at least four for full control in a plane and seven in 3D, so a
  small ship is harder to design and easier to cripple, and evolution has a larger search with fewer random designs
  that fly.
- **Depth is hard to judge.** Whether a ship is near or far decides range bands, arcs and who is shooting whom. The 3D
  view does not answer this: everything it draws is at much the same height.
- **It would be redone rather than ported.** Flight, collision, docking, claws, bays and robots walking the hull are
  behaviour tuned in a plane, as are the stock ships, the doctrine and nearly every golden battle.

What is not a reason, though it was once given as one:

- **Ordering ships about.** Orders are relative to objects (§2), waypoints included, so there is no point in space to
  pick and no need for Homeworld's move-disc. Only placing a fleet before a battle would need one.
- **Drawing it.** The three.js view draws battles in 3D already.
- **The engine mathematics.** Six constraints rather than three is more work, not a different problem, and the editor's
  envelope is of the push a layout has while holding a heading, which in 3D is a surface that can be drawn.

What the plane costs:

- **Dodging is weaker.** A ship has one direction to dodge in across a line of fire, not two. That favours firing the
  strongest shot from the furthest away, which tends to win a skirmish and makes for long-range fights that are hard to
  follow. How much a second direction would bring ranges in is not measured; most stock hulls push sideways too weakly
  to dodge much at all (`notes/evasion.md`).
- **The shell of fighters round a capital is gone.** Nested range bands, per-squadron approach angles, orbit directions
  and attacking on the move stand in for it.
- **Ships get in each other's way more**: shots blocked and hulls bumped by accident. Ramming on purpose would be much
  the same in 3D, since a ram steers itself to its target.
- **Height is told by two layers, which a player cannot see.** Whether to drop them for one flat plane is
  [SCS-329](https://linear.app/space-combat-simulation/issue/SCS-329). The other way out, also open, is to make height
  real while ships still move, mostly, in a plane: guns that aim up and down, shots that climb or fall past the plane,
  and fighters that leave it. That would keep turrets on decks, landing pads and strafing, and show why a shot hit or missed.

A fully 3D sequel is a possible long-term outcome, not a near-term option.

---

## 4. Simulation model

**Units are SI: metres, kilograms, seconds.** Forces in newtons, impulses in newton-seconds, densities in
kg/m³, accelerations in m/s². Chosen so that thrust figures, delta-v and propellant fractions can be
sanity-checked against real spacecraft — which matters a great deal when the scaling laws below are being
invented rather than measured. Keep battle coordinates in the 10³–10⁴ range (ships 50–200 m, arenas a few
kilometres) where double precision is a non-issue; it only degrades past about 10¹².

**One planar rigid body per ship. Modules are data, not physics bodies.**

- **Connectivity graph** per hull, and it is built (`sim/connectivity.ts`). Two modules are welded
  where their faces touch — a face of one along a face of the other, for at least `WELD_SHARE` (a tenth)
  of the shorter of the two, never at a corner and never between faces out of parallel, boxes as much as
  a triangle or a rock's wedge — and the weld is worth its section — the contact by the thinner wall
  meeting there — rated as an impulse, and scaled by the shallower module's depth against a metre (`WELD_DEPTH`), so
  a weld goes by the area in contact and a part hung by a sliver, or a thin one, comes away first. **Damage weakens a weld; a blow parts it**, and the load through a weld
  is the impulse that has to cross it: the far side's mass by the velocity change there. A weld cut
  through its section by rounds passing along it parts with no blow at all, since a cut weld is not a
  weak one but an absent one. When damage
  disconnects a subgraph the detached chunk becomes a body of its own inheriting `v + ω × r`, with
  mass properties recomputed on both sides, so momentum and angular momentum come out where they went
  in. This gives ships breaking in half, losing engines and tumbling, and wrecks to salvage — the good
  part of the old jointed-assembly model — without a constraint solver. **Which pieces keep being ships
  is a question about cores**: every piece with a working core goes on being a ship, and the piece
  holding the lowest-numbered one is the ship that was already there.
- **A collision costs both hulls the energy the bounce did not give back**, spent from the faces that
  met and working inward until it runs out, so a ram folds a nose in rather than putting a neat hole
  through a ship. Half to each hull, which needs no rule about which is the harder: a module's capacity
  goes with its mass, so the same energy that dents a capital ship destroys the fighter that flew into
  it. That is what makes §3's strike craft literal — a torpedo is a fighter that crashes into things.
  **No module passes on more than it could take itself**: past that it crumples, as far as being
  shattered, so a blow far past what the front can stand takes the front away and spares what is behind
  it. A capital ship driven into a rock loses its bow at the first contact, slows, and drives on through
  the next layer and the next until it comes to rest, rather than bouncing off dented.
- **A module a collision shatters flies on as wreckage** (`sim/wreckage.ts`): it broke before the rest of
  its hull could stop it, so half of it (`WRECKAGE_SHARE`) carries on as fragments of random sizes at the
  velocity its place on the hull had before the impulse, spin and all, and what it struck gives back the
  momentum it spent stopping them. Their energy against what they struck is at most what the crush could
  not spend on their side, so energy the front threw away goes on as wreckage, and none is made. They are
  rounds, which armour stops as it stops any round of their mass and calibre, sparing only the module
  that broke, so they go on into what of their own ship is in their way, and flying half a second; cold, they are drawn as wreckage rather than tracer. Both hulls' shattered
  modules are thrown, the struck one's at its own velocity, so only what was going into the other hull
  reaches it. Gunfire and beams shatter modules too and throw nothing: their energy already goes through
  armour into the internals. This is what makes a KKV's spent nose a spray of shrapnel into its
  target; a warhead (Status) throws its own casing.
- **A piece broken off too small to keep flies on as shrapnel** (`throwShrapnel`): under 2 t with
  nothing to fly it, it is never made a body, but its metal is still going where its hull was. It flies
  on as one round of its mass, as wide as its own footprint, at the velocity it broke off with, into
  the hull it came off as into anything else (`SPARES_NONE`), for as long as a fragment. So a torpedo cut apart on its way in, or torn
  apart on its target, still strikes it, and a fighter shot to pieces beside a carrier sprays it.
- **How hard a contact was is the share of the weaker module it met that its lost energy would take**
  (`sim/contactGrades.ts`), which is what a check on piloting counts rather than raw contacts: a
  millionth or less is a touch, hulls resting or rocking together, and counts as nothing; from
  `BUMP_SHARE` it is a bump; from `CRASH_SHARE`, a crash. A pair's contacts with no second-long gap
  between them are one encounter, counted once as its hardest, so a bump and the bounces after it are
  one bump. A collision only flashes above `COLLISION_FLASH_FLOOR` (render/flashes.ts), from a speck
  just over it.
- **A hull weapon is a block with a barrel out of the front of it**, which is an engine the other way
  round and answers the same questions the same way. The block is the breech and the loading gear, or
  the bank and the plant; it is what has walls, an interior and hit points, and it is the only part
  the ship may be welded to. **A layout sizes the block, and the barrel reaches out of it** as many
  calibres as the layout says, so no length can leave a gun no room to load from — but the barrel is
  still there, in the way of other modules and of shells like any other matter. Barrel length is what a
  charge accelerates a shell down, so a long barrel is a fast shell — and a long barrel sweeps further
  for the same angle, so it is also a weapon with almost no traverse left.
- **Every gun says how long its barrel is, in calibres, and a long barrel has to be braced.** A turret's
  barrel runs out from its pivot over whatever is beside it, no longer held to the mount's own length; a
  hull gun's comes out of its module. Fifty calibres is the longest a barrel holds itself up, and what a
  turret or hull gun gets when its layout says nothing (a rail gun's rails get ten). Past that it is braced for as long as it is over, out from
  its root, by a strip a calibre wide either side, drawn darker beside it and swung as part of it, so
  each calibre costs its tube and a strip of
  bracing too — and a row of barrels shares the strip between neighbours, needing `n + 1` rather than
  `2n`, which is what a multi-barrel mount gets for being a row. Nothing is longer than a hundred. Muzzle
  energy is in proportion to bore volume up to fifty calibres, by when the charge has burnt; past it the
  gas is only expanding, so `x` times the length is worth `2√x − 1` times the energy. A long barrel
  therefore buys velocity at a falling rate and a rising price, rather than for free.
  A laser has no such setting: its housing has one best depth, a turret's, and a hull beam is held to it.
- **A hull weapon trains about the root of its barrel**, because that is where the trunnions of such a
  mount are: the block is welded into the ship and only the tube moves, so it trains briskly.
  **How far is a setting, its arc, and what is built changes with it in steps** (`hullMountStep`):
  at **0° it is fixed**, with no turning mechanism, and the ship aims it by turning; **above 0° a gun
  is a pillbox**, with a cap out of its block's face that **shows its arc**: a half ellipse as wide as
  the block, standing out `sin` of the arc times half the block's width, so a right angle either way is
  a half circle and a few degrees a flat curve, never less than a quarter of half the width
  (`PILLBOX_CAP_LEAST`) so the least arc is still a step from fixed, deep enough that its barrels'
  roots stay under it swung all the way, and squashed to 0.6 of a short barrel's length
  (`PILLBOX_CAP_SHARE`) so the barrel still shows ahead; it is drawn over the barrels' roots, and
  collides as a polygon of `PILLBOX_CAP_CORNERS` (12) corners round it; and **from 90° either
  way (`PLATFORM_TRAVERSE`) a gun is a turret on a platform**: a curve-fronted platform as wide as the
  block, the turret standing on it half the block's width ahead of the face, drawn as a turret is. The
  block is still in its way, so it **swings round only until its barrels would meet the block**
  (`HullMountGeometry.blockArc`): a barrel long enough to reach the block's front corner stops against
  it, about 135° less what the row's width needs, and a shorter one at the face. It is otherwise worse
  than a pillbox: its walls are half as thick (`PLATFORM_WALL_SHARE`), so it is lighter and half as
  hard to wreck, and its gear is the dearest. **A hull beam has no platform step**: its lenses are
  already out on stalks, so above 0° it may train any arc up to all the way round on them, and at 0° its
  emitter sits straight on the block with no stalk. A layout that says nothing is fixed. **Each step is
  its own shape, met and drawn as it is**: the block is always a whole box, and a pillbox's cap and a
  platform stand out of its face, so the block is weldable all round as before. The cap and the
  platform are block rather than barrel, so they are hit and rammed as the block is; nothing welds to
  them, and the mass is still the block's box. A fixed gun's barrels come straight out of the face,
  with no mantlet. On top of the arc sits the same question every mount is asked — what the ship itself is in
  the way of — and the narrower of the two wins. **A hull beam's
  lenses are the exception**: each stands out of the block's face on a stalk half its housing long and
  turns about its own centre, so the row stays side by side across the mount as it aims, every lens
  fires from where it stands, and the mount trains — its arc and its mask measured — about the middle
  of the row. Each lens sits on a disc of its own, a stalk running back to the block.
- **The block behind a hull gun's barrel is its loading gear, so how deep it is sets the rate of
  fire.** Depth is counted in calibres of the round the machinery has to move, so the same
  proportions mean the same rate whatever size the mount is drawn at, and a barrel that leaves the
  expected depth loads at exactly a turret's rate for that bore. Part of a cycle is fixed however
  much machinery stands behind it — the breech, the ram, the run-out — so the knob approaches a
  ceiling of about four times that rate rather than running away with it. So a metre of barrel buys
  muzzle velocity and costs traverse, and a metre of block buys rounds per minute, and both cost
  length on the hull and mass. **A thick block holds more gear**: its depth counts in decks as well as length, so a
  mount standing through two decks loads as one twice as long would — as a thick beam's bank holds more.
- **A hull beam's block is its bank and its cooling, so depth buys duty rather than only burst.** The
  burn grows with the bank behind it and the recovery does not — the plant and heat sinks that refill
  it scale with the same machinery, so the volume cancels and the recovery is a property of the
  technology rather than of the mount. A deep mount therefore spends more of its time firing, which is
  the only figure that matters over a battle; a flat duty cycle would have made a bigger bank buy a
  longer shot and an exactly proportionally longer wait, and so buy nothing. The lens housing earns
  the beam nothing, since the aperture comes from the mount's width, so it is not a knob: it is as deep
  as a turret's, and the block is the rest. What would make it one is the housing buying focus, which
  ROADMAP.md §12 holds with the rest of the optics. **A block too small for its emitter recovers slower**:
  one whose bank burns for less than `BEAM_COOLING_BURN` (0.5 s) takes that much longer in proportion, so
  a stub of block behind a full-width lens no longer fires as often as a deep one, standing in for the heat
  it has less room to shed.
- **A weapon carries the gear that trains it, and a layout may say how much arc to build for.** Until
  this a mount weighed its barrels and the machinery that loads them, as though it were pointed by hand.
  The `traverse` a layout gives is the arc either way, and what the ship is in the way of still applies on
  top. What it costs is where the two archetypes differ, by the machine rather than by a rule. **A
  turret's ring goes all the way round whatever it is told to do with it**, so limiting one is
  programming and weighs exactly the same. **A hull weapon's bed is built for the arc it sweeps**: its
  gear is `HULL_GEAR_BASE` (8%) of the rest of its machinery for having an arc at all, and
  `HULL_GEAR_PER_RADIAN` (10%) more for each radian either way, so
  a narrower one is a simpler machine and a lighter one, and a fixed one carries no training gear at all
  — which is how a very light hull affords a very large bore. Its arc is paid for rather than capped,
  so there is no ceiling on it short of all the way round.
- **A hull mount's outlets share one weapon, as a turret's barrels do.** Tubes divide the bore, so
  more of them trade weight of shell for rate of fire and muzzle speed; lenses divide the optic's
  area, so total power is unchanged and each lens is `1/√n` as wide. A capped fraction of the mount's
  width still bounds the row, and keeps room for the barrel to swing into.
- **An engine is a machinery block with a bell on the back of it**, not a nozzle with a plume coming out.
  The block holds the chamber and the pumps, is what the engine is welded to the ship by, and is the part
  that has walls, an interior and hit points; the bell is sheet metal in the exhaust that can be bolted to
  nothing. How long the bell is, in widths of its exit, is the designer's, and it is the one knob on an
  engine that is not simply "make it bigger". **Its length buys expansion**: gas leaving a bell of
  half-angle `a` keeps `(1 + cos a) / 2` of its momentum along the axis and throws the rest sideways, so a
  bare throat loses half of everything and length recovers it — steeply at first and then barely, which is
  what stops an engine being all nozzle. The same number sets how far the flame carries, since a jet
  already flying apart spreads to nothing close in. **The exit face may be divided between several
  nozzles**, counted by the field a turret's barrels are counted by and called Nozzles in the editor. They
  share one chamber and divide one exit area, so the count is never free power — what a cluster buys is
  that a narrow bell collimates in a fraction of the length a wide one needs, which is how a stubby engine
  gets a good nozzle, and a flame combed into fingers rather than thrown as one sheet.
- **An engine is drawn as what it is made of**: a spherical chamber on each bell's throat, cut flat to sit on
  it, wider than that throat, and shipward of them one turbopump across the block, banded with the livery,
  which each chamber is cut flat to meet. Feeding one nozzle with nothing welded to its sides the pump is a
  cylinder, bevelled only at its ends; otherwise it is a bevelled block, not a drum with a row of engines
  through it. A pressure-fed engine has no pump, so its chambers run on to the block's front as capsules, and
  a longer block shows as a longer chamber. Where a stretch of the block's faces is welded to something
  (`ATTACHMENT_TOLERANCE`, as the simulation has it), a plate and a web hold the chamber to it; elsewhere it
  stands clear, so the missing pump is what shows. The matter is still the whole block to the simulation; only
  the picture changes (`render/engineLayout.ts`).
- **How hard the nozzle is fed is the machinery's business.** Flow is the throat's area times what
  the chamber and pumps behind it can drive through it, and that machinery is the block: a deep
  one feeds more flow. A throat chokes rather than passing whatever is pushed at it, which is what stops a
  long thin engine being unbounded thrust. **The bell is the other half: expansion, aim and reach of flame.**
  Its wall flares at 15° (`NOZZLE_WALL_SLOPE`), so behind the same exit a longer bell narrows its throat,
  expanding its gas the more: by the ideal relations for an exhaust of γ 1.2 (`expansion`), the wider the exit
  over the throat, the faster the gas leaves, with diminishing returns. So a long bell's narrow throat passes
  less gas, faster: more efficient, less thrust, a shorter flame; a short bell's wide one pushes harder and
  wastes more, as a vacuum engine and a sea-level one differ. The throat is never wider than
  `MOST_THROAT_SHARE` (0.6) of the exit, a short bell steepening its wall instead, down to a flat plate with a
  hole at no length at all, which throws its gas sideways; nor narrower than `LEAST_THROAT_SHARE` (0.35), a long
  bell flaring more gently past that, for aim and no more expansion. `THRUST_PER_EXIT_AREA` and
  `EXHAUST_VELOCITY` are what an engine with a throat of `NOZZLE_THROAT_FRACTION` (0.55) has, the length every
  engine's throat once was. How big an engine is, for its pumps and its walls' losses, is still that throat.
- **An engine is bolted on like any other module, by its block.** It carries the machinery it needs, so it
  may be held on by any face of its block, to anything, the same way a gun mount or a plate of hull is — the
  only rule about where one may go is the one every module obeys, that it is attached to the ship. **Its
  bell holds nothing**, as a hull weapon's barrel holds nothing: it is sheet metal in the exhaust, and
  anything hung from it would sit in the flame. It still takes up room and stops shells. An engine mounted
  with its exhaust into its own hull is a bad design rather than an impossible one, and what says so is the
  plume: it burns what it is pointed at, and the thrust fired into the ship is thrust the ship never gets.
- **An engine burns and shoves what it is pointed at.** A plume reaches back from each nozzle as far as the
  thrust being produced and the bell allows, and the first thing standing in it takes the engine's power —
  at full strength against the nozzle, falling off to nothing at the flame's end — and the exhaust's
  momentum with it, so a plume on a hull's flank spins it as well as drives it away. **A module burnt past
  breaking lets some of a flame through its holes**, as it does a beam (`FLOOR_TRANSPARENCY`): each module
  in turn takes its share and the next gets the rest, and only what is stopped pushes. Each flame is a
  triangle as wide as its own nozzle, reaching furthest down the axis and nowhere at the edges, so a plume
  is wide at the nozzle and a thin core further out. **What its own ship stands in is swept exactly across
  the nozzle**: wherever a module's outline starts or ends across the exit cuts it, and between two cuts
  the nearest module is the same all the way across, so nothing can sit in a flame between samples of it.
  What leaves the ship is cast in **three bands across its own nozzle**, each from the middle of its open
  part, so something beside the axis is burnt rather than missed. Per nozzle rather than per engine,
  because three bands stretched across a cluster's whole face would fall in the gaps between its flames.
- **An engine gets no thrust for exhaust it fires into itself.** Exhaust that runs into the ship's own hull
  hands its momentum back to the hull it was pushing: the push on the blocked module and the thrust off
  the nozzle are the same newton-seconds with opposite signs, so that share of the engine is not thrust at
  all, to the width of flame the module stands in. A nozzle's own obstruction is fixed geometry — damage stops a module working without moving it — so
  it is worked out when the design is compiled, and what comes out is the fraction of the exhaust that
  escapes. **`EngineLayout` flies the engine at that fraction**, so the allocator, the manoeuvring
  envelope and everything the editor claims about a ship all read the honest figure without knowing why.
  Blocked exhaust still _burns_ what it is buried in, each part of a module by how far out it stands;
  what it no longer does is push. **Its heat also cuts the welds holding what it burns**, as a beam boils
  through a seam, shared between them by width: a module stood in a flame comes away as a piece of its own
  once a weld is through, the engine has its thrust back, and the flame shoves the piece clear like anything
  else in it. The same goes for anything a plume lands on beyond its own ship.
  **The editor shows it**: an engine firing into its own hull is drawn lit, through the battle renderer,
  its flame cut off where it lands and the burn glowing there, so the cost is on the drawing board before
  it is in a battle. That is what makes a
  buried nozzle cost something instead of being free, and it is why the plume the renderer draws is the
  rating rather than the delivery: the gas is thrown either way.
- **An engine can be pointed at things on purpose.** An engine marked `weapon` in the blueprint burns
  flat out on its own account whenever an enemy is in the half of its plume that still delivers real
  power, whether or not the pilot wanted thrust — and the ship wears the push, which is what the weapon
  costs. A flag rather than a kind of module, because an engine used this way is the same engine: it is
  still what moves the ship, still costs what an engine costs, and may still be the only thing holding a
  heading. What a designer chooses is a _role_ for a mount already on the hull, which is why breeding can
  flip it. What it will not burn is what a gun will not shoot: its own hull, a friend, wreckage, or a hulk
  that can never be finished off and is not worth being shoved about for. It is **opportunistic and not
  aimed** — nothing manoeuvres to bring an exhaust to bear, so this is a weapon for whatever gets behind
  you rather than a second gun. §12 has the aimed version.
- **Matter is conserved in a hull, not in the world.** Everything conservation buys — wreckage as free
  armour, a topology damage cannot change, a battered ship that gets sluggish rather than lighter — is
  about what a _hull_ keeps, and none of it needs a shard to persist once it has left the ship. So a
  severed piece too small to be worth harvesting is never created, and one that has drifted clear of the
  fighting is let go. How far is "clear" grows with the piece's mass, so a shard goes as soon as it
  leaves and a serious chunk effectively never does — which makes "worth hunting down" fall out of the
  rule rather than being declared. What is discarded is counted, mass and momentum both, so the books
  can still be balanced, and so is what damage boils or shreds off a module (below). A piece let go where
  it can be seen is not seen to vanish: it breaks up into **debris**, bits of twisted metal that tumble,
  bounce off hulls and curve in the wells for half a minute or so and fade, only drawn and changing
  nothing (`sim/debris.ts`).
- **Destruction is a state change, not a removal, and costs a module only some of its matter** — unless
  it is **shattered**, below. A
  "destroyed" module becomes _non-functional_ — an engine gives no thrust, a magazine holds no rounds, a
  turret does not fire — but it keeps its place in the layout, its ability to stop a shell, and **at least
  half its mass**. Damage boils a little off with a beam's heat or shreds it away with a shell, so a module
  is completely broken well before it has lost a significant share of itself; damage past that point goes
  on taking mass, down to a floor of half. Mass leaves a ship otherwise only by being **severed** (the
  connectivity graph above). What is lost has to be put back as metal to repair the module, which is what
  gives repair a cost (ROADMAP.md §8).

    Half, because nothing draws a damaged module any smaller: a part that kept its outline while losing most
    of its matter would be a lie on screen, and a ship hit harder than another would have to look the same.
    It can go lower once a module can be drawn with holes in it.

    **A module shatters** when it takes more than `SHATTER` (3) times what breaks it in a single step:
    blown apart rather than broken, it is gone from its hull, its mass and what it held counted as
    discarded and broken into debris, and what is left of the hull is split into the parts still welded
    together without it, so a shattered module can cut a ship in two; a hull that was nothing else goes
    altogether. Any module, whatever its kind or size. Robots rebuild it as any module lost. So the rule
    above holds for damage taken a little at a time, and a blow far past what a module can stand takes it
    away, as the eye expects.

    This is worth more than its realism:

    - **Wrecked structure is free armour**, which is exactly right. A mission-killed capital is a drifting
      hulk that still soaks rounds, so the mission-kill/kill distinction in §3 gets teeth: stripping a ship's
      function does not make it easier to finish off. Half a module still stops a shell.
    - **Damage never changes topology**, but for shattering. The connectivity graph is only edited by
      severing, and shattering is done as a sever, so it cannot be invalidated by a hit. Mass properties are no longer that lucky: what damage sheds changes a hull's mass
      and inertia, as spending fuel does. They are kept cheap the same way: what is shed is subtracted from
      the design's, settled at most once a step for each hull hit, and the centre of mass stays where the
      design put it. A hull that comes apart therefore holds its mass somewhere other than its design says,
      so the piece that stays with the ship takes up whatever momentum the others' shares leave over.
    - **The engine allocation matrix does still need recomputing** when an engine is destroyed, since the
      geometry of what can push is what changed.
    - **A battered ship gets sluggish rather than lighter**, because it is carrying most of its own wreckage.
      That is both correct and a better feel than a ship growing nimbler as it loses modules; the little it
      does shed is too little to turn that round.
    - It gives salvage something to be: what is left of a wreck is still most of what it was.

    **Settled with the damage model: neither a step nor a smooth slide, but a list of responses.** A module
    carries the failure modes it is subject to, each saying how much of one capability survives at a given
    integrity — so an engine's thrust falls away and then cuts out with a third of the engine left, and a gun
    loads slower and slower, and scatters its rounds wider, before it stops. A module goes on absorbing damage after its last response has
    given out, because matter does not stop being matter. The list is the extension point: a jammed traverse,
    a broken barrel and a magazine that cooks off are responses that have not been
    written yet, rather than code that has to be restructured to admit them (§12).

- **No joints anywhere.** The joint solver was the cost centre, the main obstacle to determinism,
  and the direct cause of the turret-control problems in the old project.
- **Turrets are kinematic**: slew toward the lead-corrected bearing under rate and acceleration
  limits; apply reaction torque to the parent analytically as `−I·β̈`. Three bodies per turret become
  zero, and there are no gains to tune.
    - The slew is **braking-limited**, using the _discrete_ safe rate
      `sqrt(2·a·|e| + (a·dt/2)²) − a·dt/2` rather than the continuous `sqrt(2·a·|e|)`, capped at the rate
      that lands exactly in one step. Three properties have to hold together and each obvious fix breaks
      one of the others: no overshoot (the continuous rate is slightly too fast once time is discrete);
      no violation of the acceleration limit (clamping the rate at the last moment to stop overshoot
      breaks it, and that limit is a property of the mount rather than a guideline); and no dead band
      (subtracting `a·dt/2` from the continuous rate stops correcting below `a·dt²/8`, which leaves a
      brisk mount parked short and unable to close a tracking error). The discrete form is zero at zero
      error and strictly positive elsewhere, so it satisfies all three.
    - Tracking uses **velocity feed-forward**: a command carries the rate its bearing is sweeping at, and
      the hull's own angular velocity is subtracted, so holding a world bearing on a turning ship needs
      no separate correction. Without it a turret trails a moving target by about one step of the target's
      angular motion — metres of miss at gunnery range.
    - **Command turrets before advancing the world.** The feed-forward cancels the hull's rotation over
      the coming step, so the slew and the rotation must cover the same interval. Command from a hull that
      has already turned and the turret holds its bearing exactly one step of rotation behind.
    - Firing needs **both** `onTarget` and not `blocked`: a turret whose target lies outside its traverse
      arc slews as close as it can and sits there, on target with respect to its command but not aimed at
      anything.
    - **The ends of a traverse arc are stops.** A mount counter-rotating against a spinning hull reaches an
      end faster than it can brake there; it halts against the end, its rate zeroed and the hull taking the
      reaction, rather than coasting on into the gap. Past the gap's middle the nearer end used to be the
      far one, so a barrel that overran far enough carried on round, holding its world bearing through the
      arc its traverse forbids while the ship spun beneath it.
    - **Both limits come from one drive.** The mount ring delivers torque and power proportional to the
      turret's mass, so acceleration is `torque / inertia` and the top rate is `power / torque` — the same
      for every mount, and reached only by the smallest. A big mount is slow because it is slow off the
      mark, so the time to swing grows about as its size rather than as its size squared. Only a turret's
      dome swings — the square its barrels sit across, one deck deep — while the rest of its box, the
      decks below and the ring itself are base and stay put. A turret's torque comes from its traverse
      gear, and how much of the mount that is is a knob (`turning`): more swings faster, weighs more, and
      takes room from the loading gear or the bank. A hull mount's drive is sized by
      the weapon it trains rather than the block it is welded into, and swings the barrels alone, so a
      deeper block behind the same barrels trains them neither faster nor slower.
        - What makes that discriminate between mounts is **inertia**, which counts each barrel as a rod
          running out from the pivot rather than as part of the box the module is declared as. Mass cancels
          out of `torque / inertia` exactly, so without the barrels a mount's agility would depend on
          nothing but its footprint, and lengthening its gun would be free. With them, buying muzzle
          velocity costs traverse — a point-defence mount trains at over a degree a frame and holds a
          bearing against its own ship's manoeuvring, while a capital gun needs a steady platform.
- **Projectiles are not bodies.** A projectile is `(position, velocity, payload)` in a flat array,
  resolved by testing the swept segment `p → p + v·dt` against the broadphase. Tunnelling is
  structurally impossible rather than patched, it is cheaper than a body per bullet, and it is
  the natural formulation for penetration through internals.
    - **But a torpedo is a body, not a projectile.** Per §2 a torpedo is a strike craft with a warhead in
      place of a gun, so it thrusts, steers, picks targets, obeys doctrine and collides — none of which a
      swept segment can do. The discriminator is **propulsion and guidance, not lethality or size**: a
      one-tonne kinetic penetrator is a projectile, a small guided munition is not. Projectiles are launched
      and thereafter only fall. Beams are neither — a laser is an instantaneous cast with no store and no
      flight time.
- **Impacts are resolved outside ballistics.** A round that hits is parked at the point of contact and
  marked _pending_. A separate **terminal ballistics** model — a pure function of (round, surface,
  incidence) — decides _penetrate_, _embed_ or _deflect_ and returns a residual; only then does the damage
  model spend that residual walking the internals. Ballistics reports the impact and nothing more, because
  consuming a round is itself an outcome. The split works because the decision needs only _local_ surface
  properties (armour thickness, hardness, incidence angle) and none of the damage model's bookkeeping.
    - **Deflections take effect from the following step**, not as a within-step substep, so the projectile
      phase stays one pass and the damage model stays out of the inner loop. Carrying the remaining
      `(1 − t)·dt` as a substep is the richer option if deflection ever needs to chain inside one step; it
      would need a cap on deflections per step, and each re-cast would have to ignore the body just struck.
      A skid off a plate _inside_ a hull is the exception: the round is already being walked in the hull's
      frame, so it carries on along the new line within the step, capped, never re-striking the module it
      is in.
    - **A round parked exactly on a surface must not re-hit it.** `segmentCircleT` therefore treats only
      _strictly_ inside as an immediate hit, and settles the exactly-on-surface case by direction of travel.
      Otherwise a deflected round strikes the same hull again on its very next step, forever.
    - **Two rounds hitting the same module in one step** are both stopped by it, even if the first destroyed
      it. Not a phase-ordering compromise but the physical answer: a wrecked module's matter is still there,
      so it still stops a shell. This falls out for free from the rule below.
- **Collision:** impulse-based, single pass. Stacking and resting contact are artefacts of a
  persistent force pressing bodies together; in space there isn't one, so the hard case never arises.
  Built in `sim/collision.ts`, and geometry is the same two-stage question shots ask: bounding circles
  say which pairs _could_ have met, module boxes say whether they did. **A pair closing faster than half
  the thinner module in a step is swept**, the modules tested along the way in strides of that half, since
  tested only where it ended a fast hull is found past the middle of what it hit, pushed out the far
  side, or never inside it at all; under `SWEEP_FLOOR` (15 m/s) nothing is swept, since landing, grinding
  and rock's give are slower and nothing that slow gets through a hull. Where that has happened — no contact, one coming apart, or one past
  halfway pushing out well off the way they came — the first touch is the contact, and the pair is taken
  back to it, shared by their masses so their centre of mass stays put; otherwise where they ended
  stands. Rotation over the step is not swept. Three approximations, all of
  them affordable because a collision here is a rare violent event rather than a pile of resting
  bodies: **one contact per pair of hulls**, and another where a claw's arms are in one of them, the deepest module against the deepest module, where a
  manifold of two points would be needed to hold two hulls flat together; the contact acts through the
  **middle of the overlapping face** rather than a corner, so two ships meeting squarely shove rather
  than spin; and the overlap left after the impulse is corrected out over a few steps rather than
  resolved at once. A body with no hull does not collide at all — everything in a battle is a ship or
  the wreck of one, and a bare mass with a radius is not a shape. **Two contacts give** rather than stop
  in a step, since a hull breaks up on the impulse one step puts through its welds: **rock** sinks in up to
  `ROCK_SINK`, and never past half the thinner module's thickness (`ROCK_SINK_SHARE`), pushed back like a
  damper (`ROCK_DAMPING`), in proportion to how fast the two close and not at all once they stop, the overlap
  left; rock and kernels hold what rests on them against sliding and rolling, up to `ROCK_FRICTION` of the
  push along the contact, so a wreck turns with its rock; and **a claw's arms** never stop anything hard.
  Met square on they stab in, pushed back evenly enough to stop `CLAW_GRIP_DEPTH` of their reach in, no harder
  than `CLAW_STRENGTH` per metre of the claw's width, and held sideways; met any other way they drag, as rock
  does. Which way something came is read from how the two are moving, so what crosses the arms drags however
  little of it is past their points; what has come to rest is taken by the shorter way out. Their depth is
  measured along them, since they go in deeper than the shallowest way out, and they never stand in for what
  else has met, which the claw's block does.
- **The spatial index is for queries, not collision pairing.** At a few hundred bodies, a sort along x and
  testing each body against its neighbours there is cheaper than keeping an index for it; the pairs are
  still taken in body order, so contact order does not depend on the sort. What is expensive is thousands of
  projectiles, turret line-of-sight checks and blast radii each interrogating a small region every step —
  body count multiplied by query count. A uniform grid (rather than a tree) because everything moves every
  step, so the index is rebuilt in one linear pass with no hierarchy to rebalance, and cell traversal is
  plain ascending order, which keeps damage application order reproducible.
- **Weld on slow contact** (`Ships.weld`, built). A module at or under `RAGGED_INTEGRITY` has ragged edges,
  and two bodies closing at under `WELD_SPEED` hook together if either touching module is ragged and
  neither has parted within `WELD_SETTLE`. A hull mount collides as it is drawn — its block, and a gun's
  barrels where they point now or a beam's lenses on their discs and stalks — and nothing welds to a barrel or
  a lens: they do not tear in a way that hooks, and what welded to one would be left behind, fixed to the hull,
  when it trained away. What touches one welds, if at all, where it comes to rest on something else. An engine's bell does weld, though a layout is never attached by one, as debris can snag on it. They merge into
  one body, momentum and angular momentum kept, with their designs joined by a **seam** (`ShipDesign.seams`)
  a `HOOK_SHARE` of the narrower face wide. A seam tears like any weld, but carries no command. This makes
  wreckage into larger chunks worth chasing down and harvesting, instead of lots of tiny fragments.
  A ship under control with robots aboard also welds on any loose wreck touching it at under `WELD_SPEED`,
  torn or not and closing or not, keeping its own body (moored too, though not parked on a pad), so its robots
  can take it apart rather than leave it rattling against the hull.
  **Wreckage lodges on rock**, and so does any ship, flown or not, that has lain against an asteroid at under
  `REST_SPEED` where they touch for `REST_TIME` (0.25 m/s for 10 s, first guesses): stuck, a fighter would
  otherwise press on the rock and flash against it for good, burning what fuel it had. The rock keeps its
  body and its rail; a ship lodged still flown is still a ship, fighting with whatever it can use.
  **Command** runs from a working core through its hull's welds, and stops at a ragged module (a core
  excepted), so a ship hooked to debris cannot use a live engine or gun on it — nor one of its own beyond a
  torn spine. An uncommanded module thrusts and fires at nothing, and scoring caps a ship's hull at what it
  started with, so a towed wreck is not counted as its own.
  **Two ships on one body.** When both sides of a weld have cores, both ships ride the merged
  body: each keeps its side, orders, doctrine and scoring slot, and works only the modules it brought
  (`Ships.owns`), so each pilot flies the whole body with its own engines and the thrusts add up. Their
  mounts shoot at each other, since a shot may land on its own body. Each mount's trigger mask is then
  rebuilt from its own side's modules, so the other side's modules are targets, not its own ship
  downrange. Their pilots still fly as though the other were not there. A hulk whose cores are out rides too,
  flying nothing, so its side still has it to score. A wreck hooked on after that is nobody's.
  When the body comes apart, each ship goes with the piece it is flown from — its lowest working core —
  so a torn seam parts them as the ships they were. Hits are credited to whoever works the module struck.
  Docking ports and claws will let ships connect to each other on purpose, by bumping together gently, with
  rules of their own — refuelling fighters, for example. Every case _removes_ bodies rather than adding
  sustained contacts.
- **Engine allocation** is solved **once per blueprint**, not per tick: given desired body-frame
  force and torque, find non-negative throttles minimising propellant, subject to
  `Σ uᵢTᵢdᵢ = F` and `Σ uᵢTᵢ(rᵢ × dᵢ) = τ`. Three constraints in a plane. Per-tick control is then
  a matrix multiply; recompute only when modules are lost. This is what makes 100 strike craft cheap.
    - **The achievable (Fx, Fy, τ) set is a 3D polytope that can be drawn for the player.** For a game
      whose depth is ship design, showing what an engine layout actually bought is a headline feature.
      In 3D the whole set is 6-dimensional, though the slice the editor draws, the push available with no turn,
      would be a surface.
    - **A pilot only asks for torque from engines whose lever arms make it worth having.** An arm is
      torque bought per newton of unwanted force, so an engine nearly in line with the centre of mass is
      a dreadful way to turn: a sliver of twist, and a whole engine's thrust for the rest of the layout to
      cancel. Worth less than nothing once there is fuel to burn and a plume that burns what stands behind
      it. Useful is a fraction of the ship's own reach rather than any fixed distance, so the rule means
      the same thing on a fighter and on a capital. It bounds the _demand_ and nothing else: the arm is
      real, the ship feels it, the allocator still trims it with the engines that do turn the ship, and the
      envelope drawn for the player is the same envelope.
    - **No two engines that undo each other ever burn together.** A pair whose whole wrench cancels can
      do nothing as a pair that either could not do alone, so whatever throttle they are spending on each
      other comes off — which matters beyond the fuel, since an engine burns what its plume is pointed at.
      Judged on the wrench and not on which way each pushes: a bow engine and a stern one pushing
      opposite ways are a _couple_, which is how a ship turns on the spot, and are left alone.
    - **A lopsided layout turns as well as pushes**, and the pilot allows for it twice. It plans the braking
      of a turn on the torque that stops it, not the one that starts it, since a turn planned on the
      stronger way overshoots past half round and goes round again. And asked for more force than it has,
      the allocator can give the turn up for it, or turn the hull the wrong way, so the pilot halves the
      force it asks for while a turn worth having is starved. Only starved: a lopsided hull loses a little
      turn whenever it pushes at all, and halving for that would leave it unable to move.
    - **A pilot says what it wants; the helm decides how, with whatever engines are left** (`sim/helm.ts`).
      Alongside the velocity it wants, a pilot asks to _face_ a heading — its guns on a target, its claw on a
      face, its port on a port — or to _steer_, where it goes mattering and which way it faces not, or to
      _hurry_, steering as fast as it can push. Steering, the helm turns the push that pushes hardest — the
      mains, or once they are gone whatever left pushes hardest — onto the change of velocity it needs, but not
      for one under its slack (`STEER_HOLD_SPEED`, 5 m/s, or less for a pilot that must arrive gently, as a
      docking one must) while the push already points within `STEER_HOLD_ANGLE` (60°) of it, or it weaves,
      turning after each small correction and overshooting it. A pilot with a heading of its own to rest on
      — a ram's target — keeps it for a change under its slack, its other engines making the correction; one
      with none turns for it rather than push the wrong way. A layout that cannot hold a heading — one that
      turns only one way, or one way less than half as hard as the other (`WEAK_TURN`), or whose push along
      its steering bearing with its turns cancelled is less than half its push that way at all
      (`STEADY_PUSH`) — spins instead, at `STEER_SPIN` (a turn every 8 s), firing as its push comes round:
      it asks for the turn a straight push brings rather than for none, which the allocator would buy by not
      pushing. Hurrying never spins, since a spin gives a third of its push: it points, however it can, then
      burns. Every pilot that plans a stop asks the helm what it can push and how soon (`pushAbility`) — a
      1/π share after half a spin, spinning — rather than reckoning it from its mains, so the planning and
      the flying agree. What it does is no business of the helm's: landing, docking, ramming, fleeing and
      getting out of a rock's way all ask it the same way, and so does a fighting ship that turns from its guns
      to burn (`burnGain` says what that buys; doctrine weighs it against its guns).
    - **A ship resists spinning faster as hard as its doctrine says** (`spinResist`, 0 by default). On top
      of the turn it wants it asks for torque against its rotation, `spinResist` × (spin ÷ `STEER_SPIN`) × the
      torque it has the way it spins, and that ask is added past the clamp to what the layout can give. So a
      lopsided hull whose push would spin it further, which once had its "stop" clipped to "no torque" and
      went on pushing, holds that push back instead: the allocator, asked for a turn it cannot give, keeps the
      engines that would feed the spin off. It caps a spin rather than stopping it — a hull with no torque the
      other way coasts at the rate it reached — and it caps a deliberate turn too: at 1, a turn tops out at
      `STEER_SPIN`. Zero lets it spin up, which suits a spinner; a turreted ship with even thrust wants it high.
      Holding a wreck in its claw, a ship otherwise rests its engines, but with `spinResist` above zero it
      turns the two of them against the spin the grip left them with. Not an asteroid, whose spin is the rock's.
      Off by default because any at all costs a crippled hull its landing: one steering by its push, every
      push a little turn, holds the push back and never settles on its pad.
    - **Three of the allocator's trade-offs are doctrine's** (`approach.offAxisCost`, 100,
      `approach.acrossCost`, 0, and `approach.usefulArm`, 0.01): how reluctant it is to fire an engine
      pointing away from the push asked for; where it cannot meet the whole demand, how much more it minds
      pushing across the way asked than pushing short or turning, so a lopsided ship pushes the way it is
      asked and turns rather than drifting off course, except while landing or docking, when it steers as much by
      what its pushes turn it as by its turning engines; and how long a lever, as a share of the layout's
      reach, an engine needs before the pilot asks it for turning. The layout is shared by every ship of a
      design, so all three are passed in on each call rather than held by it.
    - **A pilot never turns into something.** Before turning either way it asks whether that would swing
      any module of its hull towards a module of another hull nearer than it needs to stop turning that
      way, from the rate it has, plus a tenth of its radius; if so it does not start the turn, and stops one
      under way. Module by module, since what a turn sweeps is the ends of a hull, not its middle. What it
      means to touch — the target of a ram, a claw, a landing or a dock — is left out.
    - This is the exact problem ("RCS engines") that stalled the old project.
- **Integrator:** symplectic (velocity Verlet / leapfrog), fixed timestep, with substepping near
  deep gravity wells. Semi-implicit Euler visibly precesses and spirals orbits.
- **Trajectory prediction** by running the integrator forward on a copy of the state — one sim, not
  a second predictor that disagrees with it.

### Parametric modules

A small set of archetypes with continuous parameters rather than a catalogue of discrete parts:
size, aspect ratio, constant wall thickness (so scale reads honestly), reinforcement level.
Mass from wall volume, capacity from interior area, strength from thickness and reinforcement.

- Balancing becomes **designing scaling laws**, not tuning a table of hundreds of part stats.
- The existing genome already emits continuous scaled numbers, so evolution can search _shape_
  rather than a discrete part index.
- **Watch for degenerate optima.** If capacity scales as r² and mass as r, bigger is always better and
  everyone builds one enormous tank. Counter-pressures: structural stress rising with span, damage
  locality (one big tank means one hit loses everything), and protruding large modules becoming
  gun-vulnerable.
- **The GA is an automated exploit-finder** for these scaling laws — any mispricing gets discovered
  in your own game within a few generations. This is a strong argument for building headless
  evolution early.
- **A ship is flown from a core, and may carry more than one.** A core is the archetype that makes a
  layout a ship rather than a hull: a compartment of computing, priced by the floor it fills, and the
  anchor every rule about how a layout hangs together is stated against. It buys no capability, so what
  stops a ship carrying five is that each one is dead mass and a small one is fragile — and it is worth
  carrying two, because a hull cut between its cores is **two ships** rather than a ship and a wreck.
  A ship with no working core neither manoeuvres nor lays a gun, whatever is left of its engines and
  mounts, which is what makes a hit amidships worth more than stripping a battery one mount at a time;
  the floor on a core's machinery is low enough that half a metre square is a working one, since every
  craft here is computer-flown.
- **A core reaches only so far.** An active module (an engine, a gun, a claw, a pad, a port, a slipway or
  a robot bay) works only while the block of it, without its barrel or bell, touches the circle of a
  working core of its own ship (`ShipDesign.coveredBy`); structure, tanks, holds, batteries and
  generators need none. The circle's radius is `CONTROL_REACH` (15 m) times the core's computing in m³ to
  the power 0.3 (`controlRadius`), so ten times the computing reaches about twice as far. A core of 1 m³
  or less is all computing; a bigger one computes with a share of its interior, `computing` on the
  layout and 10% by default (`CORE_COMPUTING_SHARE`), never less than 1 m³, and the rest is stores. The
  Dinky's 0.6 m core reaches 3.8 m; a fighter's core of a cubic metre or so reaches 15 m, a Gunship's
  33 m, and a 60 × 380 m core 211 m. A long ship carries a second core, or gives one more of its
  interior to computing. A core past its control cutout reaches nothing, and what only it reached goes
  dark — drawn faint in a battle — while the rest of the ship fights on. The editor draws each core's
  reach as a dashed circle, tints what is out of every one and lists each as a warning, and works out
  the ship's figures without it (`inReachDesign`). A core's computing share is a knob a run mutates.
- **Hull and tanks may be triangles; every other archetype is a box.** A module is a box because
  nearly every archetype has something coming out of one face of it — a bell, a barrel, a ring — and
  a box is what those are measured against. Structure and a tank have nothing protruding, so they may
  instead be given **three corners the author places one at a time**, and a hull of rectangles that
  could only step towards a prow can draw one. The corners are the whole of the module: its walls, its
  mass, what a shot crosses, what it is welded to, and what a turret cannot see past, all through one
  outline that a box and a triangle both answer. The same laws apply over the shape rather than over
  the proportions — the walls are what is left when the corners are inset by a wall's thickness, so a
  sharp corner loses far more of its floor to wall than a blunt one, and a sliver of a plate is all
  wall. Depth is the narrowest way _through_ the shape, so a long wedge is a thin module however far
  it reaches. What a triangle costs is the two things a rectangle has and it has not: a face to size
  it by — so there is no seam to drag and no face for a neighbour to be carried by, and the three
  draws that breed one are stated as corners rather than faces — and a face for something to stick out
  of, which is why
  only those two archetypes may have corners at all. A triangle is stored centred on its own centroid
  and wound anticlockwise, so its position goes on meaning the middle its mass acts at; `length` and
  `width` stay filled in as the box the corners fit inside, derived rather than authored, and nothing
  that asks where the matter is may read them.
- **A module's position is the middle of its block, for every kind.** An engine's bell, like a gun's
  barrel, reaches out past its block along its facing, and what it makes as a body is measured from
  there (`bodySpec`). Everything geometric goes through `moduleCentre`. Files written before format 3
  placed an engine by the middle of its mounting face, and are moved to its block's middle as they are
  read.
- **A module's mass acts where it sits within the module, not at its middle** (`massCentre`). A hull
  mount's block and an engine's block are heavier per metre than the barrel or the bells beyond them, so
  each module's stats say how far along its box its centre of mass lies (`massAlong`), and a ship's centre
  of mass and inertia are summed from there. A turret's barrels go round with it, so its mass stays at its
  middle.

### Determinism

Target: **bit-exact on the same machine and build**; code shaped so cross-platform is a swap, not a
rewrite.

- Fixed timestep. Seeded PRNG threaded explicitly — never a global random.
- No `Date.now()`, `performance.now()`, `Math.random()` or wall-clock anything inside the sim.
- **Write our own `sin`, `cos`, `tan`, `atan2`, `exp`, `pow`, `log`, `hypot`** from `+ - * /`
  (~200 lines of polynomial approximation) from day one. These are _explicitly
  implementation-defined_ in the ECMAScript spec and differ between V8, SpiderMonkey and
  JavaScriptCore, and V8 has changed its own between versions. `Math.sqrt` and basic arithmetic
  are exactly specified and safe. This is cheap and it buys portable replays and async PvP.
- Determinism pays for: replay and scrubbing ("why did my design lose?"), reproducible evolution
  (otherwise a real fitness gain is indistinguishable from noise), and golden regression tests.

**Cross-platform determinism appears to be already achieved, without fixed-point arithmetic.** As of
2026-09-03 the golden checksums hold bit-identically on x64 Linux, x64 Windows and **ARM64 macOS**, across
Node 20, 22 and 24 — see the CI matrix in §9. That is the expected outcome rather than luck: IEEE-754 mandates
correct rounding for `+ - * /` and `sqrt` on any conforming hardware, and the simulation is built from nothing
else, with the implementation-defined functions replaced by our own.

The practical consequence is that the target above is conservative: portable replays and async fleet-vs-fleet
work today, and the fixed-point option may never need to be exercised.

CI stopped running on ARM64 macOS on 2026-11-04, so since then only x64 is checked continuously.

Treat this as strong evidence, not proof. CI verifies the _current_ fixture scenarios, which do not yet exercise
`atan2`, collisions or the engine solver. The claim gets stronger as scenarios are added — which is a reason to
add a golden scenario alongside each new subsystem rather than at the end.

**Deferred:** light structural stress simulation for plastic buckling under load. Cheap to add later
— the connectivity graph is already the right substrate (nodes and beams, static load solve, sever
or flag on yield). Deferred because long thin hulls are already punished by being easy to sever.

---

## 5. Technical architecture

TypeScript throughout. Four layers, one contract: **commands in, snapshots out.**

```
(repository root)
  sim/      pure TS. No DOM, no renderer, no timers, no engine types.
            Typed arrays, allocation-free hot loops, deterministic.
            Runs unchanged in the browser and in Node.
  render/   PixiJS (WebGL). Consumes state snapshots. Knows nothing about game rules.
  ui/       React. UI state only. Sends commands, samples telemetry.
  host/     Window and worker lifecycle, tab/window management.
  scenarios/  Data files.
```

- **The sim runs in a `SharedWorker`.** Not only to enable multi-window: browsers throttle
  background tabs to roughly 1 Hz and stop `requestAnimationFrame`, so a main-thread sim freezes
  when its tab is minimised. In a worker it keeps running.
- **Multi-window is nearly free** given that boundary — every window is a view subscribing to
  snapshots. Ship editor on one monitor, battle on another, evolution graphs on a third.
  (Fall back to a dedicated worker plus leader election if `SharedWorker` support is a problem.)
- **`SharedArrayBuffer` requires cross-origin isolation** (`COOP: same-origin`,
  `COEP: require-corp`). **GitHub Pages cannot set those headers**; Netlify, Cloudflare Pages and
  Vercel can. Otherwise use `postMessage` with transferable `ArrayBuffer`s, which works anywhere.
- **React is set up as it is used professionally** — the tooling, structure and component conventions
  in ROADMAP.md §8 step 16, with components developed in Storybook — since learning React in a form that
  carries over to work is a main reason for it (§1). Until §8 step 16, every page drives the DOM by hand from `host/`
  and `editor/`.
- **React holds UI state only** — which panel is open, which ship is selected, editor values.
  Never per-frame sim state: a 60 Hz re-render over hundreds of entities is a performance
  catastrophe. The battle view is a `<canvas>` React mounts and then ignores. Sample selected-ship
  telemetry at ~10 Hz. (React StrictMode double-invokes effects in dev — expect to accidentally
  start two simulations at least once.)
- **Rendering:** procedural 2D vector art generated from each module's shape data, colour and
  metadata. **Triangulate a blueprint once, instance per ship** — the same precompute pattern as the
  engine matrix. WebGL through PixiJS, because ~4,000 filled paths per frame is beyond Canvas2D.
  Pixi rather than raw WebGL because it is what work is likely to adopt (DECISIONS.md 2026-10-28).
    - **How it is drawn now:** the battle view, the editors and the fleet pictures draw with Pixi: the
      backdrop and capital hull fills as Pixi's own shared geometry, and everything else as
      `render/canvas2d.ts` drawing through a Canvas-shaped adapter (`render/pixiCanvas.ts`), so canvas2d.ts
      stays the one description of what things look like. Where WebGL is missing, Pixi falls back to its
      own Canvas2D renderer, without the lighting. The fleet strips down the battle's edges are still drawn
      on a 2D canvas of their own (ROADMAP.md §8 step 17).
    - **What moves is drawn as though photographed over the last step, ending at the moment drawn.**
      Tracers and flashes are streaked over it now (`render/exposure.ts`), and so is anything given motion
      blur later, solid objects included: a thing's leading edge is where the snapshot has it. Not centred
      on the snapshot, since then a round about to hit lies over its target (DECISIONS.md 2026-12-04).
    - Procedural art means **adding a module type costs zero art**, and module variety _is_ the
      content. It also guarantees the picture matches the simulation, which matters when the picture
      is the instrument you read design failures from.
    - Later polish is _better procedural_ — bevels, panel lines, greebles, decals and logos derived
      from module metadata, damage states from hit points — not hand-made assets bolted alongside,
      which would look inconsistent. Procedural 3D remains possible later as a skin; the sim boundary
      is what keeps that option open.

### Why TypeScript rather than Godot or Unity

- The dominant cost in this game is **application UI** — ship editor, internals view, order
  layer, doctrine config, fleet management, evolution graphs — with a real-time canvas in the
  middle. The web platform is the best UI toolchain available.
- Distribution by URL. Sharing a link matters for a project whose goal includes showing people.
- Owning the physics is required for the integrator choice, trajectory prediction, regional physics
  and determinism; no engine allows that. See §4.
- Learning TypeScript, React and WebGL has direct professional value, which on a long-timeline
  hobby project may matter more than any technical factor.
- **Deliberately a major ahead of the work toolchain.** Work pins TypeScript 5.6; this
  pins 7, which is a larger jump than a usual bump because the compiler itself was rewritten. That is
  the point rather than an oversight: work will reach it eventually, and meeting its rough edges here
  first is exactly the transferable value §1 asks for. The same holds for React and WebGL, which the
  work repo does not use at all yet — so this project is the proving ground for both.
- **Accepted cost:** currently productive in Unity 6 on another project; that productivity is being
  given up deliberately. Also: allocation-free typed-array code is less pleasant than C# structs,
  and this is the main technical tax being accepted.

---

## 6. Data and persistence

- **SQLite via `wa-sqlite` on OPFS**, inside the worker, for evolution and analysis data. SQL is
  genuinely the right tool for "filter individuals by run, order by generation and score" — those
  queries already exist in `DebuggingScripts.sql`. The result is a real SQLite file, openable in any
  SQLite tool.
- **A blueprint places assemblies, not just modules** — named groups referred to rather than repeated, so
  that every copy of a part is the same part, a reflected instance makes symmetry structural, and a repeat
  count makes a long row of identical bays a single number. Resolved by `expandBlueprint` into the flat list
  everything downstream works on.
- **Blueprints are JSON** (`sim/blueprintFile.ts`), with angles in degrees so a file can be hand-edited and
  nothing derived stored, so a corrected scaling law reaches old files rather than being frozen into them.
  A file arriving from elsewhere is parsed rather than trusted, and the ships that ship with the game go
  through the same parser so that path can never rot unnoticed.
- **Files on disk** for saves and blueprints. Blueprint sharing as a file or URL-encoded string is
  a cheap and strong social mechanic, and it doubles as the import path for async PvP fleets.
- **Browser storage can be evicted** — by storage pressure, privacy settings, or the user clearing
  site data. Call `navigator.storage.persist()`, keep an "export database" action prominent, and
  prompt after long runs. Anything you'd be upset to lose must end up as a file on disk.
- **A campaign save is the whole battle written out,** never a seed and the orders to replay, which any change to how
  battles play out would break. It is kept in IndexedDB, and exports to a file. A save from an older version loads
  with whatever is new filled in, and old saves kept as test files show when a change stops that. One from an older
  blueprint format is refused until it is given an upgrade, since the figures its ships hold may mean something else now.
  Until the prologue is finished, a change may break saves made before it
  ([SCS-496](https://linear.app/space-combat-simulation/issue/SCS-496)).
- **A ship keeps its own copy of the design it was built to,** so editing a design never changes ships already built.
  Renaming a design makes it a new one, and old versions are neither numbered nor listed.
- **No server** until there's a concrete reason. A static site never rots and costs nothing to keep
  alive through dormant periods.

---

## 7. Evolution

Tiered, because the two tiers have completely different sample economics.

**Strike craft — in-battle, continuous.** Craft carry variant configurations; the mothership
produces mutated copies of high scorers during the battle.

Fitness must be **cohort-relative and exposure-normalised**, or it selects for luck, not design:

- Normalise by exposure — damage per second under fire, or per shot fired, not absolute totals.
- Compare only within cohorts: craft that spawned in the same window with the same order type.
- Require a minimum sample count before a variant may reproduce.
- Keep concurrent variants few (4–8) so each accumulates meaningful samples.

_Rationale: a craft's damage dealt and received depends far more on when it spawned and what it was
sent at than on its configuration. Naive scoring selects for soft assignments._

**Capitals — between-battle, directed search** over doctrine parameters. Small population,
expensive evaluation.

**Campaign enemy: constrained search space, not free-form.** Legible axes only — standoff range,
armour fraction, point-defence fraction, aggression, weapon-type mix — with **small steps** per
generation: every number drifting a little rather than a few moving a lot, and at most one module
added or removed, so a descendant reads as one. Variants arrive **named**, using the existing species/subspecies taxonomy
generated from the module tree. The target is TIE-fighter-variant family resemblance: obviously the
same lineage, obviously specialised differently.

_Rationale: unconstrained evolution produces inventive, illegible ships — delightful in a sandbox,
useless as an antagonist. If the enemy gets quietly 5% better nobody notices, and the headline
feature becomes invisible._

**Free-form genome search** — the circular genome, jumps, emergent species — is retained for the
**sandbox mode**, where weirdness is the entertainment.

**Scheduling and fairness:**

- Run the next enemy generation in **workers during the current battle**, not in a loading screen.
  A browser game with procedural art has nothing to load; a fabricated progress bar would be worse
  than free.
- **Evolve against a distribution**, not a point: the current fleet plus perturbations plus the last
  few missions' fleets, so counters generalise rather than snipe.
- **Select for "better than last generation"**, not "optimal against the player".
- **Lag by a mission**, so a new idea gets a window in which it works.
- **Surface it as intel** — "the enemy is fielding more armour". Adaptive opposition is fun exactly
  when it is visible and anticipatable; invisible adaptation reads as cheating.
- Let the player inspect captured enemy designs, including a **diff against the previous variant**.

---

## 9. Practices

Seven things, and deliberately nothing more:

1. **Golden battle tests from Slice 0.** Fixed scenarios with bit-exact pinned outcomes. This is the
   entire return on buying determinism: after a gap, one command tells you the sim is intact.
   Without it you'll be afraid to touch the physics, which is where the interesting work is.
2. **This document, kept current**, with the Status section at the top actually updated.
3. **CI running tests on push**, so the repo reports its own state without an environment setup.
   `.github/workflows/ci.yml` runs the suite on **Linux across Node 22, 24 and 26, plus Windows on Node 26**.
   The Node axis is not redundancy: the golden tests pin exact checksums, so passing them on three V8 versions is
   what actually verifies the hand-written transcendentals are doing their job. A row that passes on one Node and
   fails on another means determinism has broken across engine versions — the failure mode that ruled out an
   engine's built-in physics in §11. The Windows row is there for a different reason: development happens on
   Windows and the _tooling_ is OS-sensitive (path separators, line endings), so it catches a break in either
   direction. Rows run in parallel and the repository is public, so extra rows cost neither time nor money.

    There is no macOS row any more. It was the only ARM64 runner, but in two months it never flagged anything
    the x64 rows did not, and its runners stopped being allocated; see DECISIONS.md 2026-11-04. Cross-platform
    determinism (§4) is therefore last verified on ARM64 as of that date.

4. **The viewer driven in a real browser**, in `tests/browser/`, on one CI row. A renderer typechecks
   perfectly while drawing a black rectangle, and a control can be wired to nothing; neither shows up in a
   unit test or a checksum. These deliberately do not re-check the physics — the viewer and the golden
   `duel` run the same code — so they stay quick, a few seconds including the build. Kept out of `pnpm test`
   because that has to run from a cold checkout without a browser.
5. **Single-command headless runs** — `pnpm battle scenarios/duel.json`. Re-entry from a cold
   checkout should be one command.
6. **A `CLAUDE.md`** for this project.
7. **A GitHub Pages deploy of the app**, published from `ci.yml` on green master. The point of it is
   the URL: the game is something to open on a phone or hand to someone, rather than something that needs a
   checkout and a toolchain. It is also the only honest way to try the real thing — worker boundary, host
   lifecycle, touch input — on a device that is not the development machine.
   Built in the job rather than committed. A bundle in the tree conflicts on every branch that touches a
   source file, and nothing would guarantee it matched the source it claims to come from, so it goes stale
   silently. It publishes only after the typecheck, test and browser jobs pass, because the published page
   is the one people are handed.

Two mechanisms enforce the non-negotiables automatically, so they do not depend on remembering them:

- **`sim/tsconfig.json` gives the simulation no ambient types** (`lib` omits DOM, `types` is empty), so
  `window`, `document`, `console`, `process` and every Node API are compile errors inside `sim/`.
- **`tests/architecture.test.ts` scans the simulation's source** and fails on any reference to `Math.` outside
  `sim/math.ts`, on the implementation-defined `Math` functions anywhere, on host globals, and on imports that
  escape `sim/`. Comments are stripped first, so documentation may discuss a forbidden API. This catches the
  class of violation the compiler cannot: `Math.sin` type-checks perfectly and silently destroys replay.

**Anti-recommendation:** no elaborate tooling before the doctrine/orders slice. Editor
infrastructure, asset pipelines and clever abstractions are the most seductive form of
procrastination available to a programmer and they feel like progress.

---

## 10. The old Unity project

A 2017–2021 Unity 3D prototype, in `SpaceCombatSimulation/` until it was removed from the tree once the new sim
ran evolution headlessly. It now lives in [SpaceCombatSimulationUnity](https://github.com/kiml42/SpaceCombatSimulationUnity/tree/master), and in this repository's history at
commit `6e667dc` (`git show 6e667dc:<path>`). Opening it in a Unity 6
editor converts it irreversibly, since it is pinned to 2022.3.15f1.

Nothing ported as code. What ports is the **design**. Worth reading rather than reinventing (paths as at `6e667dc`):

| What                                                             | Where                                                                                          |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Circular-genome-with-jumps encoding — not rebuilt; §12's sandbox | `SpaceCombatSimulation/Assets/Src/Evolution/GenomeWrapper.cs`                                  |
| Species/subspecies naming from the module tree — not rebuilt     | `SpaceCombatSimulation/Assets/Src/ModuleSystem/ModuleRecord.cs`                                |
| Competitor selection — rebuilt in `evolution/generation.ts`      | `SpaceCombatSimulation/Assets/Src/Evolution/Generation.cs`                                     |
| Spawn positioning, orientation, velocity — superseded by maps    | `SpaceCombatSimulation/Assets/Src/Evolution/MatchConfig.cs`                                    |
| Evolution schema and analysis SQL                                | `SpaceCombatSimulation/Assets/StreamingAssets/CreateBlankDatabase.sql`, `DebuggingScripts.sql` |

Specific failures worth not repeating:

- `Turret/UnityTurretTurner.cs` drives a `HingeJoint` motor with a pure proportional controller on
  velocity, and `Turret/TurrertTurningMechanism.cs` hands the gains to the **genetic algorithm** to
  search. Asking a GA to find stable PD gains for a jointed chain through a physics solver produces
  exactly the huge torques and damping forces observed. Turrets are kinematic now.
- `Controllers/HighSpeedProjectile.cs` lets Unity move a rigidbody clean through its target, then
  raycasts the swept segment afterwards and teleports back to the hit point. Right algorithm, wrong
  layer. Projectiles are swept segments now.
- `ObjectManagement/TimeDialationDevice.cs` drives the _global_ `Time.timeScale` and auto-scales from
  render frame time, which is why "Autotime doesn't work with batchmode" is in `ToDo.txt`. Sim speed
  is now "how many fixed steps per rendered frame", identical headless and at 100×.

---

## 11. Rejected alternatives

Recorded so they aren't reopened without new information.

| Rejected                                                        | Why                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modernise the Unity project                                     | Nothing ports; the RTS is ~100% new work regardless; the 2022.3 → 6.3 upgrade is an unrewarding slog paid for a codebase being replaced.                                                                                                                                                                                                           |
| Stay 3D                                                         | What matters in a ship is buried inside it, where a 3D editor hides it; a controllable ship needs seven fixed engines rather than four; depth is hard to judge in a battle; and most of what flies, docks and collides would be redone. Not because of orders, drawing or the engine mathematics (§3, "Why not 3D").                               |
| Strict single plane, perimeter weapons only                     | Weapon frontage grows as r while internal area grows as r², so big ships end up worse-armed per tonne — directly attacking the "another capital is a big deal" fantasy.                                                                                                                                                                            |
| Two genuinely separate physics planes                           | Collapses to one sim plus an internals structure with identical expressive power and a fraction of the machinery.                                                                                                                                                                                                                                  |
| The largest piece of a severed hull keeps being the ship        | Size says nothing about which piece is still a ship; a core does. The piece holding the lowest-numbered working core is the ship, and every other piece with one becomes a ship too.                                                                                                                                                               |
| A core as a flag on an ordinary module (`core: true`)           | Cheap, and it makes "is this an archetype, and what does it cost" two questions instead of one. A core is a compartment of computing with a mass of its own, which is what stops a ship carrying five.                                                                                                                                             |
| One blueprint describing several craft that spawn already apart | A blueprint is one ship: two cores in two separate pieces is two designs, and allowing it means every rule about how a layout hangs together loses its anchor.                                                                                                                                                                                     |
| Keep jointed module assemblies                                  | The joint solver is the cost centre, the determinism obstacle, and the cause of the turret problems. Connectivity-graph severing gives the good part without it.                                                                                                                                                                                   |
| Engine physics (Box2D via Unity or Godot)                       | Deterministic only for an identical binary on an identical platform, and not across engine versions — one editor upgrade silently invalidates every replay and regression test. Also no choice of integrator, no trajectory prediction, no regional physics.                                                                                       |
| Godot 4 with C#                                                 | Genuinely close second, and MIT solves the licensing concern. Lost on UI toolchain, distribution by URL, and professional learning value.                                                                                                                                                                                                          |
| MonoGame / Silk.NET + Dear ImGui                                | ImGui is excellent for tools and will make a game you want to show people look like a debug build.                                                                                                                                                                                                                                                 |
| Raster sprites                                                  | Rotating ships carry baked highlights around under a directional star; fixing it means normal maps, which is 3D work in disguise.                                                                                                                                                                                                                  |
| 3D meshes                                                       | Art cost per module gates content, and module variety _is_ the content. There were only ever 3 mesh files in the old project; there is nothing to preserve.                                                                                                                                                                                        |
| Canvas2D for the real renderer                                  | ~4,000 filled paths per frame is past where Canvas2D falls over. Replaced by the Pixi viewer (§8 step 17).                                                                                                                                                                                                                                         |
| Raw WebGL2 for the renderer                                     | Batching, text, masks and filters all written by hand for the same result, and work is likely to adopt a library rather than raw WebGL. Pixi is still WebGL underneath.                                                                                                                                                                            |
| WebGPU                                                          | No gain for sprites and filled hulls, and Firefox had not shipped it on Linux or Android by late 2026. Pixi has a WebGPU backend, so it stays a switch away.                                                                                                                                                                                       |
| three.js                                                        | A 3D engine for a 2D game. Its lighting is the draw, but text and pointer handling are weak, and work's games are 2D sprites.                                                                                                                                                                                                                      |
| Hand-modelled hero ships alongside procedural ones              | Looks inconsistent, not aspirational. Polish is _better procedural_.                                                                                                                                                                                                                                                                               |
| Evolution in a loading screen                                   | Procedural art means there is nothing to load; a fabricated progress bar is worse than free. Run it in workers during the current battle.                                                                                                                                                                                                          |
| Free-form evolution for the campaign enemy                      | Produces illegible weirdness. Kept for the sandbox.                                                                                                                                                                                                                                                                                                |
| An escort's fight and its charge weighed together as two wants  | Against an enemy moving away from its charge, the blend settles halfway and the escort trails at half the enemy's speed, staying with neither: in Beam Carrier the Dinky Beams fell further behind a crippled ship they had plenty of fuel to catch. It stays or goes by whether an enemy is in its own reach of its station (`shipDecide.guard`). |
| Real-time PvP                                                   | Incompatible with pause-to-think.                                                                                                                                                                                                                                                                                                                  |
| A backend server                                                | Hosting, auth and sync are ongoing work and cost for a project that goes quiet; a static site never rots.                                                                                                                                                                                                                                          |
| Campaign saves replayed from a seed and the orders               | Tiny, but 12 s to load after 12 minutes of play, and broken by any change to how battles play out: 8 of 43 merges to the simulation in 11 days.                                                                                                                                                                                                                                                                                                    |
| Numbered design revisions, or ids apart from names              | Numbers would forbid renaming a design in service; ids would move every lookup by name. Each ship carrying its own copy needs neither, at the cost of not being able to look up an old version.                                                                                                                                                                                                                                                    |
| Campaign first                                                  | Needs progression and campaign-only mechanisms as well as authoring — scripted missions, pacing, narrative — the least-proven discipline. Skirmish is a complete loop and a better environment for the adaptive enemy anyway (hundreds of battles, not fifteen).                                                                                   |
