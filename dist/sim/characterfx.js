import { adultOn } from '../core/store.js';
import { systemOn } from '../core/world.js';
import { adjustMeters, meters } from './adultmeters.js';
import { romanceBlocked } from './family.js';
import { attraction, fr, gain, land, lose, ro, YOU } from './rel.js';
import { levels, audiences, privacyMatches } from './privacy.js';
export const limits = { minFriendship: 'Minimum Friendship', minRomance: 'Minimum Romance', minLust: 'Minimum NPC Lust', maxInhibition: 'Maximum Inhibition' };
export const changes = { friendship: 'Friendship', romance: 'Romance', lust: 'NPC Lust', inhibition: 'NPC Inhibition', playerLust: 'Player Lust' };
export const numbers = { ...limits, ...changes };
export const switches = { modifiers: 'Apply relationship modifiers', pacing: 'Apply relationship fatigue' };
export function normalizeCharacterRule(raw) {
    if (raw === undefined)
        return;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw Error('Invalid character settings.');
    const out = {};
    for (const [key, v] of Object.entries(raw)) {
        if (key === 'privacy' || key === 'audience') {
            const options = key === 'privacy' ? levels : audiences;
            if (!Array.isArray(v) || v.some(id => typeof id !== 'string' || !Object.hasOwn(options, id)))
                throw Error('Invalid surroundings.');
            if (v.length)
                Object.assign(out, { [key]: [...new Set(v)] });
            continue;
        }
        if (key === 'entry') {
            if (v !== 'open' && v !== 'secluded')
                throw Error('Invalid access.');
            out.entry = v;
            continue;
        }
        if (Object.hasOwn(switches, key)) {
            if (typeof v !== 'boolean')
                throw Error('Invalid relationship option.');
            if (!v)
                out[key] = false;
            continue;
        }
        const k = key;
        const min = k === 'minFriendship' || Object.hasOwn(changes, k) ? -100 : 0;
        if (!Object.hasOwn(numbers, k) || typeof v !== 'number' || !Number.isFinite(v) || v < min || v > 100)
            throw Error('Invalid character value for ' + key + '. Expected ' + min + ' to 100.');
        if (v || Object.hasOwn(limits, k))
            out[k] = v;
    }
    return Object.keys(out).length ? out : undefined;
}
export const hasChanges = (p) => !!p && Object.keys(changes).some(k => p[k]);
export function characterEligible(g, w, a, p) {
    if (!p)
        return true;
    if (!g || !w || !g.cast[a] || a === YOU)
        return false;
    if (!privacyMatches(g, w, a, p))
        return false;
    if (p.minFriendship !== undefined && fr(g, a, YOU) < p.minFriendship)
        return false;
    if (p.minRomance !== undefined && (!systemOn(w, 'romance') || romanceBlocked(g, a) || ro(g, a, YOU) < p.minRomance))
        return false;
    if (p.minLust !== undefined || p.maxInhibition !== undefined || p.lust || p.inhibition || p.playerLust) {
        if (!adultOn(g))
            return false;
        const m = meters(g, w, a);
        if (!m || m.lust < (p.minLust ?? 0) || (m.inhibition ?? 100) > (p.maxInhibition ?? 100))
            return false;
    }
    return true;
}
// Caller checks eligibility before committing. Effects target the selected NPC only.
export function applyCharacter(g, w, a, p) {
    if (!p || !g.cast[a] || a === YOU)
        return;
    for (const m of ['f', 'r']) {
        const delta = m === 'f' ? p.friendship : p.romance;
        if (!delta || (m === 'r' && (!systemOn(w, 'romance') || romanceBlocked(g, a))))
            continue;
        if (delta < 0)
            lose(g, m, a, YOU, delta);
        else if (p.modifiers !== false)
            gain(g, m, a, YOU, delta, p.pacing !== false);
        else if (m === 'f' || attraction(g, a, YOU, 'r') > 0)
            land(g, m, a, YOU, delta, p.pacing !== false);
    }
    if ((p.lust || p.inhibition || p.playerLust) && meters(g, w, a)) {
        if (p.lust || p.inhibition)
            adjustMeters(g, w, a, { lust: p.lust, development: p.inhibition });
        if (p.playerLust)
            adjustMeters(g, w, YOU, { lust: p.playerLust });
    }
}
