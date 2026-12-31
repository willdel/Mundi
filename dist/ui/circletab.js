import { esc, game, notify, residentIds, saveGame, SAVE, toast } from '../core/store.js';
import { systemOn } from '../core/world.js';
import { YOU, idOf } from '../sim/rel.js';
import { blankCircle, circleState, controls, defaults, groups, individual, kinds, limits, member, roles, saveCircle, statuses, traits } from '../sim/circles.js';
import { refreshRecall } from '../sim/prompt.js';
import { ACT, INPUT } from './reg.js';
const drafts = new WeakMap();
const name = (g, a) => a === YOU ? 'Player' : g.cast[a]?.name ?? a + ' (unavailable)';
const opts = (items, value) => Object.entries(items).map(([k, v]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(v)}</option>`).join('');
const button = (op, label, id = '') => `<button class="mu-ghost" data-act="sc-${op}" data-id="${esc(id)}">${esc(label)}</button>`;
const toggle = (input, k, label, value) => `<label class="mu-check"><input type="checkbox" data-input="sc-${input}" data-k="${k}" ${value ? 'checked' : ''}> ${esc(label)}</label>`;
const number = (label, k, n, input, i = -1, min = 0, max = 100) => `<label class="mu-field"><span>${esc(label)}</span><input type="number" min="${min}" max="${max}" step="1" data-input="sc-${input}" data-k="${k}" data-i="${i}" value="${Number.isFinite(n) ? n : ''}"></label>`;
function edit(g, c) {
    const available = [YOU, ...residentIds(g).filter(a => idOf(g, a) !== YOU)].filter(a => !c.members.some(m => m.avatar === a));
    available.sort((a, b) => a === YOU ? -1 : b === YOU ? 1 : name(g, a).localeCompare(name(g, b)));
    return `<h4>${c.id ? 'Edit' : 'New'} social circle</h4>
    <div class="mu-sc-grid"><label class="mu-field">Name<input maxlength="60" data-input="sc-name" data-focus="sc-name" value="${esc(c.name)}"></label>
    <label class="mu-field">Type<select data-input="sc-kind">${opts(kinds, c.kind)}</select></label></div>
    ${toggle('flag', 'private', 'Private circle', c.private)}
    <small>Private circles appear in contacts only for members. AI context requires the player and all listeners to belong.</small>
    ${toggle('flag', 'dynamic', 'Allow automatic recruitment when enabled for this save', c.dynamic)}
    <h4>Group traits · 0–100</h4>
    <div class="mu-sc-grid">${Object.entries(traits).map(([k, label]) => number(label, k, c[k], 'trait')).join('')}</div>
    <small>Zero activity or inclusiveness stops recruitment. Higher inclusiveness requires fewer mutual friends, with a minimum of two. Other traits are saved for future social features.</small>
    <h4>Members · ${c.members.length}</h4>
    <label class="mu-field">Add member<select data-input="sc-add"><option value="">Choose a person…</option>
    ${available.map(a => `<option value="${esc(a)}">${esc(name(g, a))}${a === YOU ? '' : ' · ' + esc(a)}</option>`).join('')}</select></label>
    <small>Only active members count. Use Former to prevent automatic rejoining. Roles and member ratings are saved independently of friendship.</small>
    ${c.members.map((m, i) => `<div class="mu-pp-sec">
        <div class="mu-sc-row"><strong data-notr>${esc(name(g, m.avatar))}</strong>${button('remove', 'Remove', m.avatar)}</div>
        <div class="mu-sc-grid">
        <label class="mu-field">Role<select data-input="sc-role" data-i="${i}">${opts(roles, m.role)}</select></label>
        <label class="mu-field">Status<select data-input="sc-status" data-i="${i}">${opts(statuses, m.status)}</select></label>
        ${Object.entries(individual).map(([k, label]) => number(label, k, m[k], 'member', i)).join('')}
        </div></div>`).join('')}
    <div class="mu-sc-row"><button class="mu-primary" data-act="sc-save">Save circle</button>${button('cancel', 'Cancel')}${c.id ? button('delete', 'Delete circle') : ''}</div>`;
}
export function circleTab(g, w) {
    const d = drafts.get(g), s = g.socialCircles?.settings ?? defaults;
    const wrap = (text) => `<fieldset class="mu-wc-sec mu-sc" ${SAVE.readOnly ? 'disabled' : ''}>${text}</fieldset>`;
    if (d && !SAVE.readOnly)
        return wrap(edit(g, d.item));
    return wrap(`<div class="mu-sc-row"><h4>Social circles · ${groups(g).length}</h4>${button('new', 'Add circle')}</div>
    <small>All groups in this save, including private NPC groups. Membership never grants access to memories.</small>
    ${groups(g).map(c => `<div class="mu-pp-sec"><div class="mu-sc-row"><strong data-notr>${esc(c.name)}</strong>${button('edit', 'Edit', c.id)}</div>
    <small>${kinds[c.kind]} · ${c.private ? 'Private' : 'Public'} · ${c.automated ? 'NPC-created' : 'Manual'} · ${c.members.filter(m => m.status === 'active').length} active</small>
    <span data-notr>${c.members.map(m => esc(name(g, m.avatar)) + (m.status === 'active' ? '' : ' (' + statuses[m.status] + ')')).join(', ')}</span></div>`).join('')}
    <h4>NPC autonomy · this save</h4>
    ${systemOn(w, 'relations') ? '' : '<strong>NPC relationships are disabled in this world. Automatic changes are paused.</strong>'}
    ${Object.entries(controls).map(([k, label]) => toggle('auto', k, label, s[k])).join('')}
    <div class="mu-sc-grid">${Object.entries(limits).map(([k, [label, , min, max]]) => number(label, k, s[k], 'limit', -1, min, max)).join('')}</div>
    <small>Settings save immediately. At most one change per check. Three mutual friends can form a private circle. Only circles with recruitment enabled can grow automatically. NPCs never add the player or change your friendships.</small>`);
}
function update() { saveGame(); refreshRecall(); notify(); }
function start(id) {
    const g = game();
    if (!g || SAVE.readOnly)
        return;
    const c = groups(g).find(x => x.id === id);
    if (id && !c)
        return;
    drafts.set(g, { item: c ? structuredClone(c) : blankCircle(), baseline: JSON.stringify(c) });
    notify();
}
ACT['sc-new'] = () => start();
ACT['sc-edit'] = el => start(el.dataset.id);
ACT['sc-cancel'] = () => { const g = game(); if (g)
    drafts.delete(g); notify(); };
ACT['sc-remove'] = el => {
    const g = game(), c = g && drafts.get(g)?.item;
    if (c && !SAVE.readOnly) {
        c.members = c.members.filter(m => m.avatar !== el.dataset.id);
        notify();
    }
};
function finish(remove) {
    const g = game(), d = g && drafts.get(g);
    if (!g || !d || SAVE.readOnly)
        return;
    const list = groups(g), i = list.findIndex(c => c.id === d.item.id);
    if (JSON.stringify(list[i]) !== d.baseline)
        return void toast('Membership changed. Cancel and reopen the circle.', 'warn');
    if (remove) {
        if (i < 0 || !confirm('Delete this circle? Individual friendships and memories will stay intact.'))
            return;
        list.splice(i, 1);
    }
    else {
        try {
            saveCircle(g, d.item);
        }
        catch (e) {
            toast(e instanceof Error ? e.message : String(e), 'warn');
            return;
        }
    }
    drafts.delete(g);
    update();
}
ACT['sc-save'] = () => finish(false);
ACT['sc-delete'] = () => finish(true);
function adjust(el, op) {
    const g = game(), k = el.dataset.k ?? '', v = el.value;
    if (!g || SAVE.readOnly)
        return;
    if (op === 'auto' && Object.hasOwn(controls, k)) {
        const s = circleState(g);
        if (!s.settings.form && !s.settings.recruit && el.checked)
            s.lastCheck = g.day;
        s.settings[k] = el.checked;
        saveGame();
        return;
    }
    if (op === 'limit' && Object.hasOwn(limits, k)) {
        const key = k, [, fallback, min, max] = limits[key];
        const n = v === '' ? fallback : Math.min(max, Math.max(min, Math.round(Number(v))));
        if (Number.isFinite(n)) {
            circleState(g).settings[key] = n;
            el.value = String(n);
            saveGame();
        }
        return;
    }
    const c = drafts.get(g)?.item;
    if (!c)
        return;
    const m = c.members[Number(el.dataset.i)], n = v === '' ? NaN : Number(v);
    if (op === 'name')
        c.name = v;
    if (op === 'kind' && Object.hasOwn(kinds, v))
        c.kind = v;
    if (op === 'flag' && (k === 'dynamic' || k === 'private'))
        c[k] = el.checked;
    if (op === 'trait' && Object.hasOwn(traits, k))
        c[k] = n;
    if (op === 'member' && m && Object.hasOwn(individual, k))
        m[k] = n;
    if (op === 'role' && m && Object.hasOwn(roles, v))
        m.role = v;
    if (op === 'status' && m && Object.hasOwn(statuses, v))
        m.status = v;
    if (op === 'add' && (v === YOU || residentIds(g).includes(v)) && !c.members.some(x => x.avatar === v)) {
        c.members.push(member(v, c.members.length ? 'regular' : 'founder'));
        notify();
    }
}
for (const op of ['name', 'kind', 'flag', 'trait', 'member', 'role', 'status', 'add', 'auto', 'limit'])
    INPUT['sc-' + op] = (el, e) => { if (op !== 'limit' || e?.type !== 'input')
        adjust(el, op); };
