// Vorlagen aus dem AL Data Explorer (E4gle, 2026-11-06), bereinigt: Duplikat entfernt, Priest-classKey korrigiert.
// Presets sind schreibgeschuetzt; jede Anpassung entsteht als Kopie (source: "user").
import type { GearPlan } from "./types.ts";

export const PRESET_VERSION = 1;

const raw = {
 "Mage_Beginner": {
  "classKey": "mage",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "helmet",
    "level": 6
   },
   "chest": {
    "name": "coat",
    "level": 6
   },
   "pants": {
    "name": "pants",
    "level": 6
   },
   "shoes": {
    "name": "shoes",
    "level": 6
   },
   "gloves": {
    "name": "gloves",
    "level": 6
   },
   "ring1": {
    "name": "intring",
    "level": 2
   },
   "ring2": {
    "name": "intring",
    "level": 2
   },
   "belt": {
    "name": "intbelt",
    "level": 1
   },
   "earring1": {
    "name": "intearring",
    "level": 1
   },
   "earring2": {
    "name": "intearring",
    "level": 1
   },
   "amulet": {
    "name": "intamulet",
    "level": 2
   },
   "cape": {
    "name": "cape",
    "level": 4
   },
   "orb": {
    "name": "cave_loaded_die",
    "level": 0
   },
   "mainhand": {
    "name": "firestaff",
    "level": 5
   },
   "offhand": {
    "name": "wbook0",
    "level": 2
   }
  }
 },
 "Priest_Beginner": {
  "classKey": "priest",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "wcap",
    "level": 5
   },
   "chest": {
    "name": "wattire",
    "level": 5
   },
   "pants": {
    "name": "wbreeches",
    "level": 5
   },
   "shoes": {
    "name": "wshoes",
    "level": 5
   },
   "gloves": {
    "name": "wgloves",
    "level": 5
   },
   "ring1": {
    "name": "intring",
    "level": 2
   },
   "ring2": {
    "name": "intring",
    "level": 2
   },
   "belt": {
    "name": "intbelt",
    "level": 1
   },
   "earring1": {
    "name": "intearring",
    "level": 1
   },
   "earring2": {
    "name": "intearring",
    "level": 1
   },
   "amulet": {
    "name": "intamulet",
    "level": 2
   },
   "cape": {
    "name": "cape",
    "level": 4
   },
   "orb": {
    "name": "rabbitsfoot",
    "level": 0
   },
   "mainhand": {
    "name": "firestaff",
    "level": 5
   },
   "offhand": {
    "name": "wbook0",
    "level": 2
   }
  }
 },
 "Ranger_Beginner": {
  "classKey": "ranger",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "helmet",
    "level": 6
   },
   "chest": {
    "name": "coat",
    "level": 6
   },
   "pants": {
    "name": "pants",
    "level": 6
   },
   "shoes": {
    "name": "shoes",
    "level": 6
   },
   "gloves": {
    "name": "gloves",
    "level": 6
   },
   "ring1": {
    "name": "dexring",
    "level": 2
   },
   "ring2": {
    "name": "dexring",
    "level": 2
   },
   "belt": {
    "name": "dexbelt",
    "level": 1
   },
   "earring1": {
    "name": "dexearring",
    "level": 1
   },
   "earring2": {
    "name": "dexearring",
    "level": 1
   },
   "amulet": {
    "name": "dexamulet",
    "level": 2
   },
   "cape": {
    "name": "cape",
    "level": 4
   },
   "orb": {
    "name": "cave_loaded_die",
    "level": 0
   },
   "mainhand": {
    "name": "firebow",
    "level": 5
   },
   "offhand": {
    "name": "quiver",
    "level": 5
   }
  }
 },
 "Rogue_Beginner": {
  "classKey": "rogue",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "helmet",
    "level": 6
   },
   "chest": {
    "name": "coat",
    "level": 6
   },
   "pants": {
    "name": "pants",
    "level": 6
   },
   "shoes": {
    "name": "shoes",
    "level": 6
   },
   "gloves": {
    "name": "gloves",
    "level": 6
   },
   "ring1": {
    "name": "dexring",
    "level": 2
   },
   "ring2": {
    "name": "dexring",
    "level": 2
   },
   "belt": {
    "name": "dexbelt",
    "level": 1
   },
   "earring1": {
    "name": "dexearring",
    "level": 1
   },
   "earring2": {
    "name": "dexearring",
    "level": 1
   },
   "amulet": {
    "name": "dexamulet",
    "level": 2
   },
   "cape": {
    "name": "cape",
    "level": 4
   },
   "orb": {
    "name": "cave_loaded_die",
    "level": 0
   },
   "mainhand": {
    "name": "cclaw",
    "level": 6
   },
   "offhand": {
    "name": "cclaw",
    "level": 6
   }
  }
 },
 "Warrior_Beginner": {
  "classKey": "warrior",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "helmet",
    "level": 6
   },
   "chest": {
    "name": "coat",
    "level": 6
   },
   "pants": {
    "name": "pants",
    "level": 6
   },
   "shoes": {
    "name": "shoes",
    "level": 6
   },
   "gloves": {
    "name": "gloves",
    "level": 6
   },
   "ring1": {
    "name": "strring",
    "level": 2
   },
   "ring2": {
    "name": "strring",
    "level": 2
   },
   "belt": {
    "name": "strbelt",
    "level": 1
   },
   "earring1": {
    "name": "strearring",
    "level": 1
   },
   "earring2": {
    "name": "strearring",
    "level": 1
   },
   "amulet": {
    "name": "stramulet",
    "level": 2
   },
   "cape": {
    "name": "cape",
    "level": 4
   },
   "orb": {
    "name": "cave_loaded_die",
    "level": 0
   },
   "mainhand": {
    "name": "fireblade",
    "level": 5
   },
   "offhand": {
    "name": "fireblade",
    "level": 5
   }
  }
 },
 "Rogue_MidGame": {
  "classKey": "rogue",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "fury",
    "level": 4,
    "stat_type": "dex"
   },
   "chest": {
    "name": "coat",
    "level": 9,
    "stat_type": "dex"
   },
   "pants": {
    "name": "pants",
    "level": 9,
    "stat_type": "dex"
   },
   "shoes": {
    "name": "wingedboots",
    "level": 9,
    "stat_type": "dex"
   },
   "gloves": {
    "name": "supermittens",
    "level": 5,
    "stat_type": "dex"
   },
   "ring1": {
    "name": "suckerpunch",
    "level": 1
   },
   "ring2": {
    "name": "suckerpunch",
    "level": 1
   },
   "belt": {
    "name": "knifebelt",
    "level": 0
   },
   "earring1": {
    "name": "dexearring",
    "level": 4
   },
   "earring2": {
    "name": "dexearring",
    "level": 4
   },
   "amulet": {
    "name": "gloampendant",
    "level": 2
   },
   "cape": {
    "name": "ecape",
    "level": 7
   },
   "orb": {
    "name": "cave_loaded_die",
    "level": 2
   },
   "mainhand": {
    "name": "daggerofthedead",
    "level": 9
   },
   "offhand": {
    "name": "daggerofthedead",
    "level": 9
   }
  }
 },
 "Ranger_MidGame": {
  "classKey": "ranger",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "fury",
    "level": 4
   },
   "chest": {
    "name": "coat",
    "level": 9
   },
   "pants": {
    "name": "pants",
    "level": 9
   },
   "shoes": {
    "name": "wingedboots",
    "level": 9
   },
   "gloves": {
    "name": "supermittens",
    "level": 5
   },
   "ring1": {
    "name": "suckerpunch",
    "level": 1
   },
   "ring2": {
    "name": "suckerpunch",
    "level": 1
   },
   "belt": {
    "name": "dexbelt",
    "level": 4
   },
   "earring1": {
    "name": "dexearring",
    "level": 4
   },
   "earring2": {
    "name": "dexearring",
    "level": 4
   },
   "amulet": {
    "name": "dexamulet",
    "level": 4
   },
   "cape": {
    "name": "ecape",
    "level": 7
   },
   "orb": {
    "name": "cave_loaded_die",
    "level": 2
   },
   "mainhand": {
    "name": "firebow",
    "level": 9
   },
   "offhand": {
    "name": "t2quiver",
    "level": 7
   }
  }
 },
 "Priest_MidGame": {
  "classKey": "priest",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "hhelmet",
    "level": 6
   },
   "chest": {
    "name": "harmor",
    "level": 6
   },
   "pants": {
    "name": "starkillers",
    "level": 5
   },
   "shoes": {
    "name": "wingedboots",
    "level": 8
   },
   "gloves": {
    "name": "supermittens",
    "level": 5
   },
   "ring1": {
    "name": "cring",
    "level": 3
   },
   "ring2": {
    "name": "cring",
    "level": 3
   },
   "belt": {
    "name": "intbelt",
    "level": 4
   },
   "earring1": {
    "name": "cearring",
    "level": 3
   },
   "earring2": {
    "name": "cearring",
    "level": 3
   },
   "amulet": {
    "name": "intamulet",
    "level": 4
   },
   "cape": {
    "name": "cape",
    "level": 4
   },
   "orb": {
    "name": "rabbitsfoot",
    "level": 2
   },
   "mainhand": {
    "name": "lmace",
    "level": 6
   },
   "offhand": {
    "name": "mshield",
    "level": 6
   }
  }
 },
 "Mage_MidGame": {
  "classKey": "mage",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "mmhat",
    "level": 7
   },
   "chest": {
    "name": "coat",
    "level": 9
   },
   "pants": {
    "name": "starkillers",
    "level": 5
   },
   "shoes": {
    "name": "wingedboots",
    "level": 9
   },
   "gloves": {
    "name": "supermittens",
    "level": 5
   },
   "ring1": {
    "name": "cring",
    "level": 3
   },
   "ring2": {
    "name": "cring",
    "level": 3
   },
   "belt": {
    "name": "intbelt",
    "level": 4
   },
   "earring1": {
    "name": "moonshardearring",
    "level": 2
   },
   "earring2": {
    "name": "moonshardearring",
    "level": 2
   },
   "amulet": {
    "name": "intamulet",
    "level": 4
   },
   "cape": {
    "name": "ecape",
    "level": 7
   },
   "orb": {
    "name": "cave_loaded_die",
    "level": 2
   },
   "mainhand": {
    "name": "firestaff",
    "level": 5
   },
   "offhand": {
    "name": "wbook0",
    "level": 4
   }
  }
 },
 "Warrior_MidGame": {
  "classKey": "warrior",
  "level": 1,
  "gear": {
   "helmet": {
    "name": "fury",
    "level": 4
   },
   "chest": {
    "name": "coat",
    "level": 9
   },
   "pants": {
    "name": "pants",
    "level": 9
   },
   "shoes": {
    "name": "wingedboots",
    "level": 8
   },
   "gloves": {
    "name": "supermittens",
    "level": 5
   },
   "ring1": {
    "name": "suckerpunch",
    "level": 1
   },
   "ring2": {
    "name": "suckerpunch",
    "level": 1
   },
   "belt": {
    "name": "strbelt",
    "level": 1
   },
   "earring1": {
    "name": "strearring",
    "level": 4
   },
   "earring2": {
    "name": "strearring",
    "level": 4
   },
   "amulet": {
    "name": "stramulet",
    "level": 4
   },
   "cape": {
    "name": "ecape",
    "level": 7
   },
   "orb": {
    "name": "cave_loaded_die",
    "level": 2
   },
   "mainhand": {
    "name": "fireblade",
    "level": 9
   },
   "offhand": {
    "name": "fireblade",
    "level": 9
   }
  }
 }
} as const;

export const PRESETS: GearPlan[] = Object.entries(raw).map(([key, value]) => ({
  id: "preset:" + key,
  name: key.replace(/_/g, " "),
  source: "preset",
  presetId: key,
  presetVersion: PRESET_VERSION,
  classKey: value.classKey,
  level: value.level,
  gear: JSON.parse(JSON.stringify(value.gear)),
}));
