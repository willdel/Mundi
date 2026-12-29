import { spriteOptions, inSubmenu, resetMenu } from './spriteevents.js';
import { canWear, manualOutfit, wearOf } from '../sim/dress.js';
import { ensureOutfit } from '../sim/game.js';
import { outfitsOf, outfitLabel } from './outfits.js';
import { esc, game, notify, state, SAVE, saveGame, toast, type Save, type Resident } from '../core/store.js';
import { getWorld, type WorldDef } from '../core/world.js';
import { ACT } from './reg.js';
import { icon } from './icons.js';
import { isWith, bondOf, isPartner, social } from '../sim/social.js';
import { ALONG_BOND, canAlong } from '../sim/plans.js';
import { shutOut } from '../sim/romance.js';
import { featureOn } from '../sim/creator.js';
import { stayButton } from './events.js';
import { romanceButtons } from './relui.js';
import { charOf } from '../st/bridge.js';
import { guestButtons } from './guestsui.js';

export const RAD = { who: '' };

const btn = (act: string, who: string, ic: string, label: string, extra = '') => `<button data-act="${esc(act)}" data-who="${esc(who)}" ${extra}>${icon(ic)}<span>${esc(label)}</span></button>`;
// The buttons of an HTML snippet (romance, stay), so they sit on the arc like the others.
const buttonsIn = (html: string) => html.match(/<button[\s\S]*?<\/button>/g) ?? [];

function actions(g: Save, w: WorldDef, r: Resident): string[] {
    if (!featureOn(w, 'plans')) return [];
    const b = bondOf(g, r.avatar), along = isWith(g, r.avatar), solo = String((social(g) as any).solo ?? '') === r.avatar;
    const out: string[] = [];
    if (!r.met) out.push(btn('pc-intro', r.avatar, 'chat', 'Introduce yourself'));
    out.push(along ? btn('pc-bye', r.avatar, 'back', 'Say goodbye')
        : btn('pc-along', r.avatar, 'users', 'Come with me', canAlong(g, r.avatar) ? '' : `aria-disabled="true" title="${shutOut(g, r.avatar, isPartner(g, r.avatar)) ? 'They do not want to go anywhere with you.' : `Get closer first (${b}/${ALONG_BOND})`}"`));
    out.push(btn('pc-plan', r.avatar, 'pin', 'Make plans'));
    out.push(solo ? `<button data-act="solo-off">${icon('users')}<span>Talk with everyone</span></button>` : btn('solo-on', r.avatar, 'chat', 'Talk only with them'));
    out.push(...buttonsIn(stayButton(r.avatar)), ...guestButtons(g, r.avatar), ...buttonsIn(romanceButtons(r.avatar)));
    out.push(btn('pc-open', r.avatar, 'user', 'Their card'));
    return out;
}
// Keep the wardrobe scrollable even for cards with many expression folders.
function wardrobe(g: Save, w: WorldDef, avatar: string): string {

    const selected = manualOutfit(g, w, avatar);
    const names = new Map<string, string>();
    const local = outfitsOf(avatar);
    for (const o of [...(local ?? []), ...wearOf(g, w, avatar).map(([n]) => n), selected]) {
        if (o && canWear(g, w, avatar, o)) names.set(o.toLowerCase(), o);
    }
    const choice = (label: string, o?: string) => {
        const active = selected === o;
        const attr = o === undefined ? 'data-auto="1"' : 'data-o="' + esc(o) + '"';
        return '<button data-rad="l" data-act="spr-outfit" data-who="' + esc(avatar) + '" ' + attr
            + ' aria-pressed="' + active + '" class="' + (active ? 'is-on' : '') + '"><span>'
            + esc(label) + '</span>' + (active ? ' ✓' : '') + '</button>';
    };
    return '<strong>Outfit</strong>'
        + choice('Automatic') + choice('Usual clothes', '')
        + [...names.values()].map(o => choice(outfitLabel(o), o)).join('')
        + (local === null ? '<small>Looking for outfits…</small>' : '');
}

const selections = new Map<string, symbol>();
async function selectOutfit(el: HTMLElement) {
    const g = game(), w = g && getWorld(g.world), who = el.dataset.who;
    if (!g || !w || !who || SAVE.readOnly) return;
    const o = el.dataset.auto ? undefined : el.dataset.o;
    const request = Symbol();
    selections.set(who, request);
    if (o) {
        if (!canWear(g, w, who, o)) return;
        const bundled = wearOf(g, w, who).some(([n]) => n === o);
        if (!bundled && !outfitsOf(who)?.includes(o) && manualOutfit(g, w, who) !== o) return;
        if (bundled) {
            const ok = await ensureOutfit(w, who, o);
            if (game() !== g || selections.get(who) !== request || SAVE.readOnly || !canWear(g, w, who, o)) return;
            if (!ok) { toast('Could not load this outfit.', 'warn'); return; }
        }
    }
    if (o === undefined) delete g.manualOutfits?.[who];
    else (g.manualOutfits ??= {})[who] = o;
    delete state.sprites[who]; // Also let the player retry a folder after adding missing pictures.
    saveGame();
    notify();
}

// Puts the buttons on an arc: angle from top to bottom.
const arc = (items: string[]) => {
    const n = items.length, step = n > 1 ? Math.min(17, 100 / (n - 1)) : 0;
    return items.map((h, k) => h.replace('<button', `<button style="--a:${((k - (n - 1) / 2) * step).toFixed(1)}deg;--k:${k}" data-rad="r"`)).join('');
};

// The menu for one sprite (empty when closed). `r` is null for someone who is not one of the world's people (a scenario's card).
export function radialHtml(avatar: string, r: Resident | null): string {
    if (RAD.who !== avatar) return '';
    const g = game(); const w = g && getWorld(g.world); if ((!g || !w) && state.view !== 'chat') return '';
    const right = r && g && w ? actions(g, w, r) : [];
    const sub = inSubmenu(avatar);
    const left = '<div class="mu-rad-side mu-wardrobe" data-who="' + esc(avatar) + '" data-keep="sprite-' + (sub ? 'actions' : 'main') + '">'
        + spriteOptions(avatar) + (sub || !g || !w || SAVE.readOnly ? '' : wardrobe(g, w, avatar)) + '</div>';
    return `<div class="mu-radial" role="menu" aria-label="${esc(r?.name ?? String(charOf(avatar)?.name ?? ''))}">
        ${left}<div class="mu-rad-side is-right">${arc(right)}</div></div>`;
}

// The open menu goes over the chat box, but the sprites stay under it (their pictures would cover the text). So the
// menu is drawn in a layer of its own above the box: a copy of the sprite's slot (same classes and place, so the
// buttons sit around them as before) whose picture is invisible and lets clicks through.
export function radialLayer(avatar: string, r: Resident | null, style: string, inner: string): string {
    const menu = radialHtml(avatar, r);
    return menu ? `<div class="mu-sprites mu-rad-layer"><figure class="mu-sprite is-menu" style="${style}">${inner}${menu}</figure></div>` : '';
}

Object.assign(ACT, {
    'spr-outfit': selectOutfit,
    'spr-menu': (el, e) => {
        if ((e?.target as HTMLElement)?.closest?.('.mu-radial')) return;
        const who = el.dataset.who ?? '';
        resetMenu();
        RAD.who = RAD.who === who ? '' : who; notify();
    },
    'spr-close': () => { if (RAD.who) { RAD.who = ''; notify(); } },
});
// Any choice in the menu closes it.
document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (!RAD.who || t.closest?.('.mu-event-editor')) return;
    if (t.closest?.('[data-rad]')) { setTimeout(() => { if (RAD.who) { RAD.who = ''; notify(); } }, 0); return; }
    if (!t.closest?.('.mu-sprite')) { RAD.who = ''; notify(); }
}, true);
