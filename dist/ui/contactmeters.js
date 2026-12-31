import { displayMode, meters, lustWord, inhibitionWord } from '../sim/adultmeters.js';
import { knownOf } from '../sim/intimacy.js';
export function contactMeters(g, w, a) {
    const mode = displayMode(g);
    if (mode === 'hidden' || !g.cast[a]?.met)
        return '';
    const m = meters(g, w, a);
    if (m?.inhibition === undefined)
        return '';
    const row = (label, value, word, color) => `<div class="mu-meter-row">
        <span>${label}</span><span>${word}${mode === 'numeric' ? ' · ' + Math.round(value) + '/100' : ''}</span>
        ${mode === 'numeric' ? `<span class="mu-tierbar"><i style="width:${value}%;background:${color}"></i></span>` : ''}</div>`;
    return `<div class="mu-contact-meters">
        ${row('Lust', m.lust, lustWord(m.lust), '#e86895')}
        ${row('Inhibition', m.inhibition, inhibitionWord(m.inhibition), '#9681e6')}
        ${knownOf(g, a).drive ? `<small>Drive · ${m.drive}</small>` : ''}</div>`;
}
