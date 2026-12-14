# Glossary

What the game calls things, wherever a player reads them: labels, buttons, tooltips, help and errors. Use these
words, and not their alternatives, in anything a player sees, and in the docs when they describe what a player
sees. Code may keep its own names (`BattlePage`, `Blueprint`, `battleRoute`); this is about the words on screen.

## Places

| Term | What it is | Not |
| --- | --- | --- |
| **Main menu** | The landing page | home, start page |
| **Skirmish** | The main mode: rounds against an enemy that evolves to beat you, including the fleet editing between them | |
| **Simulator** | The sandbox for scenarios and custom battles, and for testing designs and fleets (`#/simulator`) | Battle, viewer, battle page |
| **Ship editor** | Where designs are made (`#/ship`) | Ship designer, blueprint editor |
| **Fleet editor** | Where fleets are laid out (`#/fleet`) | Fleet designer |
| **Library** | The designs and fleets you have saved | |
| **Evolution** | Breeding designs and fleets in runs of generations | |
| **Effects** | How hits, beams, flames and leaks are drawn | |

## Things

| Term | What it is | Not |
| --- | --- | --- |
| **evasion** | A ship pushing sideways, one way and then another, while a gun is aimed at it, so the gun's lead is stale when its rounds arrive; drawn for the selected ship as the red **evading** arrow among the parts of what its pilot asks for | evasion point, evasion step, dodge, jink |
| **keeping clear** | A ship steering off others, and rocks, it would otherwise pass too close to or hit; drawn for the selected ship as an orange arrow among the parts of what its pilot asks for | avoidance, separation, dodge |
| **holding against gravity** | What a ship has to push to stay up against the wells' pull: the pull, less what the speed it means to have round each well already gives it, so none in an orbit and all of it climbing straight out or landing; drawn for the selected ship as a violet arrow among the parts of what its pilot asks for | gravity compensation |
| **everything else** | The part of what a selected ship's pilot asks for that is not drawn apart: where it means to fly, and any part the player has chosen not to show apart | pilot |
| **design** | What the ship editor makes, and what a fleet places copies of | blueprint |
| **ship** | One built from a design, in a fleet or a battle | |
| **scenario** | A battle set up in advance, picked from the Simulator's list; some have **variants**, picked from the list beside it | scene, preset |
| **custom battle** | One the player sets up in the Simulator, between fleets, with **Custom** | sandbox battle |
| **timeline** | The bar beside a battle's speed that winds it back or on, with what happened marked along it | scrubber, scrub bar |
| **clip** | A few seconds of a battle saved as a video | recording, replay |
| **close-up** | A window over the battle showing the selected ship, or what it is fighting, bigger than the view does, where the view shows it off screen or too small to make out | inset, zoom window, frame |
| **fleet** | Ships laid out together, each from a design | |
| **forward** | The way a fleet faces the enemy; labels the fleet editor's arrow from the middle of the formation | front, ahead, up |
| **launch** (a design or fleet) | Take it out of its editor to fly: into the Simulator, back to its fleet, or into the skirmish. Asked about first if it has warnings. A fighter leaving its pad is also launched | leave, export |
| **problem** | Something wrong with a design or fleet that stops it launching until it is fixed | error, fault |
| **warning**, **ignored** | Something about a design that lets it launch but flies badly or does nothing, asked about before it launches; ticked to ignore it, it is not given again until it gets worse | issue, alert, dismissed, muted |
| **line** | The skirmish enemy and every answer bred from it, named once a skirmish ("the Hesper line"); each of it is numbered, "Hesper III" bred from "Hesper II" | lineage, family, enemy v3 |
| **category** | What a design is grouped under; with its name, what it is known by. **Stock** is the game's alone: nothing saved goes there. **My ships** is where a player's goes with none of its own, and **Evolved** where an evolved design does | folder, group |
| **ship design file** | A design saved to a file (`.ship.json`) | blueprint file |
| **fleet file**, **skirmish file** | A fleet or a skirmish saved to a file | |
| **round** | One stage of a skirmish, fought again until won | |
| **Auto**, of the speed | The battle's speed picked for you: fast while the sides close, slowing as they come within reach, 1x while they fight in shot and once the battle has settled, and slow motion when the view is close in on a heavy round about to strike | auto speed, smart speed |
| **in the middle**, of a map | A lone major asteroid placed between the sides, which start clear of it: on the line between them at 1, grazing it at 0.5, off it towards 0 | centre rock |
| **upgrade card** | A change to a side's limits, picked from a hand | |
| **sound** | What a microphone on the picked ship's hull picks up: its own engines and guns, and whatever strikes it. Nothing carries through space, so nothing else is heard | audio, SFX |
| **Evolve my doctrine** | In a skirmish, breeding your fleet's doctrine and load-out against the enemy until a version wins the round, offered to use or not; unlocked with a hand of cards | tune, auto-tune |
| **load-out** | What a weapon is loaded with, which no ship need be rebuilt for: shells or solid shot, fuse, fragments, burst speed, a warhead's spread | loadout, ammunition settings |
| **unlock**, **unlock card** | In a skirmish, a module kind a side may build with, and the card that gives it one; offered only once the side has the modules it needs | research, tech |
| **Stock ships** | In a skirmish's setup, whether the fleet editor offers the game's own ships beside the player's; off unless ticked. One the player cannot field yet is **locked**, with why | ready-made ships, presets |
| **starting modules** | The module kinds a skirmish's player can build with before any unlock | starting tech |
| **cores a ship**, **most cores** | In a skirmish, the most cores any one ship may have: a limit like ships and spread, which _Distributed Computing_ raises | core limit |
| **reach**, of a core | How far a core controls, drawn round it as a dashed circle: an engine, gun or other working part outside every core's reach does nothing | range, control radius |
| **build time** | A side's limit on the time before the battle: its robots build its fleet in it, and its ships load and charge in what is left | build budget |
| **robots**, in a budget | How many build a side's fleet at once in its build time | builders, workers |
| **not ready in time** | A ship the build time leaves short of loaded or charged when the battle starts | unready |
| **main** guns, **secondary** guns | A ship's weapons it fights with, and the rest (point defence and the like): a weapon's *main* tick | main battery, primaries; secondaries is fine |
| **priority** | How soon a part gets its ship's fuel, metal and charge when there is not enough, and how soon it is mended: higher first | claim, tier |
| **turning gear** | The share of a turret given to the ring and drive that swing it, which reloading gives up | traverse gear, training gear |
| **warhead** | A part that fires by blowing itself apart: a tank whose fuel is its charge, burnt last, and whose casing flies out as fragments when an enemy comes within its fire range, across its **spread** | bomb, explosive, payload |
| **out of the fight** | A ship that can shoot with nothing, main guns or secondary, and so counts for nothing in deciding a battle: its **core is out**, its guns **wrecked**, or it is **out of ammunition** (no metal for a round's casing), **out of fuel** (none to fire its rounds: fuel is their propellant) or **out of charge** | disarmed, knocked out |
| **landing gear** | What lets a fighter's core bring it down onto a friend's pad to be refuelled, rearmed or mended. Without it on any core, a fighter is still built on a pad and launched from one, but never lands again, and its core is simpler to build | docking gear |
| **Arcs** | The view setting, in the editors and the Simulator (A, or Ctrl+A in a battle), that draws each ship's guns: **off**, **where guns point** or **where guns fire**, and in a battle **where enemy guns reach**; while on in an editor, a key beside its button names the colours | |
| **where guns point** | Each gun's arc: a grey fan round it over every bearing its mount can turn it to (its **firing arc**), red-orange where it **may not fire** because its own ship is in the way | firing (as a setting), masked |
| **where guns fire** | Where guns point, and with it a wedge from each gun, weapon engine and warhead out to its reach where it will fire (yellow when it **will fire**, grey **not yet**, red where it **would hit itself**), the orange band of ranges the ship's doctrine **closes to**, and dashed teal lines on the **bearings it fights on**, where it turns its target to | trigger, trigger arcs, attack bearings |
| **armour** | A ship's structure, as what the skirmish says its enemy changed, and the run's **changed** column, speak of it: how much it carries, and whether it moved towards the bow or the stern | plating, hull |
| **changed**, in a run | What was done to a design's parent to make it, a short phrase a change: a module named by its kind and the shared part it is in ("an engine in Side moved", "a hull gun moved onto a tank"), a doctrine number by the doctrine panel's label and which way it went ("size wanted lowered"), in a fleet after its design's name. The full detail is its tooltip | edits, mutations, diff |
| **a match where nothing happened** | What the Evolution score chart measures from, 0 on every line: nobody hurt, nothing taken and no ground gained. **Hull lost** and **function lost** are hull and function kept counted from there, drawn below 0 | baseline, untouched score |

## How to write them

- **A place's name is a proper noun:** "Test in Simulator", "Back to Skirmish", "Open the Library". A skirmish as
  one game of the mode is an ordinary noun: "New skirmish", "Start a skirmish".
- **The editors are described, not named,** so they stay lower case in a sentence ("in the fleet editor") and
  take sentence case only where a label starts with them ("Fleet editor" in the main menu).
- **Ships are automated, with nobody aboard,** unless something says otherwise (DESIGN.md §2). A ship is flown by
  its core and worked on by its robots, so never write crew, crewed, manned or anyone aboard, on screen or in the
  docs, and don't name code after them either. "Pilot" means the core's flying logic, not a person.
- **A button that goes somewhere says where:** "Test in Simulator", "Back to fleet", "Back to Skirmish", and
  "Up to" the ship whose pad or slipway builds the design being edited.

A new place or thing gets a row here before it gets a label, so the next screen calls it the same.
