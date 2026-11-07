import type { Role } from "../roles/types.ts";
export const role: Partial<Role> = { name: "paladin", combat: true,
  beforeTarget: () => sharedRoutine.skillSupport?.() ?? Promise.resolve(false),
  beforeAttack: target => sharedRoutine.skillOffense?.(target) ?? Promise.resolve(false),
  usePotion: () => sharedRoutine.useRecoveryPotion({ hpBelow: 0.6, mpBelow: 0.3, priority: "hp" }),
};
