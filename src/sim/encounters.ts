import { adultOn, cfg, nowAbs, type EncounterConfig, type EncounterRule, type Save } from '../core/store.js';
import { extraRooms, isHome, placeOf, roomsOn } from './places.js';
import { sceneAct } from './actions.js';
import { isScenario, type ActionDef, type WorldDef } from '../core/world.js';
import { isMinor } from './family.js';
import { genderOf } from './gender.js';
import { YOU } from './rel.js';
import { roomNow, sceneHere } from './homerooms.js';
import { manualOutfit } from './dress.js';
import { outfitOf } from '../st/bridge.js';
import { characterEligible } from './characterfx.js';

// City homes have nested rooms. Home scenarios and housing fixtures use places instead.
export const roomLabels: Record<string,string> = {
    bath: 'Bathroom / shower room', bed: 'Bedroom', living: 'Living room', kitchen: 'Kitchen',
    dining: 'Dining room', gym: 'Gym', laundry: 'Laundry room', pool: 'Pool', outdoor: 'Yard / terrace',
};
type Room = { id: string; name: string; tags?: string[]; bed?: string };
export function roomType(room: Room) {
    if (room.bed || room.id.startsWith('bed:')) return 'bed';
    const tag = room.tags?.find(t => ['bath','bed','kitchen','living','gym'].includes(t));
    if (tag) return tag;
    const text = (room.id + ' ' + room.name).toLowerCase().replace(/[_\d-]+/g, ' ');
    if (/\b(bath(room|house)?|washroom|shower|onsen|restroom)\b/.test(text)) return 'bath';
    if (/\bbedroom\b/.test(text)) return 'bed';
    if (/\b(living|lounge|common)\b/.test(text)) return 'living';
    if (/\b(terrace|veranda|garden|yard|frontyard|backyard)\b/.test(text)) return 'outdoor';
    return text.match(/\b(kitchen|dining|gym|laundry|pool)\b/)?.[1] ?? 'id:' + room.id;
}
export function roomOptions(g: Save, w: WorldDef) {
    const labels = new Map(Object.entries(roomLabels));
    const rooms = [...Object.values(w.homes.kinds), ...w.homes.zones].flatMap(h => h.rooms ?? []);
    const places = isScenario(w) ? [...w.places, ...extraRooms(g)] : w.places.filter(p => p.room);
    for (const r of [...rooms, ...places]) {
        const type = roomType(r);
        if (!labels.has(type)) labels.set(type, r.name);
    }
    return labels;
}
export function currentRoom(g: Save, w: WorldDef): Room | null {
    const loc = g.player.loc;
    if (isHome(loc)) return roomNow(g,w) ?? (isScenario(w) ? { id: loc, name: 'Bedroom', tags: ['bed'] } : null);
    const place = placeOf(g,w,loc);
    return place && (place.room || (isScenario(w) && roomsOn(g,w).includes(loc))) ? place : null;
}

export const defaults = (): EncounterConfig => ({ enabled: false, chance: 10, cooldown: 120, limit: 3, rules: [] });
export const clothes = (g: Save, w: WorldDef, a: string) => manualOutfit(g, w, a) ?? outfitOf(a);
// Old saves have no playerActions field. Upgrade only the bundled walk-in example.
export function requiredActions(rule: EncounterRule): string[] {
    if (rule.playerActions) return rule.playerActions;
    return rule.trigger === 'arrival' && rule.media === 'shower_walkin' &&
        rule.prompt.startsWith('{{user}} is already showering behind the curtain') ? ['shower'] : [];
}
export function activeAction(g: Save, w: WorldDef) {
    const act = sceneAct(g);
    if (!act || act.priv?.stop || act.place !== g.player.loc || nowAbs(g) < act.start || nowAbs(g) >= act.until) return;
    if (act.roomId !== undefined && act.roomId !== roomNow(g,w)?.id) return;
    return act;
}
function locationMatches(rule: EncounterRule, location: string, homeRoom: boolean, type?: string) {
    const home = isHome(location) || homeRoom;
    if (home && rule.allHomes && rule.homeRooms?.length && (!type || !rule.homeRooms.includes(type))) return false;
    return (!rule.allHomes && !rule.places.length) || rule.places.includes(location) || (!!rule.allHomes && home);
}
// Linked solo actions need a duration in the scene, even in Home mode.
export function linkedAction(g: Save, w: WorldDef, a: ActionDef) {
    const c = cfg(g).encounters;
    if (!adultOn(g) || !c?.enabled || a.outing || !(a.minutes > 0)) return false;
    const room = currentRoom(g,w);
    return c.rules.some(r => r.enabled && requiredActions(r).includes(a.id) &&
        locationMatches(r, g.player.loc, !!room, room && roomType(room) || undefined));
}
export function eligible(rule: EncounterRule, gender: string | undefined, outfit: string, location: string, homeRoom = false, type?: string) {
    const folders = rule.outfits.toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
    return rule.enabled && !!rule.media.trim() && !!rule.prompt.trim() &&
        (!rule.gender || rule.gender === gender) &&
        locationMatches(rule, location, homeRoom, type) &&
        (!folders.length || folders.includes(outfit.toLowerCase() || 'default'));
}
export function ready(c: EncounterConfig, time: number) {
    if (!c.enabled || !c.rules.length || c.chance <= 0 || c.limit < 1) return false;
    if (c.last == null) return true;
    return time - c.last >= c.cooldown &&
        (Math.floor(time / 1440) !== Math.floor(c.last / 1440) || (c.count ?? 0) < c.limit);
}
export function record(c: EncounterConfig, time: number) {
    c.count = c.last != null && Math.floor(time / 1440) === Math.floor(c.last / 1440) ? (c.count ?? 0) + 1 : 1;
    c.last = time;
}
export function matches(g: Save, w: WorldDef, avatar: string) {
    const c = cfg(g).encounters;
    if (!c || !adultOn(g) || !ready(c, nowAbs(g)) || isMinor(g, YOU)) return [];
    const here = sceneHere(g, w);
    if (!here.some(r => r.avatar === avatar) || here.some(r => isMinor(g, r.avatar))) return [];
    const outfit = clothes(g, w, avatar);
    const room = currentRoom(g,w);
    const action = activeAction(g,w)?.a.id;
    return c.rules.filter(rule => {
        const ids = requiredActions(rule);
        return characterEligible(g,w,avatar,rule.character) && (!ids.length || (!!action && ids.includes(action))) && eligible(rule, genderOf(g, avatar), outfit, g.player.loc, !!room, room ? roomType(room) : undefined);
    });
}
