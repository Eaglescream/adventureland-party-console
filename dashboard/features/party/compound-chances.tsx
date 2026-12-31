"use client";
import { useState } from "react";
import { Dices } from "lucide-react";
import { ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from "@/components/ui/context-menu";
import { UpgradePreviewPanel } from "./upgrade-preview-panel";
import { useUpgradeOfferings } from "./upgrade-offering-controls";
import type { Item } from "./item";

const menuColors = "border-slate-300 !bg-white !text-black [&_[role=menuitem]]:!text-black [&_[role=menuitem]]:focus:!bg-slate-100 [&_[role=menuitem]]:data-highlighted:!bg-slate-100 [&_[role=menuitem][data-disabled]]:!text-slate-400";

/** Rechtsklick-Eintrag "Compound chances": braucht drei gleiche, nicht gesperrte Teile im Beutel des Haendlers. */
export function CompoundChances({ item, slot, copies }: { item: Item; slot: number; copies: number[] }) {
  const controls = useUpgradeOfferings();
  const [open, setOpen] = useState(false);
  const slots = [slot, ...copies].slice(0, 3);
  const ready = slots.length === 3;
  return (
    <ContextMenuSub open={open} onOpenChange={setOpen}>
      <ContextMenuSubTrigger className="!bg-white !text-black focus:!bg-slate-100 data-open:!bg-slate-100">
        <Dices className="mr-2 h-4 w-4" />
        Compound chances
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className={menuColors + " max-w-[calc(100vw-1rem)]"}>
        {ready
          ? open && <UpgradePreviewPanel key={JSON.stringify([item, slots, controls?.executor])} item={item} source={{ slot }} slots={slots} />
          : <p className="w-64 p-3 text-xs text-black">Needs three identical, unlocked items in the merchant inventory ({slots.length} found).</p>}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}
