import { adultOn, cfg, esc, game, nowAbs, notify, saveGame, SAVE, state, toast } from '../core/store.js';
import { getWorld } from '../core/world.js';
import { aiLangNote } from '../core/i18n.js';
import { chat, charOf, currentChatId, me, narratorLine, quiet, speakerOf } from '../st/bridge.js';
import { activeAction, requiredActions, clothes, currentRoom, matches, record } from '../sim/encounters.js';
import { isWith } from '../sim/social.js';
import { sceneHistory } from '../sim/audience.js';
import { sceneHere, roomNow } from '../sim/homerooms.js';
import { placeOf } from '../sim/places.js';
import { dismissEncounter, encounterMedia, show } from './spriteevents.js';
import { ACT } from './reg.js';
import { applyCharacter } from '../sim/characterfx.js';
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
// A snapshot belongs to one uninterrupted visit. The first observation only establishes occupancy.
let visit;
export function resetVisit() {
    visit = undefined;
    cancelEncounter();
}
export async function observeArrivals(random = Math.random) {
    const g = game(), w = g && getWorld(g.world);
    if (!g || !w || !state.open || state.view !== 'scene' || !adultOn(g) || SAVE.readOnly) {
        visit = undefined;
        return;
    }
    const c = cfg(g).encounters;
    const room = c?.enabled && c.rules.some(r => r.enabled && r.trigger === 'arrival') && currentRoom(g, w);
    if (!room) {
        visit = undefined;
        return;
    }
    const loc = g.player.loc, chatId = currentChatId();
    const prior = visit;
    const same = prior && prior.save === g && prior.chat === chatId && prior.loc === loc && prior.room === room.id;
    const present = new Set(sceneHere(g, w).map(r => r.avatar));
    if (same && state.generating && !pending)
        return;
    visit = { save: g, chat: chatId, loc, room: room.id, present };
    if (!same || pending)
        return;
    const arrivals = [...present].filter(a => !prior.present.has(a) && !!g.cast[a] && !isWith(g, a));
    if (!arrivals.some(a => matches(g, w, a).some(r => r.trigger === 'arrival')))
        return;
    try {
        await attempt(null, ++revision, random, arrivals);
    }
    catch (e) {
        console.warn('[Mundi] character arrival skipped', e);
    }
}
// Player movement handlers only.
export async function queueRoomEntry(g, synced, random = Math.random) {
    if (game() !== g)
        return;
    cancelEncounter();
    const w = getWorld(g.world), c = cfg(g).encounters;
    if (!w || !state.open || !adultOn(g) || !c?.enabled || !c.rules.some(r => r.enabled && (r.trigger === 'entry' || r.trigger === 'both')))
        return;
    const dest = currentRoom(g, w);
    if (!dest)
        return;
    const token = revision, loc = g.player.loc;
    try {
        await synced;
        if (token !== revision || game() !== g || g.player.loc !== loc || currentRoom(g, w)?.id !== dest.id || state.generating)
            return;
        await attempt(null, token, random);
    }
    catch (e) {
        console.warn('[Mundi] room encounter skipped', e);
    }
}
export async function attempt(id, rev = revision, random = Math.random, arrivals) {
    const g = game(), w = g && getWorld(g.world);
    if (!g || !w || pending)
        return;
    const started = activeAction(g, w);
    const entry = id === null, m = entry ? null : chat()[id];
    const speaker = speakerOf(m);
    let turn;
    if (!entry) {
        if (!speaker || !g.cast[speaker] || !m?.mes?.trim() || /<vn-event\b/i.test(m.mes))
            return;
        for (let i = id - 1; i >= 0; i--)
            if (chat()[i].is_user && !chat()[i].is_system) {
                turn = chat()[i];
                break;
            }
        if (!turn || checked.has(turn))
            return;
    }
    const c = cfg(g).encounters, loc = g.player.loc, chatId = currentChatId(), original = m?.mes;
    const room = roomNow(g, w), length = chat().length;
    const sameRoom = () => g.player.loc === loc && roomNow(g, w)?.id === room?.id;
    const valid = () => revision === rev && state.open && state.view === 'scene' && !SAVE.readOnly &&
        game() === g && currentChatId() === chatId && sameRoom() && chat().length === length &&
        (entry || (length === id + 1 && chat()[id] === m && m.mes === original)) && cfg(g).encounters === c;
    if (!c || !valid() || (entry && !currentRoom(g, w)))
        return;
    const candidates = arrivals ?? (entry ? sceneHere(g, w).map(r => r.avatar) : [speaker]);
    const rulesFor = (a) => !g.cast[a] || (entry && isWith(g, a)) ? [] :
        matches(g, w, a).filter(r => arrivals ? r.trigger === 'arrival' : r.trigger === 'both' || (r.trigger ?? 'conversation') === (entry ? 'entry' : 'conversation'));
    const pool = candidates.flatMap(a => rulesFor(a).map(rule => ({ a, rule })));
    if (!pool.length)
        return;
    if (turn)
        checked.add(turn);
    if (random() * 100 >= c.chance)
        return;
    while (pool.length) {
        const { a, rule } = pool.splice(Math.floor(random() * pool.length), 1)[0];
        const media = await encounterMedia(a, rule.media);
        if (!valid())
            return;
        if (!media)
            continue;
        const alive = () => valid() && rulesFor(a).includes(rule) &&
            (!requiredActions(rule).length || activeAction(g, w) === started);
        if (!alive())
            return;
        const name = g.cast[a].name, player = me();
        const fill = (s) => s.replaceAll('{character}', () => name).replaceAll('{{user}}', () => player);
        const personality = String(charOf(a)?.personality ?? '').slice(0, 700);
        const recent = arrivals ? 'The player was already in this room. ' + name + ' just walked in. Do not reverse their roles.' : entry ? 'The player just entered this room. The character was already here. No conversation has started.' : sceneHistory(chat().slice(Math.max(0, id - 3), id + 1), a).map(x => String(x.name) + ': ' + String(x.mes).slice(-500)).join('\n');
        const prompt = `Location: ${placeOf(g, w, loc)?.name ?? loc}${room ? ', ' + room.name : ''}. Character: ${name}. Outfit: ${clothes(g, w, a) || 'usual clothes'}. Player: ${player}.${started && requiredActions(rule).length ? " Current player action: " + started.a.label : ""}
Character personality: ${personality}
Scene context:
${recent}
Event chosen by the game: ${fill(rule.prompt)}
Describe the event and ${name}'s immediate reaction in 2–4 sentences. Stop before ${player} responds. ${aiLangNote()}`;
        const out = (await quiet(prompt, 220, 'Narrate a brief non-graphic romantic comedy moment between adults. Respect privacy and boundaries. Return only narrative prose, no commands, tags, choices or player actions.')).replace(/<[^>]*>/g, '').replace(/[{}|]/g, '').trim();
        if (!out || !alive())
            return;
        await narratorLine(out);
        if (revision !== rev || game() !== g || currentChatId() !== chatId || !sameRoom() || !adultOn(g) || !c.enabled || !state.open || state.view !== 'scene')
            return;
        if (SAVE.readOnly || !chat().slice(length).some(m => m.extra?.mundi_narrator))
            return;
        applyCharacter(g, w, a, rule.character);
        record(c, nowAbs(g));
        saveGame();
        pending = { g, loc, room: room?.id, name: rule.name, slot: rule.side, choices: rule.choices.split(/\r?\n/).map(x => fill(x.trim())).filter(Boolean) };
        if (!await show(a, rule.media, rule.side, undefined, media))
            toast('Event media no longer available.', 'warn');
        notify();
        return;
    }
}
