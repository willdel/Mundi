// Outfits: subfolders of a character's Expressions folder (Frieren/pajamas). SillyTavern cannot list folders, so
// Mundi looks for the usual names by itself and remembers the ones you add (Library › Expressions).
import { settings, saveSettings, notify } from '../core/store.js';
import { fetchSprites, outfitOf } from '../st/bridge.js';
const COMMON = ['pajamas', 'pyjamas', 'pijama', 'sleepwear', 'casual', 'formal', 'dress', 'swimsuit', 'swimwear', 'towel', 'nude', 'bikini', 'biquini', 'uniform', 'school', 'work', 'gym', 'sport', 'sportswear', 'winter', 'summer', 'party', 'date', 'home', 'outdoor', 'armor', 'costume'];
const found = new Map(); // null: still looking
const store = () => (settings().outfits ??= {});
export const savedOutfits = (avatar) => store()[avatar] ?? [];
export function addOutfit(avatar, name) {
    const n = name.trim().replace(/[\\/:*?"<>|]+/g, '');
    if (!n)
        return '';
    const l = (store()[avatar] ??= []);
    if (!l.some(x => x.toLowerCase() === n.toLowerCase()))
        l.push(n);
    saveSettings();
    return n;
}
export function removeOutfit(avatar, name) { store()[avatar] = savedOutfits(avatar).filter(x => x !== name); saveSettings(); }
const workCache = new Map();
export const forgetOutfits = (avatar) => { workCache.delete(avatar); return found.delete(avatar); };
// Saved folder names may have no media. Probe the exact spelling and resync even on misses for fallback.
export function workSprites(avatar, name) {
    let cache = workCache.get(avatar);
    if (!cache)
        workCache.set(avatar, cache = new Map());
    if (!cache.has(name)) {
        cache.set(name, null);
        void fetchSprites(avatar, name).then(async (list) => {
            cache.set(name, list.length ? [name] : []);
            await (await import('../sim/game.js')).syncScene();
            notify();
        });
    }
    return cache.get(name) ?? null;
}
async function look(avatar) {
    found.set(avatar, null);
    const hits = [];
    await Promise.all(COMMON.map(async (n) => { if ((await fetchSprites(avatar, n)).length)
        hits.push(n); }));
    found.set(avatar, COMMON.filter(n => hits.includes(n)));
    notify();
}
// The outfits a character has (null while Mundi is still looking).
export function outfitsOf(avatar) {
    if (!found.has(avatar))
        void look(avatar);
    const f = found.get(avatar);
    const all = [...savedOutfits(avatar), ...(f ?? [])];
    const cur = outfitOf(avatar);
    if (cur)
        all.unshift(cur);
    const seen = new Set();
    const out = all.filter(x => { const k = x.toLowerCase(); if (seen.has(k))
        return false; seen.add(k); return true; });
    return f === null && !out.length ? null : out;
}
export const outfitLabel = (n) => n.charAt(0).toUpperCase() + n.slice(1).replace(/[-_]+/g, ' ');
// Does this character have an outfit with this name? (null while it is being checked; then the scene syncs again)
const probed = new Map();
export function hasOutfit(avatar, name) {
    const n = name.trim();
    if (!n)
        return false;
    if ((outfitsOf(avatar) ?? []).some(x => x.toLowerCase() === n.toLowerCase()))
        return true;
    const key = `${avatar}|${n.toLowerCase()}`;
    if (!probed.has(key)) {
        probed.set(key, null);
        void fetchSprites(avatar, n).then(l => { probed.set(key, l.length > 0); if (l.length)
            void import('../sim/game.js').then(m => m.syncScene()).then(notify); });
    }
    return probed.get(key) ?? null;
}
