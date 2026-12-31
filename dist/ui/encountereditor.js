import { adultOn, cfg, esc, game, notify, saveGame, toast } from '../core/store.js';
import { getWorld } from '../core/world.js';
import { gendersOf } from '../sim/gender.js';
import { defaults, requiredActions, roomOptions } from '../sim/encounters.js';
import { ACT, INPUT } from './reg.js';
import { characterPanel, editCharacter } from './characterpanel.js';
import { normalizeCharacterRule } from '../sim/characterfx.js';
let draft;
const blank = () => ({ enabled: true, name: '', media: '', gender: '', outfits: '', places: [], side: 'right', prompt: '', choices: '' });
const triggers = { conversation: 'Conversation', entry: 'Room entry', both: 'Both (conversation + room entry)', arrival: 'Character enters' };
const shower = () => ({
    ...blank(), name: 'Occupied bathroom', media: 'shower_surprise', trigger: 'entry',
    allHomes: true, homeRooms: ['bath'],
    prompt: '{{user}} opens the bathroom door just as {character} is taking a shower behind the curtain. The running water stops. Show their surprised reaction and give the player a chance to respond.',
    choices: 'I apologize and close the door.\nI step outside and offer to come back later.',
});
const walkIn = () => ({
    ...blank(), name: 'Unexpected visitor', media: 'shower_walkin', trigger: 'arrival', playerActions: ['shower'],
    allHomes: true, homeRooms: ['bath'],
    prompt: '{{user}} is already showering behind the curtain when {character} opens the bathroom door. Hearing the water, {character} apologizes and turns away. Pause for {{user}} to respond.',
    choices: 'I call out that the bathroom is occupied.\nI ask {character} to close the door.\nI let {character} know I will be out in a minute.',
});
const beach = (w) => ({
    ...blank(), name: 'A wave catches the strap', gender: gendersOf(w).find(x => x.id === 'woman')?.id ?? '',
    media: 'beach_mishap', outfits: 'swimwear, swimsuit, bikini, swim',
    places: w.places.filter(p => /beach|seaside|seashore/i.test(p.name)).map(p => p.id),
    prompt: 'A wave catches {character} by surprise and her swimsuit top slips loose. She covers herself and secures it. Show her immediate reaction and pause for {{user}}.',
    choices: 'I turn away to give {character} privacy.\nI offer {character} my towel.\nI ask {character} if she is okay.',
});
const option = (v, name, selected) => `<option value="${esc(v)}" ${selected ? 'selected' : ''}>${esc(name)}</option>`;
const check = (id, label, on) => `<label class="mu-check"><input type="checkbox" data-input="ec-${id}" ${on ? 'checked' : ''}>${esc(label)}</label>`;
export function encounterEditor(g, w) {
    if (!adultOn(g))
        return '<p>Adult content is off.</p>';
    const c = cfg(g).encounters ?? defaults();
    if (draft?.g !== g)
        draft = undefined;
    const rooms = roomOptions(g, w);
    if (!draft)
        return `<section class="mu-wc-sec mu-ec"><h3>Ecchi events</h3>
        <p>For this save only. Mundi checks for matching characters and media on a reply, when you enter a room or when someone joins you. The AI narrates the selected event.</p>
        ${check('enable', 'Enable for this adult cast (player and participants 18+)', c.enabled)}
        <div class="mu-row"><label>Frequency<select data-input="ec-chance">${[[3, 'Rare'], [10, 'Occasional'], [25, 'Frequent'], [100, 'Every eligible trigger']].map(([v, n]) => option(String(v), n + ' · ' + v + '%', c.chance === v)).join('')}</select></label>
        <label>Cooldown (game minutes)<input type="number" min="0" max="1440" data-input="ec-cooldown" value="${c.cooldown}"></label>
        <label>Daily maximum<input type="number" min="1" max="100" data-input="ec-limit" value="${c.limit}"></label></div>
        <div class="mu-row"><button class="mu-primary" data-act="ec-edit">+ New event</button><button data-act="ec-edit" data-beach="1">Use beach example</button><button data-act="ec-edit" data-shower="1">Use shower example</button><button data-act="ec-edit" data-walkin="1">Use walk-in example</button></div>
        ${c.rules.map((r, i) => `<div class="mu-row"><button data-act="ec-edit" data-i="${i}">Edit · ${esc(r.name)}</button>
        <small>${r.enabled ? '' : 'Paused · '}${triggers[r.trigger ?? 'conversation']} · ${esc(r.media)}${requiredActions(r).length ? " · During " + esc(requiredActions(r).join(", ")) : ""} · ${r.allHomes ? 'All houses and apartments' + (r.homeRooms?.length ? ' · ' + esc(r.homeRooms.map(k => rooms.get(k) ?? k).join(', ')) : '') + (r.places.length ? ' + ' + r.places.length : '') : r.places.length ? r.places.length + ' locations' : 'Anywhere'}</small></div>`).join('')}</section>`;
    const r = draft.rule;
    const selected = requiredActions(r);
    const query = draft.search?.trim().toLowerCase() ?? '';
    const actions = new Map(w.actions.filter(a => a.minutes > 0 && !a.outing)
        .sort((a, b) => a.label.localeCompare(b.label)).map(a => [a.id, a.label + ' (' + a.id + ')']));
    for (const id of selected)
        if (!actions.has(id))
            actions.set(id, id + ' (unavailable)');
    const places = new Map(w.places.map(p => [p.id, p.name]));
    if (!places.has(g.player.loc))
        places.set(g.player.loc, 'Current location');
    const field = (k, label) => `<label>${label}<input data-input="ec-field" data-k="${k}" data-focus="ec-${k}" value="${esc(r[k])}"></label>`;
    return `<section class="mu-wc-sec mu-ec"><h3>${draft.index < 0 ? 'New event' : 'Edit event'}</h3>
        <label>Trigger<select data-input="ec-field" data-k="trigger">${Object.entries(triggers).map(([v, n]) => option(v, n, (r.trigger ?? 'conversation') === v)).join('')}</select></label>
        <fieldset><legend>Required player action</legend>
        <small>Leave empty for any activity, including idle. Otherwise one selected action must be in progress. Use Character enters for walk-ins.</small>
        <input data-input="ec-search" data-focus="ec-search" placeholder="Find a timed action by name or ID" value="${esc(draft.search ?? '')}">
        <div class="mu-ec-places">${[...actions].filter(([id, label]) => selected.includes(id) || label.toLowerCase().includes(query)).map(([id, label]) => `<label class="mu-check"><input type="checkbox" data-input="ec-action" value="${esc(id)}" ${selected.includes(id) ? 'checked' : ''}>${esc(label)}</label>`).join('') || 'No matching actions'}</div></fieldset>
        <small>Room entry checks who is there when you arrive. Character enters checks newcomers while you stay put. Both directions exclude companions following you. Gender, outfit and media refer to the NPC.</small>
        ${characterPanel('ec', r.character)}
        ${check('active', 'Active', r.enabled)}${field('name', 'Event name')}${field('media', 'Event label or video filename')}
        <small>Example: beach_mishap uses event_beach_mishap.webp and its matching video. For a standalone video, enter beach_mishap.webm. Missing media skips the event.</small>
        <div class="mu-row"><label>Gender<select data-input="ec-field" data-k="gender">${option('', 'Any', !r.gender)}${gendersOf(w).map(x => option(x.id, x.name, x.id === r.gender)).join('')}</select></label>
        <label>Popup<select data-input="ec-field" data-k="side">${option('left', 'Left', r.side === 'left')}${option('right', 'Right', r.side === 'right')}</select></label></div>
        ${field('outfits', 'Outfit folders · comma separated')}<small>Blank matches any outfit. Use default for usual clothes.</small>
        ${check('anywhere', 'Anywhere', draft.anywhere)}
        ${draft.anywhere ? '' : check('homes', 'All houses and apartments', !!r.allHomes)}
        ${!draft.anywhere && r.allHomes ? `<fieldset><legend>Rooms in any home</legend>
        <small>Leave all unchecked for any room. A room filter requires a matching room. Additional public locations below still apply.</small>
        <div class="mu-ec-places" data-keep="ec-rooms">${[...rooms].map(([id, n]) => `<label><input type="checkbox" data-input="ec-room" value="${esc(id)}" ${r.homeRooms?.includes(id) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}</div></fieldset>` : ''}
        ${draft.anywhere ? '' : `<div class="mu-ec-places" data-keep="ec-places">${[...places].map(([id, n]) => `<label><input type="checkbox" data-input="ec-place" value="${esc(id)}" ${r.places.includes(id) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}</div>`}
        <label>What happens<textarea rows="4" data-focus="ec-prompt" data-input="ec-field" data-k="prompt">${esc(r.prompt)}</textarea></label>
        <label>Player responses · one per line<textarea rows="4" data-focus="ec-choices" data-input="ec-field" data-k="choices">${esc(r.choices)}</textarea></label>
        <small>Use {character} and {{user}}. Responses go into the message box for review.</small>
        <div class="mu-row"><button class="mu-primary" data-act="ec-save">Save event</button><button data-act="ec-cancel">Cancel</button>
        ${draft.index >= 0 ? '<button data-act="ec-remove">Delete event</button>' : ''}</div></section>`;
}
function config() {
    const g = game();
    if (g && adultOn(g))
        return cfg(g).encounters ??= defaults();
}
INPUT['ec-enable'] = el => { const c = config(); if (c) {
    c.enabled = el.checked;
    saveGame();
} };
for (const k of ['chance', 'cooldown', 'limit'])
    INPUT['ec-' + k] = el => {
        const c = config();
        if (c && el.value !== '' && el.validity.valid) {
            c[k] = Number(el.value);
            saveGame();
        }
    };
ACT['ec-edit'] = el => {
    const g = game(), w = g && getWorld(g.world), c = config();
    if (!g || !w || !c)
        return;
    const index = Number(el.dataset.i ?? -1);
    const rule = index >= 0 ? structuredClone(c.rules[index]) : el.dataset.walkin ? walkIn() : el.dataset.shower ? shower() : el.dataset.beach ? beach(w) : blank();
    rule.playerActions = [...requiredActions(rule)];
    draft = { g, index, rule, anywhere: !el.dataset.beach && !rule.allHomes && !rule.places.length };
    notify();
};
INPUT['ec-field'] = el => {
    const k = el.dataset.k;
    if (draft && (k === 'name' || k === 'media' || k === 'gender' || k === 'outfits' || k === 'prompt' || k === 'choices'))
        draft.rule[k] = el.value;
    if (draft && k === 'trigger' && (el.value === 'arrival' || el.value === 'entry' || el.value === 'both' || el.value === 'conversation'))
        draft.rule.trigger = el.value;
    if (draft && k === 'side')
        draft.rule.side = el.value === 'left' ? 'left' : 'right';
};
INPUT['ec-search'] = el => { if (draft) {
    draft.search = el.value;
    notify();
} };
INPUT['ec-action'] = el => {
    if (!draft)
        return;
    const ids = new Set(draft.rule.playerActions);
    if (el.checked)
        ids.add(el.value);
    else
        ids.delete(el.value);
    draft.rule.playerActions = [...ids];
    notify();
};
INPUT['ec-character'] = el => { if (draft)
    editCharacter(draft.rule, el); };
INPUT['ec-active'] = el => { if (draft)
    draft.rule.enabled = el.checked; };
INPUT['ec-anywhere'] = el => { if (draft) {
    draft.anywhere = el.checked;
    notify();
} };
INPUT['ec-homes'] = el => { if (draft) {
    draft.rule.allHomes = el.checked;
    notify();
} };
INPUT['ec-room'] = el => {
    if (!draft)
        return;
    const types = new Set(draft.rule.homeRooms);
    if (el.checked)
        types.add(el.value);
    else
        types.delete(el.value);
    draft.rule.homeRooms = [...types];
};
INPUT['ec-place'] = el => {
    if (!draft)
        return;
    const ids = new Set(draft.rule.places);
    if (el.checked)
        ids.add(el.value);
    else
        ids.delete(el.value);
    draft.rule.places = [...ids];
};
ACT['ec-cancel'] = () => { draft = undefined; notify(); };
ACT['ec-remove'] = () => {
    const c = config();
    if (!draft || draft.g !== game() || !c || draft.index < 0 || !confirm('Delete this rule? Media files will stay in place.'))
        return;
    c.rules.splice(draft.index, 1);
    draft = undefined;
    saveGame();
    notify();
};
ACT['ec-save'] = () => {
    const c = config();
    if (!draft || !c || draft.g !== game())
        return;
    const r = draft.rule;
    if (!r.name.trim() || !r.media.trim() || !r.prompt.trim() || !r.choices.trim())
        return toast('Enter a name, media, narration and at least one response.', 'warn');
    if (!draft.anywhere && !r.allHomes && !r.places.length)
        return toast('Choose a location or select Anywhere.', 'warn');
    try {
        r.character = normalizeCharacterRule(r.character);
    }
    catch (e) {
        return toast(String(e), 'warn');
    }
    if (draft.anywhere) {
        r.places = [];
        delete r.allHomes;
    }
    if (!r.allHomes)
        delete r.homeRooms;
    r.media = r.media.trim();
    c.rules[draft.index < 0 ? c.rules.length : draft.index] = r;
    draft = undefined;
    saveGame();
    notify();
};
