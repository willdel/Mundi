import { settings, saveSettings, esc, notify, ROOT_ID, state, toast } from '../core/store.js';
import { safeUrl, scriptText } from '../core/safe.js';
import { baseSpriteFolder, characters, ctx, currentChatId, fetchSprites } from '../st/bridge.js';
import { ACT, INPUT } from './reg.js';

const defaults = 'Hug | hug | I hug {character}.\nKiss | kiss | I kiss {character}.\nDance | dance | I invite {character} to dance with me.';
type Side = 'left' | 'right';
type Page = 'events' | 'interactions';
interface Media { label: string; path: string }
const legacy = () => ctx().extensionSettings?.vn_npc_sprites;
function definitions(): string {
    const prefs = settings();
    if (prefs.spriteInteractions === undefined && typeof legacy()?.interactionDefinitions === 'string') {
        prefs.spriteInteractions = legacy().interactionDefinitions;
        saveSettings();
    }
    return prefs.spriteInteractions ?? defaults;
}
const side = (): Side => (settings().spriteSide ?? legacy()?.interactionSlot) === 'left' ? 'left' : 'right';

export function interactions(text: string) {
    return text.split(/\r?\n/).flatMap(line => {
        const [label, image, ...rest] = line.split('|').map(s => s.trim());
        const template = rest.join(' | ');
        return label && !label.startsWith('#') && image && template.includes('{character}') ? [{ label, image, template }] : [];
    });
}
export function spriteSettings() {
    return '<section><h3>Sprite interactions</h3><p>One per line: name | event | message. Include {character} in each message.</p>'
        + '<textarea class="mu-sprite-defs" rows="6" data-input="spr-defs" data-focus="spr-defs" aria-label="Sprite interactions">' + esc(definitions()) + '</textarea>'
        + '<small>Use hug for event_hug.webp, or hug.webm for a video. Click a sprite to choose the popup side.</small></section>';
}
INPUT['spr-defs'] = el => { settings().spriteInteractions = el.value; saveSettings(); };

export function eventList(list: Media[]) {
    return list.filter(s => /^event_.+/i.test(s.label) && s.path)
        .sort((a, b) => a.label.localeCompare(b.label));
}
const title = (s: string) => s.replace(/^event_/i, '').replace(/_/g, ' ');
const labelOf = (s: string) => 'event_' + s.replace(/^event_/i, '').toLowerCase();
const button = (act: string, text: string, value = '', active = false) =>
    '<button type="button" data-act="spr-' + act + '" data-v="' + esc(value) + '" aria-pressed="' + active + '" class="' + (active ? 'is-on' : '') + '">' + esc(text) + '</button>';

interface Menu { who: string; page: Page; selected: number; events?: Media[]; chat: string }
let menu: Menu | undefined;
let sending = false;
export function resetMenu() { menu = undefined; }
export function spriteOptions(who: string) {
    const m = menu;
    if (!m || m.who !== who) return '<strong>Sprite</strong>' + button('page', 'Events ›', 'events') + button('page', 'Interactions ›', 'interactions');
    const actions = interactions(definitions());
    const events = m.page === 'events';
    const names = events ? m.events?.map(e => title(e.label)) : actions.map(a => a.label);
    const selected = names?.[m.selected];
    return button('back', '‹ Back') + '<strong>' + (events ? 'Events' : 'Interactions') + '</strong>'
        + '<div class="mu-sprite-sides" role="group" aria-label="Popup side">' + button('side', 'Left', 'left', side() === 'left') + button('side', 'Right', 'right', side() === 'right') + '</div>'
        + (!names ? '<small>Loading…</small>' : !names.length ? (events ? '<small>No event_ images in this character’s main folder.</small>' : '<small>Add interactions in Settings › Game.</small>')
            : names.map((n, i) => button('pick', n, String(i), i === m.selected)).join(''))
        + (selected ? '<div class="mu-sprite-confirm">' + (!events ? '<small>' + esc(message(actions[m.selected].template, who)) + '</small>' : '')
            + button('perform', events ? 'Show' : sending ? 'Sending…' : 'Send + Show') + '</div>' : '');
}
export function inSubmenu(who: string) { return menu?.who === who; }
const message = (template: string, who: string) => template.replaceAll('{character}', () => baseSpriteFolder(who));
ACT['spr-page'] = async el => {
    const who = el.closest<HTMLElement>('.mu-wardrobe')?.dataset.who;
    if (!who) return;
    const m: Menu = { who, page: el.dataset.v === 'events' ? 'events' : 'interactions', selected: -1, chat: currentChatId() };
    menu = m;
    notify();
    if (m.page === 'events') {
        m.events = eventList(await fetchSprites(who, ''));
        if (m === menu) notify();
    }
};
ACT['spr-back'] = () => { resetMenu(); notify(); };
ACT['spr-pick'] = el => { if (menu) { menu.selected = Number(el.dataset.v); notify(); } };
ACT['spr-side'] = el => { settings().spriteSide = el.dataset.v === 'left' ? 'left' : 'right'; saveSettings(); notify(); };

const pending: Record<Side, number> = { left: 0, right: 0 };
function close(side: Side) {
    pending[side]++;
    document.getElementById('mu-event-' + side)?.remove();
}
export function clearSpriteEvents() {
    close('left'); close('right'); resetMenu();
}
async function videoExists(path: string) {
    try {
        const r = await fetch(path, { method: 'HEAD' });
        return r.ok && !!r.headers.get('content-type')?.startsWith('video/');
    } catch { return false; }
}
async function show(who: string, image: string, slot: Side, list?: Media[]) {
    const ticket = ++pending[slot], chat = currentChatId();
    const label = labelOf(image);
    let video = '', poster = '';
    if (/^[\p{L}\p{N}_. -]+\.(mp4|webm)$/iu.test(label)) {
        const path = '/characters/' + encodeURIComponent(baseSpriteFolder(who)) + '/' + encodeURIComponent(label);
        if (await videoExists(path)) video = path;
    } else {
        poster = safeUrl((list ?? await fetchSprites(who, '')).find(e => e.label?.toLowerCase() === label)?.path);
        if (poster) for (const ext of ['.webm', '.mp4']) {
            const path = poster.split('?')[0].replace(/\.\w+$/, ext);
            if (await videoExists(path)) { video = path; break; }
        }
    }
    const root = document.getElementById(ROOT_ID);
    if (pending[slot] !== ticket || !root || !state.open || chat !== currentChatId()) return;
    if (!poster && !video) { toast('No matching media for ' + label, 'warn'); return; }
    close(slot);
    const box = document.createElement('aside');
    box.className = 'mu-event-popup';
    box.id = 'mu-event-' + slot;
    const bar = document.createElement('header');
    bar.textContent = baseSpriteFolder(who) + ' · ' + title(image);
    const dismiss = document.createElement('button');
    dismiss.textContent = '×';
    dismiss.setAttribute('aria-label', 'Close ' + slot + ' popup');
    dismiss.onclick = () => close(slot);
    bar.append(dismiss);
    box.append(bar);
    const img = document.createElement('img');
    img.alt = bar.textContent;
    if (poster) img.src = poster;
    if (video) {
        const v = document.createElement('video');
        v.muted = v.loop = v.playsInline = v.autoplay = true;
        v.controls = true;
        v.onerror = () => { if (poster) v.replaceWith(img); else { box.remove(); toast('Video unavailable.', 'warn'); } };
        v.src = video;
        box.append(v);
    } else box.append(img);
    root.append(box);
    bar.onpointerdown = e => {
        if (e.target === dismiss) return;
        const rect = box.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top;
        bar.setPointerCapture(e.pointerId);
        bar.onpointermove = p => {
            if (!bar.hasPointerCapture(p.pointerId)) return;
            const bounds = root.getBoundingClientRect(), scale = bounds.width / root.offsetWidth || 1;
            box.style.inset = 'auto';
            box.style.left = Math.max(0, Math.min(bounds.width - rect.width, p.clientX - x - bounds.left)) / scale + 'px';
            box.style.top = Math.max(0, Math.min(bounds.height - rect.height, p.clientY - y - bounds.top)) / scale + 'px';
        };
    };
}

ACT['spr-perform'] = async () => {
    const m = menu;
    if (!m || m.chat !== currentChatId() || sending) return;
    const slot = side();
    if (m.page === 'events') {
        const item = m.events?.[m.selected];
        if (item) await show(m.who, item.label, slot, m.events);
        return;
    }
    const a = interactions(definitions())[m.selected];
    if (!a || state.generating || !state.open || !['scene', 'chat'].includes(state.view)) return;
    const text = scriptText(message(a.template, m.who).replace(/\s+/g, ' ').replaceAll('|', '｜'));
    sending = true;
    notify();
    try {
        await Promise.all([show(m.who, a.image, slot), ctx().executeSlashCommandsWithOptions('/send ' + text + ' | /trigger', { handleParserErrors: true, handleExecutionErrors: true })]);
    } catch { toast('Could not complete interaction.', 'warn'); }
    finally { sending = false; notify(); }
};

// Let the existing extension handle automatic directives when it is active.
export function receivedEvent(id: number) {
    if (!state.open || !['scene', 'chat'].includes(state.view) || document.getElementById('vn-event-launcher')) return;
    const m = ctx().chat?.[id];
    if (!m || m.is_user || m.is_system) return;
    for (const match of String(m.mes ?? '').matchAll(/<vn-event\b([^>]*)>/gi)) {
        const attrs = Object.fromEntries([...match[1].matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/g)].map(a => [a[1].toLowerCase(), a[3].trim()]));
        const card = characters().find(c => c.name?.toLowerCase() === attrs.character?.toLowerCase());
        if (card && attrs.image) void show(card.avatar, attrs.image, attrs.slot === 'left' ? 'left' : 'right');
    }
}

const videos = new Map<string, boolean>();
export function spritePicture(src: string) {
    const img = '<img src="' + esc(src) + '" alt="">';
    if (document.getElementById('vn-event-launcher') || !/\.(png|webp|gif|jpe?g)(\?|$)/i.test(src)) return img;
    const video = src.split('?')[0].replace(/\.\w+$/, '.webm');
    if (!videos.has(video)) {
        videos.set(video, false);
        void videoExists(video).then(ok => { if (ok) { videos.set(video, true); notify(); } });
    }
    return videos.get(video) ? '<video class="mu-sprite-video" autoplay loop muted playsinline poster="' + esc(src) + '" src="' + esc(video) + '"></video>' : img;
}
