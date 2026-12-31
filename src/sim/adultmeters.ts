// General adult meters are per person, never per relationship. Values are calculated
// from a saved anchor so off-screen residents need no per-tick updates.
import { adultOn, cfg, type Save } from '../core/store.js';
import type { WorldDef } from '../core/world.js';
import { charOf } from '../st/bridge.js';
import { exampleOf } from './dayplan.js';
import { comfortFor } from './dress.js';
import { isMinor, romanceBlocked } from './family.js';
import { driveOf } from './intimacy.js';
import { YOU } from './rel.js';
import { driveTrait, type Drive } from './traits.js';

export const tuning = {
    low: { rest: 20, gain: 1 }, average: { rest: 35, gain: 2 }, high: { rest: 50, gain: 3 },
};
export interface MeterAnchor {
    at: number; lust: number; drive?: Drive; base?: number; learned?: number;
    temporary?: { amount: number; until: number };
}
const clamp = (n:number) => Math.max(0, Math.min(100,n));
const clock = (g:Save) => cfg(g).meterMinutes ?? 0;

export function inhibitionBase(comfort:number, personality:string) {
    const shy = /\b(shy|reserved|modest|bashful|timid)\b/i.test(personality);
    const bold = /\b(bold|uninhibited|daring|outgoing)\b/i.test(personality);
    return clamp(50 + (2-comfort)*15 + (Number(shy)-Number(bold))*10);
}
export function meters(g:Save,w:WorldDef,who=YOU) {
    if (!adultOn(g) || isMinor(g,YOU)) return;
    const player = who===YOU;
    if (!player && (!g.cast[who] || romanceBlocked(g,who))) return;
    const saved = cfg(g).adultMeters?.[who];
    const natural = player ? driveTrait(g,w) : driveOf(g,who);
    const drive = saved?.drive ?? natural;
    const {rest,gain} = tuning[drive];
    const now = clock(g), hours = saved ? Math.max(0,now-saved.at)/60 : 0;
    const start = saved?.lust ?? rest;
    const lust = start < rest ? Math.min(rest,start+hours*gain) : Math.max(rest,start-hours*2);
    const card = player ? undefined : charOf(who);
    const auto = player ? 0 : inhibitionBase(comfortFor(g,w,who),
        card?.personality || card?.data?.personality || exampleOf(w,g.cast[who])?.personality || '');
    const base = saved?.base ?? auto;
    const learned = saved?.learned ?? 0;
    const temporary = saved?.temporary && saved.temporary.until>now ? saved.temporary.amount : 0;
    return { lust, drive, natural, rest, gain, base, auto, learned, temporary,
        inhibition: player ? undefined : clamp(base+learned+temporary) };
}

export function configureMeters(g:Save,w:WorldDef,who:string,lust:number,drive?:Drive,base?:number,learned=0) {
    if (!meters(g,w,who) || ![lust,base??0,learned].every(Number.isFinite)) return;
    const record:MeterAnchor = { at:clock(g), lust:clamp(lust), drive };
    if (who!==YOU) {
        if (base!==undefined) record.base=clamp(base);
        record.learned=Math.max(-100,Math.min(100,learned));
        record.temporary=cfg(g).adultMeters?.[who]?.temporary;
    }
    (cfg(g).adultMeters??={})[who]=record;
    return record;
}

// Development is persistent. A situational modifier expires in game minutes.
export function adjustMeters(g:Save,w:WorldDef,who:string,change:{lust?:number; development?:number; temporary?:number; minutes?:number}) {
    const current=meters(g,w,who), old=cfg(g).adultMeters?.[who];
    if (!current) return;
    const updated=configureMeters(g,w,who,current.lust+(change.lust??0),old?.drive,old?.base,current.learned+(change.development??0));
    if (updated && who!==YOU && change.temporary!==undefined && Number.isFinite(change.temporary))
        updated.temporary={amount:change.temporary,until:clock(g)+Math.max(0,change.minutes??0)};
}

export const displayMode = (g:Save) => cfg(g).meterDisplay ?? 'numeric';
const band = (n:number) => Math.min(4,Math.floor(clamp(n)/20));
export const lustWord = (n:number) => ['very low','low','moderate','high','very high'][band(n)];
export const inhibitionWord = (n:number) => ['very uninhibited','relaxed','moderately reserved','reserved','very reserved'][band(n)];
