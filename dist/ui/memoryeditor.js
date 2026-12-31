import { esc, game, nowAbs, notify, SAVE, saveGame, toast } from '../core/store.js';
import { factText, facts, importanceOf, knowledgeOf, knows, memoryOptions, note, recallState } from '../sim/facts.js';
import { personalContext } from '../sim/knowledge.js';
import { refreshRecall } from '../sim/prompt.js';
import { personaName } from '../st/bridge.js';
import { factUi, stamp } from './journal.js';
import { ACT, INPUT } from './reg.js';
const visibility = { personal: 'Personal', private: 'Private', shared: 'Shared', public: 'Public', world: 'World' };
const levels = { routine: 'Routine', important: 'Important', milestone: 'Milestone' };
const roles = { participants: 'Participant', witnesses: 'Witness', informed: 'Told later' };
const keys = Object.keys(roles);
const views = new WeakMap();
const size = 15;
function view(g, scope) {
    let map = views.get(g);
    if (!map)
        views.set(g, map = new Map());
    let v = map.get(scope);
    if (!v)
        map.set(scope, v = { query: '', filter: 'all', page: 0, rows: [] });
    return v;
}
const role = (k, a) => keys.find(key => k[key].includes(a));
export function memoriesOf(g, a) {
    return facts(g).filter(f => !a || f.who.includes(a) || knows(f, a) || f.forgot?.includes(a));
}
const options = (items, selected) => Object.entries(items).map(([id, label]) => `<option value="${esc(id)}" ${selected === id ? 'selected' : ''}>${esc(label)}</option>`).join('');
const button = (act, label, i = -1, primary = false) => `<button class="${primary ? 'mu-primary' : 'mu-ghost'}" data-act="mem-${act}" data-i="${i}">${esc(label)}</button>`;
const person = (g, id) => g.cast[id]?.name || id;
function editor(g, d) {
    const k = d.access;
    const ids = [...new Set([...keys.flatMap(key => k[key]), ...d.forgot])];
    const candidates = Object.keys(g.cast).filter(a => !ids.includes(a)).sort((a, b) => person(g, a).localeCompare(person(g, b)));
    const everyone = k.visibility === 'public' || k.visibility === 'world';
    return `<h4>${d.original ? 'Edit memory' : 'Add memory'}</h4>
    <label>Memory<textarea rows="4" data-input="mem-text" data-focus="mem-text" data-notr>${esc(d.text)}</textarea></label>
    <small>Use names and plain text. Changes affect this record for everyone who knows it. Chat and game events stay unchanged.</small>
    <div class="mu-mem-grid">
    <label>Importance<select data-input="mem-level">${options(levels, d.importance)}</select></label>
    <label>Visibility<select data-input="mem-visibility">${options(visibility, k.visibility)}</select></label></div>
    <label class="mu-check"><input type="checkbox" data-input="mem-pin" ${d.pinned ? 'checked' : ''}> Pin for priority recall</label>
    <small>Pinned facts never expire. Privacy and prompt limits still apply.</small>
    <strong>Who knows</strong>
    <small>${everyone ? 'Everyone except characters marked as having forgotten. ' + (k.visibility === 'public' ? 'Normally recalled at the event location or around its subjects.' : 'Eligible everywhere.') : k.visibility === 'shared' ? 'Listed people know. Some event types can spread through gossip.' : 'Only listed people know. No automatic gossip.'}</small>
    ${ids.map(a => `<div class="mu-mem-person"><b data-notr title="${esc(a)}">${esc(person(g, a))}</b>
    <select aria-label="Role for ${esc(person(g, a))}" data-input="mem-role" data-a="${esc(a)}">${options({ ...roles, none: 'Remove' }, role(k, a) ?? 'none')}</select>
    <label class="mu-check"><input type="checkbox" data-input="mem-forgot" data-a="${esc(a)}" ${d.forgot.includes(a) ? 'checked' : ''}> Forgot</label></div>`).join('')}
    ${candidates.length ? `<label>Add someone<select data-input="mem-add"><option value="">Choose a character…</option>${candidates.map(a => `<option value="${esc(a)}">${esc(person(g, a))} · ${esc(a)}</option>`).join('')}</select></label>` : ''}
    <div class="mu-mem-actions">${button('save', 'Save', -1, true)}${button('cancel', 'Cancel')}${d.original ? button('delete', 'Delete for everyone') : ''}</div>`;
}
export function memoryLibrary(g, w, scope = '') {
    const v = view(g, scope), opt = memoryOptions(g), now = nowAbs(g);
    const wrap = (body) => `<section class="mu-pp-sec mu-memory" data-memory="${esc(scope)}">${body}</section>`;
    if (v.draft && !SAVE.readOnly)
        return wrap(editor(g, v.draft));
    const personal = scope && g.cast[scope] ? personalContext(g, w, [g.cast[scope]], personaName()) : '';
    const query = v.query.toLowerCase().trim();
    const all = memoriesOf(g, scope).reverse().filter(f => {
        if (v.filter === 'pinned' && !f.pinned)
            return false;
        if (v.filter === 'expired' && recallState(f, now, opt) !== 'Expired')
            return false;
        if (v.filter === 'known' && !knows(f, scope))
            return false;
        if (v.filter === 'forgot' && !f.forgot?.includes(scope))
            return false;
        if (Object.hasOwn(levels, v.filter) && importanceOf(f) !== v.filter)
            return false;
        if (!query)
            return true;
        const k = knowledgeOf(f);
        return [factUi(f), stamp(g, w, f), f.kind, k.visibility, ...keys.flatMap(key => k[key].map(a => person(g, a)))].join(' ').toLowerCase().includes(query);
    }).sort((x, y) => Number(!!y.pinned) - Number(!!x.pinned) || y.at - x.at);
    const last = Math.max(0, Math.ceil(all.length / size) - 1);
    v.page = Math.min(v.page, last);
    v.rows = all.slice(v.page * size, (v.page + 1) * size);
    const filters = { all: 'All records', pinned: 'Pinned', expired: 'Expired', ...levels, ...(scope ? { known: 'Known', forgot: 'Forgotten' } : {}) };
    return wrap(`${personal ? `<details><summary>Current personal facts and messages</summary><p data-notr>${esc(personal)}</p><small>Read only. These come from the calendar, notifications and phone.</small></details>` : ''}
    <div class="mu-mem-actions"><strong>${all.length} ${all.length === 1 ? 'memory' : 'memories'}</strong>${SAVE.readOnly ? 'Read only' : button('new', 'Add memory', -1, true)}</div>
    <div class="mu-mem-grid"><input type="search" data-focus="mem-search" data-input="mem-search" placeholder="Search memories" value="${esc(v.query)}">
    <select aria-label="Filter memories" data-input="mem-filter">${options(filters, v.filter)}</select></div>
    ${v.rows.map((f, i) => {
        const k = knowledgeOf(f), r = role(k, scope);
        const status = scope ? (!knows(f, scope) ? (f.forgot?.includes(scope) ? 'Forgotten' : 'Unaware') : r ? roles[r] : 'Common knowledge') : '';
        const people = keys.map(key => k[key].length ? roles[key] + ': ' + k[key].map(a => person(g, a) + (f.forgot?.includes(a) ? ' (forgot)' : '')).join(', ') : '').filter(Boolean);
        return `<article><small>${esc(stamp(g, w, f))} · ${esc(f.kind ?? 'event')}</small>
        <div data-notr>${esc(factUi(f))}</div>
        <small>${esc([status, visibility[k.visibility], levels[importanceOf(f)], recallState(f, now, opt)].filter(Boolean).join(' · '))}</small>
        ${people.length ? `<small data-notr>${esc(people.join(' · '))}</small>` : ''}
        ${SAVE.readOnly ? '' : `<div class="mu-mem-actions">${button('edit', 'Edit', i)}${button('toggle', f.pinned ? 'Unpin' : 'Pin', i)}${scope && (knows(f, scope) || f.forgot?.includes(scope)) ? button('forget', knows(f, scope) ? 'Forget' : 'Restore', i) : ''}</div>`}</article>`;
    }).join('') || '<small>No matching memories.</small>'}
    ${last ? `<div class="mu-mem-actions">${v.page ? button('prev', 'Previous') : ''} ${v.page + 1} / ${last + 1} ${v.page < last ? button('next', 'Next') : ''}</div>` : ''}`);
}
function commit() {
    saveGame();
    refreshRecall();
    notify();
}
// Secondary copies use the original fact id. Drop stale derivatives after a correction.
function invalidate(g, f) {
    const data = g;
    for (const list of [data.living?.rumors, data.legends]) {
        if (list)
            for (let i = list.length - 1; i >= 0; i--)
                if (list[i].id === f.id)
                    list.splice(i, 1);
    }
}
function handle(el, op, value = '', checked = false) {
    const g = game(), scope = el.closest('[data-memory]')?.dataset.memory;
    if (!g || scope === undefined)
        return;
    const v = view(g, scope);
    if (op === 'search' || op === 'filter') {
        if (op === 'search')
            v.query = value;
        else
            v.filter = value;
        v.page = 0;
        notify();
        return;
    }
    if (op === 'prev' || op === 'next') {
        v.page = Math.max(0, v.page + (op === 'prev' ? -1 : 1));
        notify();
        return;
    }
    if (SAVE.readOnly)
        return;
    const f = v.rows[Number(el.dataset.i)];
    if (op === 'new' || op === 'edit' || op === 'toggle' || op === 'forget') {
        if (op !== 'new' && (!f || !facts(g).includes(f)))
            return;
        if (op === 'toggle') {
            f.pinned = !f.pinned;
            commit();
            return;
        }
        if (op === 'forget' && scope) {
            if (f.forgot?.includes(scope))
                f.forgot = f.forgot.filter(a => a !== scope);
            else if (knows(f, scope))
                (f.forgot ??= []).push(scope);
            commit();
            return;
        }
        const original = op === 'new' ? undefined : f;
        const initial = original ? factText(original, personaName()) : '';
        v.draft = { original, baseline: JSON.stringify(original), initial, text: initial,
            importance: original ? importanceOf(original) : 'important', pinned: !!original?.pinned,
            access: original ? structuredClone(knowledgeOf(original)) : { visibility: 'private', participants: scope ? [scope] : [], witnesses: [], informed: [] },
            forgot: [...(original?.forgot ?? [])] };
        notify();
        return;
    }
    const d = v.draft;
    if (!d)
        return;
    const k = d.access, a = el.dataset.a;
    if (op === 'text') {
        d.text = value;
        return;
    }
    if (op === 'pin') {
        d.pinned = checked;
        return;
    }
    if (op === 'level' && Object.hasOwn(levels, value))
        d.importance = value;
    if (op === 'visibility' && Object.hasOwn(visibility, value))
        k.visibility = value;
    if (op === 'add' && g.cast[value] && !role(k, value)) {
        if (!d.original && !k.participants.length)
            k.participants.push(value);
        else
            k.informed.push(value);
    }
    if (op === 'role' && a && (value === 'none' || Object.hasOwn(roles, value))) {
        for (const key of keys)
            k[key] = k[key].filter(id => id !== a);
        if (value !== 'none')
            k[value].push(a);
        else
            d.forgot = d.forgot.filter(id => id !== a);
    }
    if (op === 'forgot' && a) {
        if (!checked && !role(k, a) && k.visibility !== 'public' && k.visibility !== 'world')
            k.informed.push(a);
        d.forgot = d.forgot.filter(id => id !== a);
        if (checked)
            d.forgot.push(a);
    }
    if (op === 'cancel')
        v.draft = undefined;
    if (op === 'save' || op === 'delete') {
        const original = d.original;
        if (original && (!facts(g).includes(original) || JSON.stringify(original) !== d.baseline)) {
            toast('This memory changed. Cancel and reopen it before editing.', 'warn');
            return;
        }
        if (op === 'delete') {
            if (!original || !confirm('Delete this journal record for everyone? Chat messages and past game events will remain.'))
                return;
            invalidate(g, original);
            facts(g).splice(facts(g).indexOf(original), 1);
        }
        else {
            const text = d.text.trim();
            if (!text || (d.text !== d.initial && (text.length > 2000 || /[{}<>|]/.test(text)))) {
                toast('Use 1–2,000 characters of plain text without braces, pipes or angle brackets.', 'warn');
                return;
            }
            const wide = k.visibility === 'public' || k.visibility === 'world';
            if (!original && !wide && !keys.some(key => k[key].length)) {
                toast('Choose at least one character for this memory.', 'warn');
                return;
            }
            if (wide && (!original || knowledgeOf(original).visibility !== k.visibility) &&
                !confirm('Make this memory available to everyone except characters marked as having forgotten?'))
                return;
            const record = original ?? note(g, '{0}', [text], [...k.participants], g.player.loc, 'manual', { ...k, importance: d.importance });
            if (original && (d.text !== d.initial || JSON.stringify(knowledgeOf(original)) !== JSON.stringify(k) ||
                JSON.stringify(original.forgot ?? []) !== JSON.stringify(d.forgot)))
                invalidate(g, original);
            if (original && d.text !== d.initial)
                record.edited = text;
            if (record.kind === 'manual')
                record.who = [...k.participants];
            Object.assign(record, { awareness: k, importance: d.importance, pinned: d.pinned, forgot: d.forgot });
        }
        if (!original) {
            v.query = '';
            v.filter = 'all';
        }
        v.draft = undefined;
        v.page = 0;
        commit();
        return;
    }
    notify();
}
for (const op of ['new', 'edit', 'save', 'delete', 'cancel', 'toggle', 'forget', 'prev', 'next'])
    ACT['mem-' + op] = el => handle(el, op);
for (const op of ['text', 'pin', 'level', 'visibility', 'add', 'role', 'forgot', 'filter', 'search'])
    INPUT['mem-' + op] = el => handle(el, op, el.value, el.checked);
