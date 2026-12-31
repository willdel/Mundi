import { settings, saveSettings, game, cfg, saveGame, esc, notify, toast } from '../core/store.js';
import { ACT, INPUT } from './reg.js';
import { ctx } from '../st/bridge.js';
import { adultOn, nowAbs } from '../core/store.js';
import { getWorld } from '../core/world.js';
import { workingAt } from '../sim/people.js';
import { clothes, currentRoom, roomOptions, roomType } from '../sim/encounters.js';
import { isHome } from '../sim/places.js';
import { gendersOf, genderOf } from '../sim/gender.js';
import { isMinor } from '../sim/family.js';
import { meters } from '../sim/adultmeters.js';
import { intimacyReady } from '../sim/intimacy.js';
import { YOU } from '../sim/rel.js';
import { SAVE } from '../core/store.js';
import { activeStatuses } from '../core/world.js';
import { actionsHere, applyActionBase, money, tooTired } from '../sim/needs.js';
import { advance } from '../sim/time.js';
import { characterPanel, editCharacter } from './characterpanel.js';
import { normalizeCharacterRule, characterEligible, hasChanges } from '../sim/characterfx.js';
function validateTerms(t) {
    if (!t || typeof t !== 'object' || Array.isArray(t))
        throw Error('Invalid interaction effects.');
    if (t.link !== undefined) {
        if (typeof t.link !== 'string' || !t.link.trim())
            throw Error('Choose a Thing to Do.');
        return { link: t.link };
    }
    const { cost = 0, minutes = 0, effects = {} } = t;
    if (!Number.isSafeInteger(cost) || cost < 0)
        throw Error('Enter a nonnegative whole price.');
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)
        throw Error('Duration must be 0–1440 minutes.');
    if (!effects || typeof effects !== 'object' || Array.isArray(effects))
        throw Error('Invalid effects.');
    const entries = Object.entries(effects).filter(([, v]) => v !== 0);
    if (entries.some(([k, v]) => !k || k in Object.prototype || !Number.isFinite(v)))
        throw Error('Invalid stat change.');
    return cost || minutes || entries.length ? { cost, minutes, effects: Object.fromEntries(entries) } : undefined;
}
function summary(g, w, a) {
    const stats = activeStatuses(w, g);
    return [a.cost ? money(w, a.cost) : '', a.minutes ? a.minutes + ' min' : '',
        ...Object.entries(a.effects ?? {}).filter(([, v]) => v).map(([id, v]) => (v > 0 ? '+' : '') + v + ' ' + (stats.find(s => s.id === id)?.name ?? id))].filter(Boolean).join(' · ');
}
export function quote(x) {
    const g = game(), w = g && getWorld(g.world), t = x.terms;
    if (!t || !g || !w)
        return;
    const a = t.link ? actionsHere(g, w).find(a => a.id === t.link && !a.outing && !a.private && !a.risk) :
        { id: 'interaction', label: x.label, name: x.label, cost: t.cost ?? 0, minutes: t.minutes ?? 0, effects: t.effects ?? {} };
    if (!a)
        return;
    return { g, w, a, details: summary(g, w, a) };
}
export function settle(x, before) {
    const q = quote(x);
    if (!q || !before || before.g !== q.g || before.details !== q.details || blocked(x, q))
        return false;
    const { g, w, a } = q;
    applyActionBase(g, w, a);
    if (a.minutes > 0)
        advance(g, w, a.minutes).forEach(m => toast(m, 'warn'));
    saveGame();
    toast([x.label, q.details].filter(Boolean).join(' · '), 'info');
    return true;
}
function termsEditor(g, t) {
    const w = getWorld(g.world);
    if (!w)
        return '';
    const choices = w.actions.filter(a => !a.outing && !a.private && !a.risk && (!a.adult || adultOn(g))).sort((a, b) => a.label.localeCompare(b.label));
    const linked = choices.find(a => a.id === t.link);
    const number = (k, label, n, id = '') => `<label>${esc(label)}<input data-input="ix-number" type="number" ${id ? 'step="any"' : 'min="0" step="1"'} data-k="${k}" data-id="${esc(id)}" data-focus="ix-${k}-${esc(id)}" value="${n}"></label>`;
    const stats = new Map(activeStatuses(w, g).map(s => [s.id, s.name]));
    for (const id of Object.keys(t.effects ?? {}))
        if (!stats.has(id))
            stats.set(id, id + ' (inactive)');
    return `<fieldset><legend>Cost, time and player stats</legend>
    <label>Use settings from<select data-input="ix-link"><option value="">Custom interaction</option>
    ${t.link && !linked ? `<option selected value="${esc(t.link)}">Unavailable · ${esc(t.link)}</option>` : ''}
    ${choices.map(a => `<option value="${esc(a.id)}" ${a === linked ? 'selected' : ''}>${esc(a.label)} (${esc(a.id)})</option>`).join('')}</select></label>
    ${t.link ? `<p>${linked ? 'Base values · ' + esc(summary(g, w, linked) || 'No cost or changes') : 'Choose another action.'}</p>
    <small>Requires the action to be available here. Uses its local price, duration and base effects only. No rolls, rewards or separate activity.</small>` :
        `<div class="mu-row">${number('cost', 'Price', t.cost ?? 0)}${number('minutes', 'Game minutes', t.minutes ?? 0)}</div>
    <small>Positive values increase a stat. Negative values decrease it.</small>
    <div class="mu-row">${[...stats].map(([id, name]) => number('effects', name, t.effects?.[id] ?? 0, id)).join('')}</div>`}
    <small>Applied on acceptance with AI response options, otherwise when the player message posts.</small></fieldset>`;
}
INPUT['ix-link'] = el => {
    if (!draft)
        return;
    const t = draft.item.terms ??= {};
    if (el.value)
        t.link = el.value;
    else
        delete t.link;
    notify();
};
INPUT['ix-number'] = el => {
    if (!draft)
        return;
    const t = draft.item.terms ??= {}, k = el.dataset.k, id = el.dataset.id;
    const n = el.validity?.badInput ? NaN : Number(el.value);
    if (k === 'effects' && id && !(id in Object.prototype))
        (t.effects ??= {})[id] = n;
    if (k === 'cost' || k === 'minutes')
        t[k] = n;
};
const defaults = 'Hug | hug | I hug {character}.\nKiss | kiss | I kiss {character}.\nDance | dance | I invite {character} to dance with me.';
const legacy = () => ctx().extensionSettings?.vn_npc_sprites;
const sets = ['jobs', 'places', 'rooms', 'people', 'genders', 'outfits'];
const flags = ['duty', 'homes', 'adult', 'intimate'];
const amounts = ['money', 'energy', 'lust'];
function validateRules(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw Error('Invalid requirements.');
    const out = {};
    for (const k of Object.keys(raw)) {
        if (![...sets, ...flags, ...amounts].some(v => v === k))
            throw Error('Unsupported requirement ' + k);
    }
    for (const k of sets) {
        const a = raw[k];
        if (a === undefined)
            continue;
        if (!Array.isArray(a) || a.some(s => typeof s !== 'string' || !s.trim()))
            throw Error('Invalid ' + k);
        if (a.length)
            out[k] = [...new Set(a)];
    }
    for (const k of flags) {
        if (raw[k] !== undefined && typeof raw[k] !== 'boolean')
            throw Error('Invalid ' + k);
        if (raw[k])
            out[k] = true;
    }
    for (const k of amounts) {
        const n = raw[k];
        if (n === undefined)
            continue;
        if (k === 'lust' && n > 100)
            throw Error('NPC Lust must be between 0 and 100.');
        if (!Number.isFinite(n) || n < 0)
            throw Error('Invalid minimum ' + k);
        if (n)
            out[k] = n;
    }
    return out;
}
export function relevant(g, who, r) {
    if (!r || !Object.keys(r).length)
        return true;
    const w = g && getWorld(g.world);
    if (!g || !w)
        return false;
    const npc = g.cast[who], loc = g.player.loc;
    if (r.adult && (!npc || !adultOn(g) || isMinor(g, YOU) || isMinor(g, who)))
        return false;
    if (r.intimate || r.lust) {
        const profile = npc && meters(g, w, who);
        if (!profile || profile.lust < (r.lust ?? 0))
            return false;
        if (r.intimate && intimacyReady(g, who, npc.name).lean !== 'yes')
            return false;
    }
    if (r.people?.length && !r.people.includes(who))
        return false;
    if (r.genders?.length && !r.genders.includes(genderOf(g, who) ?? ''))
        return false;
    if (r.jobs?.length && !r.jobs.includes(npc?.occupation ?? ''))
        return false;
    if (r.duty && (!npc || workingAt(g, w, npc, nowAbs(g)) !== loc))
        return false;
    if (r.homes || r.places?.length || r.rooms?.length) {
        const room = currentRoom(g, w);
        if ((r.homes || r.places?.length) && !r.places?.includes(loc) && !(r.homes && (isHome(loc) || room)))
            return false;
        if (r.rooms?.length && (!room || !r.rooms.includes(roomType(room))))
            return false;
    }
    if (r.outfits?.length) {
        const current = (clothes(g, w, who) || 'default').toLowerCase();
        if (!r.outfits.some(o => o.toLowerCase() === current))
            return false;
    }
    return true;
}
export function blocked(x, q = quote(x)) {
    const g = game(), r = x.rules;
    if ((x.response || hasChanges(x.character)) && SAVE.readOnly)
        return 'Read-only save';
    if (x.terms) {
        if (SAVE.readOnly || !q)
            return 'Action unavailable here';
        const { g, w, a } = q;
        if (g.player.money < a.cost)
            return 'Requires ' + money(w, a.cost);
        const active = activeStatuses(w, g);
        if (!x.terms.link && Object.keys(a.effects).some(id => !active.some(s => s.id === id)))
            return 'Stat unavailable in this world';
        const tired = tooTired(g, w, Object.fromEntries(Object.entries(a.effects).map(([id, v]) => [id, -v])), x.label);
        if (tired)
            return tired;
    }
    if (r?.money && (g?.player.money ?? 0) < r.money)
        return 'Requires ' + r.money + ' money';
    if (r?.energy && (g?.player.stats.energy ?? 0) < r.energy)
        return 'Requires ' + r.energy + ' energy';
    return '';
}
function requirements(g, r) {
    const w = getWorld(g.world);
    if (!w)
        return '';
    function choices(k, title, opts) {
        const names = new Map(opts);
        for (const id of r[k] ?? [])
            if (!names.has(id))
                names.set(id, id + ' (unavailable)');
        return `<fieldset><legend>${title}</legend><div class="mu-ec-places" data-keep="ix-${k}">${[...names].sort((a, b) => a[1].localeCompare(b[1])).map(([id, label]) => `<label><input type="checkbox" data-input="ix-rule" data-k="${k}" value="${esc(id)}" ${r[k]?.includes(id) ? 'checked' : ''}> ${esc(label)}</label>`).join('') || '<small>None available</small>'}</div></fieldset>`;
    }
    const flag = (k, title) => `<label class="mu-check"><input type="checkbox" data-input="ix-rule" data-k="${k}" ${r[k] ? 'checked' : ''}>${title}</label>`;
    return `<h4>Availability</h4><small>Empty means unrestricted. Choose any match within a list. All lists must match. Global rules use this world's IDs.</small>
    ${flag('adult', 'Adult content only')}
    ${flag('intimate', 'Intimate action')}
    <small>Requires adult content and the character’s “Before getting intimate, they need” conditions. This only unlocks the request.</small>
    <label>Minimum NPC Lust (optional, 0–100)<input type="number" min="0" max="100" data-input="ix-rule" data-k="lust" data-focus="ix-lust" value="${r.lust ?? ''}"></label>
    <small>A positive Lust minimum also requires adult content. Leave blank to use no Lust threshold.</small>
    ${choices('jobs', 'NPC occupation', w.occupations.map(o => [o.id, o.name]))}
    ${flag('duty', 'Only on duty at their workplace')}
    ${choices('places', 'Locations', w.places.map(p => [p.id, p.name]))}
    ${flag('homes', 'Include all houses and apartments')}
    ${choices('rooms', 'Room types', [...roomOptions(g, w)])}
    ${choices('people', 'Specific characters', Object.values(g.cast).map(p => [p.avatar, p.name]))}
    ${choices('genders', 'NPC gender', gendersOf(w).map(p => [p.id, p.name]))}
    <label>NPC outfit folders, comma-separated<input data-input="ix-rule" data-k="outfits" data-focus="ix-outfits" placeholder="Uniform, Dancer, default" value="${esc(r.outfits?.join(', ') ?? '')}"></label>
    <small>Minimums only check availability. No payment or energy is deducted.</small>
    <div class="mu-row">${amounts.filter(k => k !== 'lust').map(k => `<label>Minimum ${k}<input type="number" min="0" data-input="ix-rule" data-k="${k}" data-focus="ix-${k}" value="${r[k] ?? ''}"></label>`).join('')}</div>`;
}
INPUT['ix-rule'] = el => {
    if (!draft)
        return;
    const r = draft.item.rules ??= {};
    const key = el.dataset.k;
    if (key === 'outfits') {
        r.outfits = el.value.split(',').map(s => s.trim()).filter(Boolean);
        return;
    }
    for (const k of flags)
        if (key === k)
            r[k] = el.checked;
    for (const k of amounts)
        if (key === k)
            r[k] = Number(el.value);
    for (const k of sets)
        if (key === k) {
            const ids = new Set(r[k]);
            if (el.checked)
                ids.add(el.value);
            else
                ids.delete(el.value);
            r[k] = [...ids];
        }
};
function neighbor(items, i, step) {
    for (let j = i + step; j >= 0 && j < items.length; j += step)
        if (items[j].category === items[i]?.category)
            return j;
    return -1;
}
for (const step of [-1, 1])
    ACT[step < 0 ? 'ix-up' : 'ix-down'] = el => {
        if (!owner || owner !== game() || draft || search)
            return;
        const items = [...list(owner)], i = Number(el.dataset.i), j = neighbor(items, i, step);
        if (j < 0)
            return;
        [items[i], items[j]] = [items[j], items[i]];
        commit(owner, items);
    };
function definitions() {
    const prefs = settings();
    if (prefs.spriteInteractions === undefined && typeof legacy()?.interactionDefinitions === 'string') {
        prefs.spriteInteractions = legacy().interactionDefinitions;
        saveSettings();
    }
    return prefs.spriteInteractions ?? defaults;
}
export function interactions(text) {
    return text.split(/\r?\n/).flatMap(line => {
        const [label, image, ...rest] = line.split('|').map(s => s.trim());
        const template = rest.join(' | ');
        return label && !label.startsWith('#') && image && template.includes('{character}') ? [{ label, image, template }] : [];
    });
}
export function globalItems() {
    const s = settings();
    if (!s.interactionLibrary) {
        s.interactionLibrary = interactions(definitions()).map(x => ({ ...x, category: 'General', enabled: true }));
        saveSettings();
    }
    return s.interactionLibrary;
}
export function available(who) {
    const g = game();
    const w = g && getWorld(g.world);
    const shared = globalItems();
    const personal = g ? cfg(g).interactionLibrary ?? [] : [];
    // Save-specific entries can override or hide a global entry of the same name.
    const keys = new Set(personal.map(x => JSON.stringify([x.category, x.label])));
    return [...shared.filter(x => !keys.has(JSON.stringify([x.category, x.label]))), ...personal].filter(x => x.enabled && (!who || (relevant(g, who, x.rules) && characterEligible(g, w, who, x.character))));
}
import { changes } from '../sim/characterfx.js';
const responseFlags = { canDecline: 'Allow AI refusal', silent: 'Silent request (hide player message)', requireMedia: 'Require matching event media' };
const prompts = { instructions: 'Narration instructions', accept: 'On acceptance', decline: 'On refusal' };
function responseSettings(raw, image) {
    if (raw === undefined)
        return;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw Error('Invalid response settings.');
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        if (key === 'refused') {
            const effects = normalizeCharacterRule(value);
            if (Object.keys(value).some(k => !Object.hasOwn(changes, k)))
                throw Error('Invalid refusal effect.');
            if (effects && raw.canDecline)
                out.refused = effects;
        }
        else if (Object.hasOwn(responseFlags, key) && typeof value === 'boolean') {
            if (value)
                Object.assign(out, { [key]: true });
        }
        else if (Object.hasOwn(prompts, key) && typeof value === 'string') {
            if (value.trim() && (key !== 'decline' || raw.canDecline))
                Object.assign(out, { [key]: value.trim() });
        }
        else
            throw Error('Invalid response setting ' + key);
    }
    if (out.requireMedia && !image)
        throw Error('Choose an event before requiring matching media.');
    return Object.keys(out).length ? out : undefined;
}
function responsePanel(r = {}) {
    return `<fieldset><legend>AI response</legend>
    <small>Leave blank for normal chat. Setting any option uses a single character reply. Only acceptance applies the main effects, cost, time and popup.</small>
    ${Object.entries(responseFlags).map(([k, label]) => `<label><input type="checkbox" data-input="ix-response" data-k="${k}" ${r[k] ? 'checked' : ''}> ${label}</label>`).join('')}
    ${Object.entries(prompts).map(([k, label]) => k === 'decline' && !r.canDecline ? '' : `<label>${label}<textarea data-input="ix-response" data-k="${k}" data-focus="ix-response-${k}">${esc(r[k] ?? '')}</textarea></label>`).join('')}
    ${r.canDecline ? `<strong>Effects on refusal only</strong><div class="mu-row">${Object.entries(changes).map(([k, label]) => `<label>${label}<input type="number" step="any" min="-100" max="100" data-input="ix-refusal" data-k="${k}" placeholder="0" value="${r.refused?.[k] ?? ''}"></label>`).join('')}</div>` : ''}
    </fieldset>`;
}
INPUT['ix-response'] = el => {
    const k = el.dataset.k;
    if (!draft || !k)
        return;
    const r = draft.item.response ??= {};
    if (Object.hasOwn(responseFlags, k)) {
        Object.assign(r, { [k]: el.checked });
        if (k === 'canDecline')
            notify();
    }
    else if (Object.hasOwn(prompts, k))
        Object.assign(r, { [k]: el.value });
};
INPUT['ix-refusal'] = el => {
    const k = el.dataset.k;
    if (draft && k && Object.hasOwn(changes, k))
        Object.assign((draft.item.response ??= {}).refused ??= {}, { [k]: Number(el.value) });
};
function clean(x) {
    if (!x || typeof x.enabled !== 'boolean' || [x.label, x.category, x.template, x.image].some(v => typeof v !== 'string'))
        throw Error('Invalid interaction fields.');
    const label = x.label.trim(), category = x.category.trim(), template = x.template.trim(), image = x.image.trim();
    if (!label || !category || !template)
        throw Error('Enter a name, category and player message.');
    if (/[\\/:*?"<>|]/.test(image) || image === '.' || image === '..')
        throw Error('Use an event label or filename without a path.');
    const rules = x.rules === undefined ? {} : validateRules(x.rules);
    const terms = x.terms === undefined ? undefined : validateTerms(x.terms);
    const character = normalizeCharacterRule(x.character);
    if (x.memory !== undefined && !['off', 'routine', 'important', 'milestone'].includes(x.memory))
        throw Error('Invalid memory setting.');
    const response = responseSettings(x.response, image);
    return { label, category, template, image, ...(x.memory ? { memory: x.memory } : {}), ...(response ? { response } : {}), enabled: x.enabled, ...(character ? { character } : {}), ...(terms ? { terms } : {}), ...(Object.keys(rules).length ? { rules } : {}) };
}
export function mergeLibrary(current, text) {
    const data = JSON.parse(text);
    if (data?.format !== 'mundi-interactions-v1' || !Array.isArray(data.items))
        throw Error('Choose a Mundi interactions v1 file.');
    const result = [...current];
    for (const item of data.items.map(clean)) {
        if (!result.some(x => x.label === item.label && x.category === item.category))
            result.push(item);
    }
    return result;
}
let owner, local = false, search = '';
let draft;
const list = (g) => local ? cfg(g).interactionLibrary ?? [] : globalItems();
function commit(g, items) {
    if (local) {
        cfg(g).interactionLibrary = items;
        saveGame();
    }
    else {
        settings().interactionLibrary = items;
        saveSettings();
    }
    draft = undefined;
    notify();
}
const btn = (act, text, i = -1) => `<button data-act="ix-${act}" data-i="${i}">${esc(text)}</button>`;
export function interactionTab(g) {
    if (owner !== g) {
        owner = g;
        draft = undefined;
        local = false;
        search = '';
    }
    const items = list(g), scope = local ? 'This save' : 'Global';
    const categories = [...new Set(items.map(x => x.category))].sort();
    if (draft) {
        const x = draft.item;
        const field = (k, name) => `<label>${name}<input data-input="ix-field" data-focus="ix-${k}" data-k="${k}" value="${esc(x[k])}"></label>`;
        return `<section class="mu-wc-sec mu-ec"><h3>${draft.original ? 'Edit' : 'New'} interaction · ${scope}</h3>
        ${field('label', 'Name')}${field('category', 'Category (type a new name or choose below)')}
        <div class="mu-row">${categories.map((c, i) => btn('category', c, i)).join('')}</div>
        <label>Player message<textarea rows="3" data-focus="ix-template" data-input="ix-field" data-k="template">${esc(x.template)}</textarea></label>
        <small>Use {character} for the selected character’s name. The player reviews the message before sending.</small>
        ${field('image', 'Event label or video filename (optional)')}
        <small>Use hug for event_hug.webp, or hug.webm for a video. Leave empty to send only the message.</small>
        <label>Remember interaction<select data-input="ix-memory">
        ${Object.entries({ routine: 'Routine', important: 'Important', milestone: 'Permanent milestone', off: 'Do not create a fact' }).map(([k, v]) => `<option value="${k}" ${(x.memory ?? 'routine') === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select></label><small>Records the request or confirmed outcome. Chat history is separate.</small>
        ${responsePanel(x.response)}
        ${characterPanel('ix', x.character)}
        ${termsEditor(g, x.terms ?? {})}
        ${requirements(g, x.rules ?? {})}
        <label class="mu-check"><input type="checkbox" data-input="ix-enabled" ${x.enabled ? 'checked' : ''}>Enabled</label>
        <div class="mu-row">${btn('save', 'Save')}${btn('cancel', 'Cancel')}${draft.original ? btn('delete', 'Delete') : ''}</div></section>`;
    }
    const filtered = items.map((x, i) => ({ x, i })).filter(({ x }) => (x.category + ' ' + x.label).toLowerCase().includes(search.toLowerCase()));
    return `<section class="mu-wc-sec mu-ec"><h3>Interactions · ${scope}</h3>
    <div class="mu-row">${btn('scope', 'Global', 0)}${btn('scope', 'This save', 1)}</div>
    <small>${local ? 'Only available in this save.' : 'Shared across saves. Original sprite definitions are preserved.'} Import adds new names within each category and skips conflicts. Media files stay separate.</small>
    <div class="mu-row">${btn('edit', '+ New interaction')}${btn('export', 'Export JSON')}${btn('import', 'Import JSON')}</div>
    <small>${search ? "Clear search to reorder." : "Use Up and Down to reorder within a category. Global entries appear before save entries."}</small>
    <input data-input="ix-search" data-focus="ix-search" placeholder="Search names and categories" value="${esc(search)}">
    ${[...new Set(filtered.map(({ x }) => x.category))].sort().map(c => `<h4>${esc(c)}</h4>` + filtered.filter(({ x }) => x.category === c).map(({ x, i }) => `<div class="mu-row"><b>${esc(x.label)}</b><small>${x.enabled ? '' : 'Paused · '}${esc(x.image || 'Message only')}</small> ${x.terms?.link ? ' · Linked' : x.terms ? ' · Effects' : ''}${x.rules ? ' · Conditional' : ''}${!search && neighbor(items, i, -1) >= 0 ? btn('up', '↑ Up', i) : ''}${!search && neighbor(items, i, 1) >= 0 ? btn('down', '↓ Down', i) : ''}${btn('edit', 'Edit', i)}</div>`).join('')).join('') || '<p>No matching interactions.</p>'}</section>`;
}
INPUT['ix-search'] = el => { search = el.value; notify(); };
INPUT['ix-character'] = el => { if (draft)
    editCharacter(draft.item, el); };
INPUT['ix-memory'] = el => { if (draft)
    draft.item.memory = el.value; };
INPUT['ix-enabled'] = el => { if (draft)
    draft.item.enabled = el.checked; };
INPUT['ix-field'] = el => {
    const k = el.dataset.k;
    if (draft && (k === 'label' || k === 'category' || k === 'template' || k === 'image'))
        draft.item[k] = el.value;
};
ACT['ix-scope'] = el => { local = el.dataset.i === '1'; search = ''; draft = undefined; notify(); };
ACT['ix-cancel'] = () => { draft = undefined; notify(); };
ACT['ix-category'] = el => {
    if (draft && owner)
        draft.item.category = [...new Set(list(owner).map(x => x.category))].sort()[Number(el.dataset.i)];
    notify();
};
ACT['ix-edit'] = el => {
    if (!owner || owner !== game())
        return;
    const original = list(owner)[Number(el.dataset.i)];
    draft = { original, item: original ? structuredClone(original) : { label: '', category: 'General', template: '', image: '', enabled: true } };
    notify();
};
ACT['ix-save'] = () => {
    if (!draft || !owner || owner !== game())
        return;
    try {
        const items = [...list(owner)], x = clean(draft.item), i = draft.original ? items.indexOf(draft.original) : items.length;
        if (i < 0)
            throw Error('Reopen the interaction.');
        if (items.some((v, j) => j !== i && v.category === x.category && v.label === x.label))
            throw Error('That category already has this name.');
        items[i] = x;
        search = '';
        commit(owner, items);
    }
    catch (e) {
        toast(String(e), 'warn');
    }
};
ACT['ix-delete'] = () => {
    if (draft?.original && owner && owner === game() && confirm('Delete this interaction? Media files will stay in place.'))
        commit(owner, list(owner).filter(x => x !== draft?.original));
};
ACT['ix-export'] = () => {
    if (!owner || owner !== game())
        return;
    const a = document.createElement('a');
    a.download = 'Mundi-interactions-' + (local ? 'save' : 'global') + '.json';
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ format: 'mundi-interactions-v1', items: list(owner) }, null, 2)], { type: 'application/json' }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
ACT['ix-import'] = async () => {
    const g = owner, scope = local;
    if (!g || g !== game())
        return;
    try {
        const file = await (await import('./cropper.js')).pickFile('.json,application/json');
        if (!file)
            return;
        const text = await file.text();
        if (game() !== g || owner !== g || local !== scope || draft)
            return;
        const items = list(g), merged = mergeLibrary(items, text);
        commit(g, merged);
        toast('Added ' + (merged.length - items.length) + ' interactions.', 'info');
    }
    catch (e) {
        toast(String(e), 'warn');
    }
};
