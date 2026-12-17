# Crafting chains: Loaded Die and its materials (researched 2026-12-17)

Source: Adventure Land `G` data (data.js), checked against the planner output. Rates are base drop chances per kill before Luck.

## Loaded Die (`cave_loaded_die`, orb, compound grades 0/0/6/7)
Four ways to get one:
1. **Craft** (NPC craft, 16,000 gold): 10x Cave Amber + 8x Seashell + 2x Reef Glass.
2. **Cave shop** (Cave of Many Dreams): 10,000 cave gold per die. Cave gold only comes from the daily run; `gold_limit` is 60,000 per day, so at most 6 dice per day by this route (needs luck with the drops).
3. **Chest `cave_finish`**: 5 of ~120 weight units, pure luck.
4. **Market** (rare, not planned).

## Cave Amber (`cave_amber`, material, event-exclusive)
- Only from the daily Cave of Many Dreams run. Cap `amber_limit` = **36 per day**, so at most 3 crafted dice per day (3.6 by arithmetic).
- Sources inside the cave: 8 % from every cave monster (bat, rat, crab, guard, wolf, spider, scorpion, snake), 100 % from Broodmother; chests `cave_parcel` (1-2), `cave_rescue` (2-3), `cave_boss` (3), `cave_finish` (5), `cave_farm` (1-2).
- Other uses (all competing for the same 36/day): Locktooth 6, Counterweight 8, Mothstep Boots 6, Tunnel Axe 8, Deepvein Axe 200, Amberweave Coat 300.

## Seashell (`seashell`, quest item)
Frog 16 %, Squigtoad 5 %, Crab X 2 %, Squig 1.2 %, Crab 0.5 %, Tortoise 0.1 %. Best: **Frog** (about 6 kills per shell, 50 kills per die).

## Reef Glass (`reefglass`, material)
Crab X 4 %, Tortoise 1 %, Crab 0.4 %. Best: **Crab X** (25 kills per glass, 50 kills per die).

## What the plans need (planner, 2026-12-17)
EagleRogue orb +2 needs about 18 dice, EagleMage orb +3 about 175 dice (compound with failures). At 10 Amber per crafted die that is roughly 43 days of full daily amber, plus the shop and chest luck. Practical options: a lower orb target (+2 for everyone), or accept slow progress and let the daily run feed it.

The planner shows the amber route as "Cave of Many Dreams (daily run), at most 36 Amber per day - need N pieces = D days" and keeps the part as `manual` (no monster to farm).
