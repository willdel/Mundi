// (E15) Adult content in a game's settings (globe → Rules): the same switch the new game asks about, for this save.
import { game, adultOn, cfg, saveGame, notify } from '../core/store.js';
import { setAdult } from '../sim/game.js';
import { refreshPrompt } from '../sim/prompt.js';
import { INPUT } from './reg.js';
export function adultSettingHtml(g) {
    return `<section class="mu-wc-sec"><h4>Adult content</h4>
        <label class="mu-check"><input type="checkbox" data-input="wc-adult" ${adultOn(g) ? 'checked' : ''}><span>Adult content in this game
            <small>On: the places, jobs, things to do, lore and people the world marks as adult are part of the game, and people's intimate profiles can be seen and changed. Off: all of it is left out (nothing is deleted: turning it on again brings it back). The world's adult-only people come only into a new game started with it on. Everyone in Mundi's worlds is an adult.</small></span></label>
        ${adultOn(g) ? `<label class="mu-field"><span>Lust and Inhibition display</span>
        <select data-input="wc-meter-display">
        <option value="numeric">Numbers and bars</option>
        <option value="descriptive" ${cfg(g).meterDisplay === 'descriptive' ? 'selected' : ''}>Descriptions only</option>
        <option value="hidden" ${cfg(g).meterDisplay === 'hidden' ? 'selected' : ''}>Hidden</option></select></label>
        <small>Applies to phone profiles and your HUD. World → People keeps the editable values.</small>
        <label class="mu-check"><input type="checkbox" data-input="wc-meter-context" ${cfg(g).meterContext !== false ? 'checked' : ''}>
        <span>Include NPC meter descriptions in AI context<small>Uses the Intimate profiles block for relevant scenes. Independent of display mode.</small></span></label>` : ''}
        </section>`;
}
Object.assign(INPUT, {
    'wc-meter-display': el => {
        const g = game(), mode = el.value;
        if (!g || !['numeric', 'descriptive', 'hidden'].includes(mode))
            return;
        cfg(g).meterDisplay = mode === 'hidden' || mode === 'descriptive' ? mode : 'numeric';
        saveGame();
        notify();
    },
    'wc-meter-context': el => {
        const g = game();
        if (!g)
            return;
        cfg(g).meterContext = el.checked;
        saveGame();
        refreshPrompt();
        notify();
    },
    'wc-adult': (el) => { const g = game(); if (g)
        void setAdult(g, el.checked); },
});
