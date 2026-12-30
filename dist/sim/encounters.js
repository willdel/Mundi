import { adultOn, cfg, nowAbs } from '../core/store.js';
import { isMinor } from './family.js';
import { genderOf } from './gender.js';
import { YOU } from './rel.js';
import { sceneHere } from './homerooms.js';
import { manualOutfit } from './dress.js';
import { outfitOf } from '../st/bridge.js';
export const defaults = () => ({ enabled: false, chance: 10, cooldown: 120, limit: 3, rules: [] });
export const clothes = (g, w, a) => manualOutfit(g, w, a) ?? outfitOf(a);
export function eligible(rule, gender, outfit, location) {
    const folders = rule.outfits.toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
    return rule.enabled && !!rule.media.trim() && !!rule.prompt.trim() &&
        (!rule.gender || rule.gender === gender) && (!rule.places.length || rule.places.includes(location)) &&
        (!folders.length || folders.includes(outfit.toLowerCase() || 'default'));
}
export function ready(c, time) {
    if (!c.enabled || !c.rules.length || c.chance <= 0 || c.limit < 1)
        return false;
    if (c.last == null)
        return true;
    return time - c.last >= c.cooldown &&
        (Math.floor(time / 1440) !== Math.floor(c.last / 1440) || (c.count ?? 0) < c.limit);
}
export function record(c, time) {
    c.count = c.last != null && Math.floor(time / 1440) === Math.floor(c.last / 1440) ? (c.count ?? 0) + 1 : 1;
    c.last = time;
}
export function matches(g, w, avatar) {
    const c = cfg(g).encounters;
    if (!c || !adultOn(g) || !ready(c, nowAbs(g)) || isMinor(g, YOU))
        return [];
    const here = sceneHere(g, w);
    if (!here.some(r => r.avatar === avatar) || here.some(r => isMinor(g, r.avatar)))
        return [];
    const outfit = clothes(g, w, avatar);
    return c.rules.filter(rule => eligible(rule, genderOf(g, avatar), outfit, g.player.loc));
}
