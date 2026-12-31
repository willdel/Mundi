import { game, state } from '../core/store.js';
import { getWorld } from '../core/world.js';
import { chat, personaName } from '../st/bridge.js';
import { sceneHere } from './homerooms.js';
// Mirror syncScene's group selection. A private conversation excludes bystanders.
export function audience(g, present) {
    const solo = present.find(r => r.avatar === g.social?.solo);
    return solo ? [solo] : present;
}
function currentAudience() {
    if (!state.open || !['scene', 'chat'].includes(state.view))
        return;
    const g = game(), w = g && getWorld(g.world);
    if (g && w)
        return audience(g, sceneHere(g, w)).map(r => r.avatar);
}
export function recordAudience(id) {
    const line = chat()[id];
    if (!line || line.is_system || line.extra?.mundiAudience)
        return;
    const people = currentAudience();
    if (people)
        (line.extra ??= {}).mundiAudience = { player: personaName(), people };
}
// SillyTavern gives the interceptor a separate generation array. Never splice saved history.
export function filterHistory(lines, people, player) {
    let kept = 0;
    for (const line of lines) {
        const seen = line.extra?.mundiAudience;
        if (line.extra?.mundi_diary || !seen || seen.player !== player || !Array.isArray(seen.people) ||
            !people.every(a => seen.people.includes(a)))
            continue;
        lines[kept++] = line;
    }
    lines.length = kept;
}
export function sceneHistory(lines, target) {
    const people = currentAudience();
    if (people)
        filterHistory(lines, [...new Set([...people, target])], personaName());
    return lines;
}
export function interceptHistory(lines) {
    if (!Array.isArray(lines) || lines === chat())
        return;
    const people = currentAudience();
    if (people?.length)
        filterHistory(lines, people, personaName());
}
