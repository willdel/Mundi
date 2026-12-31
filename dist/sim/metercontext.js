import { adultOn, cfg } from '../core/store.js';
import { systemOn } from '../core/world.js';
import { isMinor } from './family.js';
import { YOU, ro, statusOf } from './rel.js';
import { lustWord, inhibitionWord, meters } from './adultmeters.js';
import { levels, surroundings } from './privacy.js';
// Keep the guidance inside the existing budgeted Intimate profiles block.
export function meterContext(g, w, present) {
    if (!adultOn(g) || cfg(g).meterContext === false || !systemOn(w, 'romance') ||
        !present.length || isMinor(g, YOU) || present.some(r => isMinor(g, r.avatar)))
        return '';
    const s = surroundings(g, w);
    const solo = g.social?.solo;
    const privatePair = s.level === 'private' && !s.background && present.length === 1;
    const lines = [];
    for (const r of present) {
        if (!r.met || (solo && solo !== r.avatar))
            continue;
        if (!privatePair && ro(g, r.avatar, YOU) < 15 && !statusOf(g, r.avatar, YOU))
            continue;
        const m = meters(g, w, r.avatar);
        if (m?.inhibition === undefined)
            continue;
        lines.push(`${r.name}: ${lustWord(m.lust)} desire, ${inhibitionWord(m.inhibition)}`);
        if (lines.length === 3)
            break;
    }
    if (!lines.length)
        return '';
    const others = s.background ? 'background bystanders present' : present.length > 1 ? 'others present' : 'no bystanders';
    return `Private character cues (each knows only their own feelings; desire implies neither attraction nor consent). ${levels[s.level]}, ${others}. ${lines.join('; ')}.`;
}
