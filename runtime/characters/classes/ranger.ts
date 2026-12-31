import type { Role } from "../roles/types.ts";
export const role: Partial<Role> = { name: "ranger", combat: true,
  beforeAttack: target => sharedRoutine.skillOffense?.(target) ?? Promise.resolve(false),
  // Ranger hatten keinen Trank-Haken und liefen deshalb in die Standardrolle, die immer false liefert:
  // volle 999er Stapel blieben unberuehrt. Erst unter 60 % HP trinken, MP erst unter 25 %.
  usePotion: () => sharedRoutine.useRecoveryPotion({ hpBelow: 0.6, mpBelow: 0.25, priority: "hp" }),
};
