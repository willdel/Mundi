import { settings, saveSettings, game, cfg, saveGame, esc, notify, toast } from '../core/store.js';
import { ACT, INPUT } from './reg.js';
import { ctx } from '../st/bridge.js';
const defaults = 'Hug | hug | I hug {character}.\nKiss | kiss | I kiss {character}.\nDance | dance | I invite {character} to dance with me.';
const legacy = () => ctx().extensionSettings?.vn_npc_sprites;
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
export function available() {
    const g = game();
    const shared = globalItems();
    const personal = g ? cfg(g).interactionLibrary ?? [] : [];
    // Save-specific entries can override or hide a global entry of the same name.
    const keys = new Set(personal.map(x => JSON.stringify([x.category, x.label])));
    return [...shared.filter(x => !keys.has(JSON.stringify([x.category, x.label]))), ...personal].filter(x => x.enabled);
}
function clean(x) {
    if (!x || typeof x.enabled !== 'boolean' || [x.label, x.category, x.template, x.image].some(v => typeof v !== 'string'))
        throw Error('Invalid interaction fields.');
    const label = x.label.trim(), category = x.category.trim(), template = x.template.trim(), image = x.image.trim();
    if (!label || !category || !template)
        throw Error('Enter a name, category and player message.');
    if (/[\\/:*?"<>|]/.test(image) || image === '.' || image === '..')
        throw Error('Use an event label or filename without a path.');
    return { label, category, template, image, enabled: x.enabled };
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
        <label class="mu-check"><input type="checkbox" data-input="ix-enabled" ${x.enabled ? 'checked' : ''}>Enabled</label>
        <div class="mu-row">${btn('save', 'Save')}${btn('cancel', 'Cancel')}${draft.original ? btn('delete', 'Delete') : ''}</div></section>`;
    }
    const filtered = items.map((x, i) => ({ x, i })).filter(({ x }) => (x.category + ' ' + x.label).toLowerCase().includes(search.toLowerCase()));
    return `<section class="mu-wc-sec mu-ec"><h3>Interactions · ${scope}</h3>
    <div class="mu-row">${btn('scope', 'Global', 0)}${btn('scope', 'This save', 1)}</div>
    <small>${local ? 'Only available in this save.' : 'Shared across saves. Original sprite definitions are preserved.'} Import adds new names within each category and skips conflicts. Media files stay separate.</small>
    <div class="mu-row">${btn('edit', '+ New interaction')}${btn('export', 'Export JSON')}${btn('import', 'Import JSON')}</div>
    <input data-input="ix-search" data-focus="ix-search" placeholder="Search names and categories" value="${esc(search)}">
    ${[...new Set(filtered.map(({ x }) => x.category))].sort().map(c => `<h4>${esc(c)}</h4>` + filtered.filter(({ x }) => x.category === c).map(({ x, i }) => `<div class="mu-row"><b>${esc(x.label)}</b><small>${x.enabled ? '' : 'Paused · '}${esc(x.image || 'Message only')}</small>${btn('edit', 'Edit', i)}</div>`).join('')).join('') || '<p>No matching interactions.</p>'}</section>`;
}
INPUT['ix-search'] = el => { search = el.value; notify(); };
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
    draft = { original, item: original ? { ...original } : { label: '', category: 'General', template: '', image: '', enabled: true } };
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
