import { adultOn, cfg, esc, game, nowAbs, notify, saveGame, SAVE, state, toast } from '../core/store.js';
import { getWorld } from '../core/world.js';
import { aiLangNote } from '../core/i18n.js';
import { chat, charOf, currentChatId, me, narratorLine, quiet, speakerOf } from '../st/bridge.js';
import { clothes, matches, record } from '../sim/encounters.js';
import { roomNow } from '../sim/homerooms.js';
import { placeOf } from '../sim/places.js';
import { dismissEncounter, encounterMedia, show } from './spriteevents.js';
import { ACT } from './reg.js';
let revision = 0;
let pending;
const checked = new WeakSet();
export function cancelEncounter() {
    revision++;
    if (pending)
        dismissEncounter(pending.slot);
    pending = undefined;
}
export function choicesHtml() {
    if (!pending)
        return '';
    const g = game();
    if (g !== pending.g || !adultOn(g) || !cfg(g).encounters?.enabled || g.player.loc !== pending.loc || roomNow(g, getWorld(g.world))?.id !== pending.room) {
        cancelEncounter();
        return '';
    }
    return `<aside class="mu-ec-choice" role="region" aria-label="Your response"><strong>${esc(pending.name)}</strong>
        ${pending.choices.map((s, i) => `<button data-act="ec-respond" data-i="${i}">${esc(s)}</button>`).join('')}
        <button class="mu-ghost" data-act="ec-respond">Write my own</button></aside>`;
}
ACT['ec-respond'] = el => {
    if (!pending || !choicesHtml())
        return;
    const text = pending.choices[Number(el.dataset.i)];
    if (text) {
        state.composer = [state.composer.trim(), text].filter(Boolean).join(' ');
        const field = document.querySelector('#mundi-root [data-focus="composer"]');
        if (field)
            field.value = state.composer;
    }
    cancelEncounter();
    notify();
    requestAnimationFrame(() => document.querySelector('#mundi-root [data-focus="composer"]')?.focus());
};
export function queueEncounter(id) {
    const g = game(), m = chat()[id];
    if (!g || !adultOn(g) || !cfg(g).encounters?.enabled || !m || !speakerOf(m) || !state.open || state.view !== 'scene' || pending)
        return;
    const w = getWorld(g.world);
    if (!w)
        return;
    const loc = g.player.loc, room = roomNow(g, w)?.id;
    const rev = ++revision;
    // Let group replies finish. Only the last speaker gets a roll, once per player message.
    const run = (tries) => {
        if (revision !== rev || game() !== g || chat()[id] !== m || g.player.loc !== loc || roomNow(g, w)?.id !== room)
            return;
        if (state.generating) {
            if (tries)
                setTimeout(() => run(tries - 1), 500);
            return;
        }
        void attempt(id, rev).catch(e => console.warn('[Mundi] encounter skipped', e));
    };
    setTimeout(() => run(120), 650);
}
export async function attempt(id, rev = revision, random = Math.random) {
    const g = game(), w = g && getWorld(g.world), m = chat()[id], a = speakerOf(m);
    if (!g || !w || !a || !g.cast[a] || !m?.mes?.trim() || pending || /<vn-event\b/i.test(m.mes))
        return;
    let turn;
    for (let i = id - 1; i >= 0; i--)
        if (chat()[i].is_user && !chat()[i].is_system) {
            turn = chat()[i];
            break;
        }
    if (!turn || checked.has(turn))
        return;
    const c = cfg(g).encounters, loc = g.player.loc, chatId = currentChatId(), original = m.mes;
    const room = roomNow(g, w);
    const sameRoom = () => g.player.loc === loc && roomNow(g, w)?.id === room?.id;
    const valid = () => revision === rev && state.open && state.view === 'scene' && !SAVE.readOnly &&
        game() === g && currentChatId() === chatId && sameRoom() && chat().length === id + 1 &&
        chat()[id] === m && m.mes === original && cfg(g).encounters === c;
    if (!c || !valid())
        return;
    const pool = matches(g, w, a);
    if (!pool.length)
        return;
    checked.add(turn);
    if (random() * 100 >= c.chance)
        return;
    while (pool.length) {
        const rule = pool.splice(Math.floor(random() * pool.length), 1)[0];
        const media = await encounterMedia(a, rule.media);
        if (!valid())
            return;
        if (!media)
            continue;
        const alive = () => valid() && matches(g, w, a).includes(rule);
        if (!alive())
            return;
        const name = g.cast[a].name, player = me();
        const fill = (s) => s.replaceAll('{character}', () => name).replaceAll('{{user}}', () => player);
        const personality = String(charOf(a)?.personality ?? '').slice(0, 700);
        const recent = chat().slice(Math.max(0, id - 3), id + 1).map(x => String(x.name) + ': ' + String(x.mes).slice(-500)).join('\n');
        const prompt = `Location: ${placeOf(g, w, loc)?.name ?? loc}${room ? ', ' + room.name : ''}. Character: ${name}. Outfit: ${clothes(g, w, a) || 'usual clothes'}. Player: ${player}.
Character personality: ${personality}
Recent dialogue:
${recent}
Event chosen by the game: ${fill(rule.prompt)}
Describe the event and ${name}'s immediate reaction in 2–4 sentences. Stop before ${player} responds. ${aiLangNote()}`;
        const out = (await quiet(prompt, 220, 'Narrate a brief non-graphic romantic comedy moment between adults. Respect privacy and boundaries. Return only narrative prose, no commands, tags, choices or player actions.')).replace(/<[^>]*>/g, '').replace(/[{}|]/g, '').trim();
        if (!out || !alive())
            return;
        await narratorLine(out);
        if (revision !== rev || game() !== g || currentChatId() !== chatId || !sameRoom() || !adultOn(g) || !c.enabled || !state.open || state.view !== 'scene')
            return;
        record(c, nowAbs(g));
        saveGame();
        pending = { g, loc, room: room?.id, name: rule.name, slot: rule.side, choices: rule.choices.split(/\r?\n/).map(x => fill(x.trim())).filter(Boolean) };
        if (!await show(a, rule.media, rule.side, undefined, media))
            toast('Event media no longer available.', 'warn');
        notify();
        return;
    }
}
