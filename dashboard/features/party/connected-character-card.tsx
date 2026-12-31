'use client';
import { CharacterSessionControls } from './character-session-controls';
import type { RankedMonster } from "@/lib/xp-rank";
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroupItem } from '@/components/ui/radio-group';
import { EventSelectionControl } from './event-selection-control';
import { Coins } from 'lucide-react';
import { abbreviatedGold } from './abbreviated-gold';
import { ActiveStatuses } from './active-statuses';
import { CharacterMapSection } from './character-map-section';
import { MonsterDetailsDialog } from './monster-details-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { FarmingModeControl } from './farming-mode-control';
import { farmingContext } from './farming-context';
import { GoldTargetControl } from './gold-target-control';
import { MerchantCardControls } from './merchant-card-controls';
import { Meter } from './meter';
import { MonsterFocusPicker } from './monster-focus-picker';
import { rankMonsters, type PartyMember } from '@/lib/xp-rank';
import { RestockControls } from './restock-controls';
import { CharacterStatsTrigger } from './character-stats-trigger';
import type { CharacterCardModel, InventoryModel } from './character-card-model';
import { XpMeter } from './xp-meter';
import { MonsterRouteButton } from './monster-route-button';

import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { committedLiveRecord } from './live-metrics';
import { useCharacterData } from './dashboard-live';
import { ConnectedInventory } from './connected-inventory';
import { ConnectedCombatLog } from './connected-combat-log';
import { emptyArray, emptyRecord } from './empty-values';
import type { Char } from './char';
import type { PassivePatch } from './passive-hunting-menu';
import type { PartyState } from './party-state';
import type { FarmingPolicy } from './farming-policy';
import type { MerchantCatalogItem } from './merchant-catalog-item';
import { audited } from './field-read-audit';

export const ConnectedCharacterCard = memo(function ConnectedCharacterCard({
  name,
  model,
  inventoryModel,
}: {
  name: string;
  model: CharacterCardModel;
  inventoryModel: InventoryModel;
}) {
  const diagnostics = useCharacterData(name, 'diagnostics');
  const vitals = useCharacterData(name, 'vitals');
  useEffect(() => {
    committedLiveRecord(name);
  }, [name, vitals]);
  const baseCharacter = model.state.characters[name];
  const char = useMemo(() => audited('merged', {
    ...baseCharacter,
    ...diagnostics,
    ...vitals,
  } as Char), [baseCharacter, diagnostics, vitals]);
  const presence = useCharacterData(name, 'presence');
  const {
    state,
    formation,
    logout,
    monsters,
    post,
    setFarmingPolicy,
    setSelectedCondition,
    command,
    bankParty,
    clearMerchantWork,
    setForceStand,
    cancelMerchantJob,
    setRoutinesOpen,
    gather,
    refresh,
    setCommerceMode,
    setDonationOpen,
    setGiveawayRealm,
    setGiveawayMerchant,
    setGiveawayOpen,
    findMonsterFor,
    selectedFocus,
    setFocus,
    saveRestock,
    setAnniversaryOpen,
    setSelectedBestiaryMonster,
    setActionError,
    setMonsterNavigateTarget,
    setSelected,
    monsterAchievements,
    thresholdError,
    itemCollectionThresholdError,
    clearCollectionErrors,
    threshold,
    editThreshold,
    save,
    itemCollectionThreshold,
    editItemCollectionThreshold,
    saveItemCollectionThreshold,
    farmingSettingsCharacter,
    setFarmingSettingsCharacter,
  } = model;
  const onFarmingSettingsOpenChange = useCallback((open: boolean) => {
    setFarmingSettingsCharacter(current => open ? name : current === name ? null : current);
  }, [name, setFarmingSettingsCharacter]);
  // MonsterFocusPicker is memoized, but formation={state} would hand it the
  // whole (frequently-changing) state object even though routing only needs
  // leader/followers; narrowing it lets unrelated state churn skip a re-render.
  const routingFormation = useMemo(
    () => ({ leader: state.leader, followers: state.followers }),
    [state.leader, state.followers],
  );
  const monsterFocusSelected = state.monsterFocusByCharacter?.[name] || selectedFocus;
  const monsterFocusPriorities = state.monsterPrioritiesByCharacter?.[name] || emptyRecord<number>();
  const renderMonsterRouteButton = useCallback(
    (focus: string[]) => (
      <MonsterRouteButton formation={routingFormation} character={name} onRoute={() => findMonsterFor(name, focus)} />
    ),
    [routingFormation, name, findMonsterFor],
  );
  // Beste XP/h-Ziele aus den Live-Werten der EIGENEN Gruppe dieses Charakters (gameParty), nicht aus allen Chars des Kontos:
  // sonst rechnet die Liste fremde/idle Alts mit und die Werte stehen still. Merchant/ohne Werte zaehlt nicht.
  const xpFighters = useMemo(() => {
    const chars = (state.characters || {}) as Record<string, Partial<Char>>;
    const snaps = ((state as { characterSnapshots?: Record<string, Partial<Char>> }).characterSnapshots) || {};
    const own = (chars[name] as { gameParty?: string[] } | undefined)?.gameParty;
    const roster = own && own.length ? own : [...new Set([...Object.keys(chars), ...Object.keys(snaps)])];
    const party: PartyMember[] = [];
    for (const who of roster) {
      const c = { ...snaps[who], ...chars[who] } as Partial<Char>;
      if (!c || c.ctype === 'merchant') continue;
      const attack = c.attack, frequency = c.frequency, maxHp = (c as { max_hp?: number }).max_hp;
      if (!attack || !frequency || !maxHp) continue;
      party.push({ name: who, ctype: c.ctype || 'warrior', level: c.level || 1, attack, frequency, maxHp, armor: c.armor || 0, resistance: c.resistance || 0 });
    }
    return party;
  }, [state.characters, (state as { characterSnapshots?: unknown }).characterSnapshots, name]);
  const xpInfo = `party ${xpFighters.length}, catalog ${state.bestiaryCatalog?.length ?? 'none'}`;
  // Messwerte und letzte Entscheidung des Reglers (/eagle/xp-auto), damit die Liste zeigt, was wirklich benutzt wird.
  const [xpAuto, setXpAuto] = useState<{ measured?: Record<string, number>; recent?: { t: string; evt: string; to?: string; id?: string; why?: string }[] } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try { const r = await fetch("/eagle/xp-auto"); if (r.ok && alive) setXpAuto(await r.json()); } catch { /* Regler nicht erreichbar */ }
    };
    void load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  const xpSuggestions = useMemo(() => {
    if (!state.bestiaryCatalog) return [];
    // Vorrang hat die Rechnung des XP-Reglers (xp-spot): sie kennt die echte Gruppe, die Messwerte und die
    // ortsbezogene Konkurrenz. Die Modelrechnung unten bleibt nur Rueckfall, solange keine Liste vorliegt.
    const computed = (xpAuto as { ranking?: { list?: unknown[] } } | null)?.ranking?.list;
    if (Array.isArray(computed) && computed.length) {
      return (computed as { id: string; name: string; map: string; mapName?: string; score?: number; model?: number; measured?: number | null; verdict: string; comp?: number }[])
        .map(r => ({
          id: r.id, name: r.name, map: r.map, mapName: r.mapName,
          spawns: 0, killsPerMin: 0, ttk: 0, danger: 0, notes: [] as string[], verdict: r.verdict as "ok" | "risky" | "too-hard",
          xpPerHour: (r.model ?? 0) * 1e6,
          score: (r.score ?? r.model ?? 0) * 1e6,
          measuredXp: r.measured == null ? null : r.measured * 1e6,
          competition: r.comp,
        })) as unknown as RankedMonster[];
    }
    // Monster mit Schadensrueckstoss brauchen Reichweite >= 75, sonst blockiert die Konsole den Angriff.
    const chars = (state.characters || {}) as Record<string, { range?: number; farmCompetition?: { monsters?: Record<string, number> } }>;
    const minRange = xpFighters.reduce((lo, f) => Math.min(lo, chars[f.name]?.range ?? 0), Infinity);
    const allowed = state.bestiaryCatalog.filter(
      m => !(Number((m as { definition?: { dreturn?: number } }).definition?.dreturn || 0) > 0 && minRange < 75),
    );
    // Gruppenkennung wie im Regler: Klassen + Levelstufe (5er-Bloecke). Nur gleiche Gruppen werden uebertragen.
    const sig = xpFighters.length
      ? `${xpFighters.map(f => f.ctype).sort().join("+")}@${Math.round(xpFighters.reduce((a, f) => a + f.level, 0) / xpFighters.length / 5) * 5}`
      : "";
    const comp = chars[name]?.farmCompetition?.monsters || {};
    const players = Number((chars[name]?.farmCompetition as { players?: unknown[] } | undefined)?.players?.length || 0);
    return rankMonsters(allowed, xpFighters, 8)
      .map((r) => {
        const measured = sig ? xpAuto?.measured?.[`${sig}|${r.id}`] : undefined;
        const mobs = comp[r.id];
        const competition = mobs === undefined ? 1 : Math.max(0.2, Math.min(1, 1 - (players * 0.5) / Math.max(1, Number(mobs))));
        const base = measured !== undefined ? measured * 1e6 : r.xpPerHour;
        return { ...r, measuredXp: measured !== undefined ? measured * 1e6 : null, competition, score: base * competition };
      })
      .sort((a, b) => (b.score ?? b.xpPerHour) - (a.score ?? a.xpPerHour));
  }, [state.bestiaryCatalog, xpFighters, xpAuto, name]);
  const onUseSuggestion = useCallback(async (id: string) => { await setFocus(name, [id]); await findMonsterFor(name, [id]); }, [setFocus, findMonsterFor, name]);
  const onMonsterFocusChange = useCallback((focus: string[]) => setFocus(name, focus), [setFocus, name]);
  const onMonsterPriorityChange = useCallback(
    (priorities: Record<string, number>) => setFocus(name, monsterFocusSelected, priorities),
    [setFocus, name, monsterFocusSelected],
  );
  const onSelectCondition = useCallback(
    (condition: import('./condition').Condition) => setSelectedCondition({ character: name, condition }),
    [setSelectedCondition, name],
  );
  const onAnniversary = useCallback(() => setAnniversaryOpen(true), [setAnniversaryOpen]);
  const onEventSelectionChange = useCallback(
    (eventSelections: string[]) => formation({ character: name, eventSelections }),
    [formation, name],
  );
  const onEventLimitsChange = useCallback(
    (event: string, limits: import('@/lib/event-policy').EventLimits) => formation({ character: name, eventLimits: { event, limits } }),
    [formation, name],
  );
  const onEventPriorityChange = useCallback(
    (eventPriorities: string[]) => formation({ character: name, eventPriorities }),
    [formation, name],
  );
  const onFollowChange = useCallback(
    (checked: boolean) => formation({ character: name, follow: !!checked }),
    [formation, name],
  );
  const onGoldTargetSave = useCallback(
    (amount: number) => command(name, 'gold-target', undefined, { amount }),
    [command, name],
  );
  const onGoldTargetBank = useCallback(async () => { await command(name, 'bank'); }, [command, name]);
  const eventState = useMemo(
    () => ({
      leader: state.leader,
      merchantCharacter: state.merchantCharacter,
      followers: state.followers,
      eventsByCharacter: state.eventsByCharacter,
      eventAttendance: state.eventAttendance,
      eventLimitsByCharacter: state.eventLimitsByCharacter,
      eventPrioritiesByCharacter: state.eventPrioritiesByCharacter,
      eventSelectionsByCharacter: state.eventSelectionsByCharacter,
      eventSchedules: state.eventSchedules,
    }),
    [state.leader, state.merchantCharacter, state.followers, state.eventsByCharacter,
      state.eventSelectionsByCharacter, state.eventPrioritiesByCharacter, state.eventLimitsByCharacter, state.eventAttendance, state.eventSchedules],
  );
  const onRadiusSave = useCallback(
    (radius: number) => setFocus(name, monsterFocusSelected, monsterFocusPriorities, radius),
    [setFocus, name, monsterFocusSelected, monsterFocusPriorities],
  );
  const onRareChange = useCallback(
    async (settings: PassivePatch) => { await post('/rare-hunting', settings); },
    [post],
  );
  const onHuntSettingsSave = useCallback(
    async (patch: Partial<NonNullable<PartyState["huntSettings"]>>) => {
      await post("/hunt-settings", { ...patch, character: name });
    },
    [post, name],
  );
  const restockControls = useMemo(
    () => <RestockControls character={name} value={state.restockPolicies?.[name]} onSave={saveRestock}/>,
    [name, state.restockPolicies?.[name], saveRestock],
  );
  const merchantCatalogAllItems = useMemo(
    () => state.merchantCatalog?.allItems || emptyArray<MerchantCatalogItem>(),
    [state.merchantCatalog],
  );
  const renderMonsterDetails = useCallback(
    (id: string, close: () => void): ReactNode => {
      const monster = state.bestiaryCatalog?.find(entry => entry.id === id);
      if (!monster) return <Dialog open onOpenChange={open => { if (!open) close(); }}>
        <DialogContent className="border-emerald-700 bg-[#081713] text-emerald-50">
          <DialogHeader><DialogTitle>Monster details</DialogTitle><DialogDescription className="text-emerald-100">Details are not available for {id} yet.</DialogDescription></DialogHeader>
        </DialogContent>
      </Dialog>;
      return <MonsterDetailsDialog monster={monster} catalog={merchantCatalogAllItems}
        monsters={state.bestiaryCatalog || []} skills={state.skillCatalog || []}
        achievement={monsterAchievements[id] || null}
        onOpenChange={open => { if (!open) close(); }}
        onNavigate={setMonsterNavigateTarget}
        onInspectDrop={(itemId, monsterName) => {
          const item = state.merchantCatalog?.allItems?.find(entry => entry.id === itemId);
          if (item) { close(); setSelected({ character: `Dropped by ${monsterName}`, entry: { slot: -1, item: { name: itemId }, meta: item.meta } }); }
        }} />;
    },
    [state.bestiaryCatalog, merchantCatalogAllItems, monsterAchievements, setMonsterNavigateTarget,
      state.merchantCatalog, state.skillCatalog, setSelected],
  );
  const onInspectMonster = useCallback(
    (id: string) => {
      const monster = state.bestiaryCatalog?.find(entry => entry.id === id);
      if (monster) setSelectedBestiaryMonster(monster);
      else setActionError(`Monster details are not available for ${id} yet.`);
    },
    [state.bestiaryCatalog, setSelectedBestiaryMonster, setActionError],
  );
  const onClearBlacklist = useCallback(
    async (monsterId?: string) => {
      await post(
        '/hunt-blacklist',
        monsterId
          ? { action: 'remove', monsterId, character: name }
          : { action: 'clear', character: name },
      );
    },
    [post, name],
  );
  const onAddBlacklist = useCallback(async (monsterId: string) => {
    await post('/hunt-blacklist', {action:'add',monsterId,character:name});
  }, [post,name]);
  const onSelectFarmingPolicy = useCallback(
    (mode: FarmingPolicy) => void setFarmingPolicy(mode, name),
    [setFarmingPolicy, name],
  );
  const collectionSettings = useMemo(
    () => ({
      thresholdError, itemCollectionThresholdError, onClearErrors: clearCollectionErrors,
      threshold, onThresholdChange: editThreshold, onThresholdSave: save,
      itemCollectionThreshold, onItemCollectionThresholdChange: editItemCollectionThreshold,
      onItemCollectionThresholdSave: saveItemCollectionThreshold,
    }),
    [thresholdError, itemCollectionThresholdError, clearCollectionErrors, threshold, editThreshold,
      save, itemCollectionThreshold, editItemCollectionThreshold, saveItemCollectionThreshold],
  );
  const onRoutines = useCallback(() => setRoutinesOpen(true), [setRoutinesOpen]);
  const onBuy = useCallback(() => { void refresh(true); setCommerceMode('buy'); }, [refresh, setCommerceMode]);
  const onCraft = useCallback(() => { void refresh(true); setCommerceMode('craft'); }, [refresh, setCommerceMode]);
  const onExchange = useCallback(() => { void refresh(true); setCommerceMode('exchange'); }, [refresh, setCommerceMode]);
  const onDonate = useCallback(() => setDonationOpen(true), [setDonationOpen]);
  const onGiveaway = useCallback(() => {
    const current = state.merchantCharacter && state.characters[state.merchantCharacter]?.server;
    setGiveawayRealm(current ? `SR_${current}` : state.giveawayRealms?.[0]?.key || '');
    setGiveawayMerchant('');
    setGiveawayOpen(true);
  }, [state.merchantCharacter, state.characters, state.giveawayRealms, setGiveawayRealm, setGiveawayMerchant, setGiveawayOpen]);
  if (!vitals || !diagnostics)
    return (
      <article className="rounded border border-emerald-800 bg-[#0b1916] p-5 text-emerald-100">
        {name}: awaiting status
      </article>
    );
  const farming = farmingContext(state, name);
  const online = !!presence?.seenAt;
  const slot = state.activeSlots?.find((entry) => entry.character === name);
  return (
    <article
      key={char.name}
      className="relative isolate min-w-0 self-start overflow-hidden rounded-lg border border-emerald-900/80 bg-[#0b1916] shadow-2xl shadow-black/20"
    >
      <div className="border-b border-emerald-900/70 p-5">
        <div className="flex items-start">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <CharacterStatsTrigger character={char} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${online ? 'bg-emerald-400' : 'bg-zinc-600'}`}
                />
                <h2
                  className="min-w-0 flex-1 truncate text-xl font-semibold"
                  title={char.name}
                >
                  {char.name}
                </h2>
                <CharacterSessionControls
                  name={char.name}
                  slot={slot}
                  pending={
                    !!state.steamSwitch?.phase &&
                    state.steamSwitch.phase !== 'complete'
                  }
                  onLogout={logout}
                  onHeadless={model.moveSteamToHeadless}
                  onSteam={model.joinOrPromoteSteam}
                  primaryCharacter={state.activeSlots?.find(entry => entry.primary)?.character || null}
                />
              </div>
              <p className="mt-1 font-mono text-xs uppercase text-emerald-200/55">
                Lv {char.level} {char.ctype} {char.primaryStat || ''} ·{' '}
                {char.server || 'realm unknown'}
                <span className="normal-case">
                  {' '}
                  ·{' '}
                  {online &&
                  typeof char.ping === 'number' &&
                  Number.isFinite(char.ping) &&
                  char.ping >= 0
                    ? `${Math.round(char.ping)}ms`
                    : '—ms'}
                </span>
              </p>
              <XpMeter value={char.xp || 0} max={char.max_xp || 0} />
              {char.banking ? (
                <span className="rounded bg-amber-300/10 px-2 py-1 font-mono text-xs text-amber-300">
                  BANKING
                </span>
              ) : char.bankQueued ? (
                <span className="rounded bg-cyan-300/10 px-2 py-1 font-mono text-xs text-cyan-300">
                  BANK QUEUED
                </span>
              ) : char.stocking ? (
                <span className="rounded bg-violet-300/10 px-2 py-1 font-mono text-xs text-violet-300">
                  STOCKING UP
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <CharacterMapSection char={char} />
        <div className="mt-4 flex gap-5 rounded border border-emerald-900/70 bg-black/20 p-3 text-sm">
          <label
            htmlFor={`leader-${char.name}`}
            className="flex items-center gap-2"
          >
            <RadioGroupItem id={`leader-${char.name}`} value={char.name} />
            <span>Leader</span>
          </label>
          <label
            htmlFor={`follow-${char.name}`}
            className="flex items-center gap-2"
          >
            <Checkbox
              id={`follow-${char.name}`}
              checked={!!state.followers?.[char.name]}
              onCheckedChange={onFollowChange}
            />
            <span>Follow</span>
          </label>
          <EventSelectionControl onAnniversary={onAnniversary}
            state={eventState}
            name={char.name}
            merchant={char.ctype === 'merchant'}
            onChange={onEventSelectionChange} onPriorityChange={onEventPriorityChange} onLimitsChange={onEventLimitsChange}
          />
        </div>
        <div className="mt-5 grid gap-3">
          <Meter
            label="HP"
            value={char.hp}
            max={char.max_hp}
            color="bg-rose-400"
          />
          <Meter
            label="MP"
            value={char.mp}
            max={char.max_mp}
            color="bg-cyan-400"
          />
          <Meter
            label="CC"
            value={char.cc || 0}
            max={200}
            color={Number(char.cc) >= 180 ? "bg-red-900" : "bg-white"}
          />
        </div>
        <ActiveStatuses
          key={char.name}
          conditions={char.conditions || emptyArray()}
          onSelect={onSelectCondition}
        />
        <ConnectedCombatLog character={char.name} />
        {char.ctype !== 'merchant' ? (
          <FarmingModeControl
            isLeader={state.leader === char.name}
            settingsOpen={farmingSettingsCharacter === name}
            onSettingsOpenChange={onFarmingSettingsOpenChange}
            farmArea={farming.farmArea}
            radius={state.monsterSearchRadiusByCharacter?.[char.name] || 400}
            radiusContext={
              state.followers?.[char.name] &&
              state.leader &&
              state.leader !== char.name
                ? `Following ${state.leader}: effective radius ${state.monsterSearchRadiusByCharacter?.[state.leader] || 400}. This input saves ${char.name}'s own radius.`
                : "Radius for Leader"
            }
            recovery={
              state.combatRecovery?.names.includes(char.name)
                ? state.combatRecovery
                : null
            }
            onRadiusSave={onRadiusSave}
            passiveRareHunts={state.passiveRareHunts}
            passiveHunting={state.passiveHunting}
            onRareChange={onRareChange}
            policy={farming.savedMode}
            followingLeader={farming.followingLeader}
            effectivePolicy={farming.effectiveMode}
            settingsOwner={farming.owner}
            blacklist={farming.blacklist}
            huntSettings={farming.settings}
            onHuntSettingsSave={onHuntSettingsSave}
            catalog={monsters}
            renderMonsterDetails={renderMonsterDetails}
            onInspectMonster={onInspectMonster}
            onClearBlacklist={onClearBlacklist}
            onAddBlacklist={onAddBlacklist}
            effectiveMode={
              char.farmingMode || state.partyFarmingMode || 'default'
            }
            hunt={farming.hunt}
            characterHunt={char.monsterHunt}
            onSelect={onSelectFarmingPolicy}
          />
        ) : null}
        {char.name === state.merchantCharacter ? (
          <GoldTargetControl
            character={char.name}
            gold={char.gold}
            target={state.goldTargets?.[char.name] ?? 0}
            onSave={onGoldTargetSave}
            onBank={onGoldTargetBank}
          />
        ) : (
          <div
            className="mt-4 flex items-center gap-1.5 font-mono text-sm text-amber-300"
            title={`${char.gold.toLocaleString()} gold`}
          >
            <Coins className="h-4 w-4" />
            {abbreviatedGold(char.gold)}
          </div>
        )}
      </div>
      {char.name === state.merchantCharacter ? (
        <MerchantCardControls
          collectionSettings={collectionSettings}
          state={state}
          onBank={bankParty}
          onClear={clearMerchantWork}
          onForceStand={setForceStand}
          onCancelJob={cancelMerchantJob}
          onRoutines={onRoutines}
          onGather={gather}
          onBuy={onBuy}
          onCraft={onCraft}
          onExchange={onExchange}
          onDonate={onDonate}
          onGiveaway={onGiveaway}
        />
      ) : (
        <div className="border-b border-emerald-900/70 p-4">
          <p className="mb-2 font-mono text-[10px] uppercase text-emerald-100/45">
            Monster focus -{' '}
            {state.monsterSearchRadiusByCharacter?.[
              state.leader || char.name
            ] || 400}
          </p>
          <div className="flex items-center gap-2">
            <MonsterFocusPicker
              renderRouteButton={renderMonsterRouteButton}
              suggestions={xpSuggestions}
              suggestionsInfo={xpInfo}
              onUseSuggestion={onUseSuggestion}
              monsters={monsters}
              selected={monsterFocusSelected}
              onChange={onMonsterFocusChange}
              priorities={monsterFocusPriorities}
              onPriorityChange={onMonsterPriorityChange}
            />
          </div>
        </div>
      )}
      <ConnectedInventory name={char.name} model={inventoryModel} restock={restockControls}/>
    </article>
  );
});
