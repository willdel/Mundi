import { settings, saveSettings, esc, notify, ROOT_ID, state, toast } from '../core/store.js';
import { safeUrl, scriptText } from '../core/safe.js';
import { baseSpriteFolder, characters, ctx, currentChatId, fetchSprites, uploadSprite } from '../st/bridge.js';
import { ACT, INPUT } from './reg.js';

const defaults = 'Hug | hug | I hug {character}.\nKiss | kiss | I kiss {character}.\nDance | dance | I invite {character} to dance with me.';
type Side = 'left' | 'right';
type Page = 'events' | 'interactions';
interface Media { caption?: string; label: string; path: string }
const legacy = () => ctx().extensionSettings?.vn_npc_sprites;
type Point = { x: number; y: number };
function point(p: any): Point | undefined {
    if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) return { x: p.x, y: p.y };
}

// Copy values once. Resetting a position or clearing aliases must survive a reload.
export function importSpriteSettings() {
    const s = settings(), old = legacy();
    if (!old) return;
    let changed = false;
    if (s.spriteAliases === undefined && typeof old.aliases === 'string') {
        s.spriteAliases = old.aliases;
        changed = true;
    }
    if (!s.spritePositions && (old.eventPositions || old.eventPosition)) {
        s.spritePositions = { left: point(old.eventPositions?.left), right: point(old.eventPositions?.right ?? old.eventPosition) };
        changed = true;
    }
    if (changed) saveSettings();
}
const key = (s: unknown) => String(s ?? '').trim().toLocaleLowerCase();
export function eventCharacter(name: string) {
    const cards = characters(), wanted = key(name);
    if (!wanted) return;
    const card = (n: string) => cards.find(c => key(c.name ?? c.data?.name) === n);
    const exact = card(wanted);
    if (exact) return exact;
    const aliases = new Map<string, string>();
    for (const line of (settings().spriteAliases ?? '').split(/\r?\n/)) {
        const i = line.indexOf('=');
        if (i > 0 && line.slice(i + 1).trim()) aliases.set(key(line.slice(0, i)), key(line.slice(i + 1)));
    }
    const target = aliases.get(wanted);
    return target ? card(target) : undefined;
}
INPUT['spr-aliases'] = el => { settings().spriteAliases = el.value; saveSettings(); };
ACT['spr-reset-positions'] = () => {
    settings().spritePositions = {};
    saveSettings();
    for (const slot of ['left', 'right']) document.getElementById('mu-event-' + slot)?.style.removeProperty('inset');
    toast('Popup positions reset.', 'success');
};

function positionPopup(root: HTMLElement, box: HTMLElement, bar: HTMLElement, slot: Side) {
    const place = (p?: Point) => {
        if (!p) return;
        const bounds = root.getBoundingClientRect(), rect = box.getBoundingClientRect();
        const scale = bounds.width / root.offsetWidth || 1;
        const x = Math.max(0, Math.min(bounds.width - rect.width, p.x));
        const y = Math.max(0, Math.min(bounds.height - rect.height, p.y));
        box.style.inset = (y / scale) + 'px auto auto ' + (x / scale) + 'px';
        return { x, y };
    };
    const restore = () => place(point(settings().spritePositions?.[slot]));
    restore();
    if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(restore);
        observer.observe(root);
        observer.observe(box);
        observers[slot] = observer;
    }
    bar.title = 'Drag to move. Double-click to reset this popup.';
    bar.ondblclick = () => {
        delete settings().spritePositions?.[slot];
        box.style.removeProperty('inset');
        saveSettings();
    };
    bar.onpointerdown = e => {
        if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
        const rect = box.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top;
        bar.setPointerCapture(e.pointerId);
        let moved = false;
        bar.onpointermove = p => {
            if (p.pointerId !== e.pointerId || !bar.hasPointerCapture(p.pointerId)) return;
            const bounds = root.getBoundingClientRect();
            const next = place({ x: p.clientX - x - bounds.left, y: p.clientY - y - bounds.top });
            if (next) {
                (settings().spritePositions ??= {})[slot] = next;
                moved = true;
            }
        };
        bar.onlostpointercapture = () => {
            bar.onpointermove = null;
            if (moved) saveSettings();
        };
    };
}
const observers: Partial<Record<Side, ResizeObserver>> = {};

type EventArgs = Record<string, string>;
async function runEvent(args: EventArgs) {
    if (!state.open || !['scene', 'chat'].includes(state.view)) return { ok: false, status: 'Open a Mundi scene first.' };
    const card = eventCharacter(args.character);
    if (!card) return { ok: false, status: 'Unknown character or alias: ' + (args.character ?? '') };
    const image = String(args.image ?? '').trim();
    if (!image) return { ok: false, status: 'Specify an event image.' };
    const slot = key(args.slot) === 'left' ? 'left' : 'right';
    const ok = !!await show(card.avatar, image, slot);
    return { ok, status: ok ? 'Showing ' + image + ' for ' + card.name + ' on the ' + slot + '.' : 'Event unavailable: ' + image };
}

// Handle this single command before dialogue formatting or RPG checks. Never execute a command chain here.
export async function composerEvent(raw: string) {
    if (!/^\/vn-event(?:\s|$)/i.test(raw)) return false;
    const args: EventArgs = {};
    let tail = raw.slice(9).trim();
    while (tail) {
        const part = /^(character|image|slot)=(?:"([^"]*)"|'([^']*)'|([^\s"'|]+))(?=\s|$)/i.exec(tail);
        if (!part) { toast('Use /vn-event character="Name" image="hug" slot="left"', 'warn'); return true; }
        args[key(part[1])] = part[2] ?? part[3] ?? part[4];
        tail = tail.slice(part[0].length).trim();
    }
    const result = await runEvent(args);
    if (result.ok) {
        if (state.composer.trim() === raw) { state.composer = ''; notify(); }
    } else toast(result.status, 'warn');
    return true;
}

export function registerEventCommand() {
    const c = ctx(), parser = c.SlashCommandParser;
    if (!parser?.addCommandObject || !c.SlashCommand || !c.SlashCommandNamedArgument || !c.ARGUMENT_TYPE ||
        document.getElementById('vn-event-launcher') || parser.commands?.['vn-event'] || parser.commands?.get?.('vn-event')) return;
    const arg = (name: string, description: string) => c.SlashCommandNamedArgument.fromProps({
        name, description, typeList: [c.ARGUMENT_TYPE.STRING], isRequired: name !== 'slot',
    });
    parser.addCommandObject(c.SlashCommand.fromProps({
        name: 'vn-event', callback: async (args: EventArgs) => (await runEvent(args)).status,
        namedArgumentList: [arg('character', 'Card name or alias'), arg('image', 'Event label or video filename'), arg('slot', 'left or right (default)')],
        helpString: 'Show media in Mundi: /vn-event character="Amy" image="hug" slot="left"',
        returns: 'Event display status.',
    }));
}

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
        + '<small>Use hug for event_hug.webp, or hug.webm for a video. Click a sprite to choose the popup side.</small>'
        + '<h3>Character aliases</h3><p>One alias per line, for example Liz = Elizabeth Bennet. Card names take priority.</p>'
        + '<textarea class="mu-sprite-defs" rows="4" data-input="spr-aliases" data-focus="spr-aliases" aria-label="Character aliases">' + esc(settings().spriteAliases ?? '') + '</textarea>'
        + '<small>/vn-event character="Liz" image="hug" slot="left"</small>'
        + '<p>Drag a popup by its title to remember its position.</p><button data-act="spr-reset-positions">Reset popup positions</button></section>';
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


// Keep a stable event key so changing a caption or media never breaks an existing directive.
const savedEvents = (who: string) => settings().spriteEvents?.[who] ?? [];
function eventChoices(who: string, files: Media[]) {
    const choices = new Map(eventList(files).map(e => [labelOf(e.label), e]));
    for (const e of savedEvents(who)) choices.set(e.id, { label: e.id, path: '', caption: e.name });
    return [...choices.values()];
}

export function updateInteraction(text: string, index: number, name: string, image: string, template: string) {
    const lines = text.split(/\r?\n/);
    const valid = lines.flatMap((line, i) => interactions(line).length ? [i] : []);
    if (!template.includes('{character}') || /[\r\n]/.test(template)) throw Error('Use one line and include {character} in the message.');
    if (name.startsWith('#') || /[|\r\n]/.test(name + image)) throw Error('Use a name and media label without | or a leading #.');
    const line = [name, image, template].join(' | ');
    if (index < 0) lines.push(line);
    else if (valid[index] !== undefined) lines[valid[index]] = line;
    else throw Error('Reopen the interaction and try again.');
    return lines.join('\n');
}

export async function saveEvent(who: string, previous: string | undefined, name: string, image: string, file?: File, replace = false) {
    const source = labelOf(image);
    const id = previous ? labelOf(previous) : source;
    const files = await fetchSprites(who, '');
    const existing = eventChoices(who, files);
    if (!previous && existing.some(e => labelOf(e.label) === id)) throw Error('This event already exists. Select it and choose Edit.');
    if (file) {
        if (!/^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type) || !/^event_[\p{L}\p{N}_ -]+$/u.test(source))
            throw Error('Choose an image and a media label without a file extension.');
        if (files.some(e => key(e.label) === source) && !replace) throw Error('Check Replace existing image to overwrite this label.');
        await uploadSprite(who, source, file, source, '');
        delete state.sprites[who];
    } else if (/\.(webm|mp4)$/i.test(source)) {
        const path = '/characters/' + encodeURIComponent(baseSpriteFolder(who)) + '/' + encodeURIComponent(source);
        if (!await videoExists(path)) throw Error('Video not found in the character folder: ' + source);
    } else if (!files.some(e => key(e.label) === source)) {
        throw Error('No matching image. Choose an image to upload or enter an existing event label.');
    }
    const list = ((settings().spriteEvents ??= {})[who] ??= []);
    const i = list.findIndex(e => e.id === id);
    list[i < 0 ? list.length : i] = { id, name, image: source };
    saveSettings();
    return id;
}

let editor: HTMLDialogElement | undefined;
ACT['spr-editor'] = el => {
    const m = menu, root = document.getElementById(ROOT_ID);
    if (!m || !root || editor || m.chat !== currentChatId()) return;
    const events = m.page === 'events', index = el.dataset.v === 'edit' ? m.selected : -1;
    const item = m.events?.[index], original = definitions(), action = interactions(original)[index];
    const saved = item && savedEvents(m.who).find(e => e.id === labelOf(item.label));
    const name = events ? item?.caption ?? (item ? title(item.label) : '') : action?.label ?? '';
    const image = events ? saved?.image ?? item?.label ?? '' : action?.image ?? '';
    const dialog = document.createElement('dialog');
    editor = dialog;
    dialog.className = 'mu-event-editor';
    dialog.setAttribute('aria-labelledby', 'mu-editor-title');
    const form = document.createElement('form');
    form.innerHTML = '<h3 id="mu-editor-title">' + (index < 0 ? 'Add ' : 'Edit ') + (events ? 'event' : 'interaction') + '</h3>'
        + '<small>' + (events ? 'For ' + esc(baseSpriteFolder(m.who)) : 'Available for all characters') + '</small>'
        + '<label>Display name<input required name="caption" maxlength="80" placeholder="Wave goodbye"></label>'
        + '<label>Event media<input required name="media" placeholder="wave or wave.webm"></label>'
        + '<small>Use wave for event_wave.webp or wave.webm for an existing event_wave.webm.</small>'
        + (events ? '<label>Upload an image (optional)<input name="picture" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif"></label>'
            + (item ? '<label><input type="checkbox" name="overwrite"> Replace existing image</label>' : '')
            + (item ? '<small>Command label stays ' + esc(item.label) + '.</small>' : '')
            : '<label>Message<textarea name="message" rows="3" required placeholder="I wave to {character}."></textarea></label><small>Include {character}. Saving does not send a message.</small>')
        + '<div role="alert"></div><footer><button type="button">Cancel</button><button class="mu-primary" type="submit">Save</button></footer>';
    const field = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
    field('caption').value = name;
    field('media').value = image.replace(/^event_/i, '');
    if (!events) field('message').value = action?.template ?? '';
    dialog.append(form);
    const cancel = form.querySelector<HTMLButtonElement>('button[type=button]')!;
    const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    cancel.onclick = () => dialog.close();
    dialog.oncancel = e => { if (submit.disabled) e.preventDefault(); };
    dialog.onclose = () => { dialog.remove(); if (editor === dialog) editor = undefined; };
    dialog.onkeydown = e => e.stopPropagation();
    form.onsubmit = async e => {
        e.preventDefault();
        if (submit.disabled || menu !== m || currentChatId() !== m.chat) return;
        const caption = field('caption').value.trim(), media = field('media').value.trim();
        const error = form.querySelector<HTMLElement>('[role=alert]')!;
        error.textContent = '';
        submit.disabled = cancel.disabled = true;
        try {
            if (!caption || !/^[\p{L}\p{N}_ .-]+$/u.test(media) || !media.replace(/^event_/i, '').trim())
                throw Error('Enter a display name and a media label without a folder path.');
            if (events) {
                const id = await saveEvent(m.who, item?.label, caption, media, field('picture').files?.[0], field('overwrite')?.checked);
                m.events = eventChoices(m.who, await fetchSprites(m.who, ''));
                m.selected = m.events.findIndex(entry => labelOf(entry.label) === id);
            } else {
                if (definitions() !== original) throw Error('Interactions changed. Reopen the editor.');
                const text = updateInteraction(original, index, caption, media, field('message').value.trim());
                settings().spriteInteractions = text;
                saveSettings();
                m.selected = index < 0 ? interactions(text).length - 1 : index;
            }
            dialog.close();
            notify();
        } catch (err) { error.textContent = err instanceof Error ? err.message : String(err); }
        finally { submit.disabled = cancel.disabled = false; }
    };
    root.append(dialog);
    dialog.showModal();
};

interface Menu { who: string; page: Page; selected: number; events?: Media[]; chat: string }
let menu: Menu | undefined;
let sending = false;
export function resetMenu() { menu = undefined; }
export function spriteOptions(who: string) {
    const m = menu;
    if (!m || m.who !== who) return '<strong>Sprite</strong>' + button('page', 'Events ›', 'events') + button('page', 'Interactions ›', 'interactions');
    const actions = interactions(definitions());
    const events = m.page === 'events';
    const names = events ? m.events?.map(e => e.caption ?? title(e.label)) : actions.map(a => a.label);
    const selected = names?.[m.selected];
    return button('back', '‹ Back') + '<strong>' + (events ? 'Events' : 'Interactions') + '</strong>'
        + '<div class="mu-sprite-sides" role="group" aria-label="Popup side">' + button('side', 'Left', 'left', side() === 'left') + button('side', 'Right', 'right', side() === 'right') + '</div>'
        + button('editor', events ? '+ Add event' : '+ Add interaction', 'add')
        + (selected ? button('editor', events ? 'Edit event' : 'Edit interaction', 'edit') : '')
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
        m.events = eventChoices(who, await fetchSprites(who, ''));
        if (m === menu) notify();
    }
};
ACT['spr-back'] = () => { resetMenu(); notify(); };
ACT['spr-pick'] = el => { if (menu) { menu.selected = Number(el.dataset.v); notify(); } };
ACT['spr-side'] = el => { settings().spriteSide = el.dataset.v === 'left' ? 'left' : 'right'; saveSettings(); notify(); };

const pending: Record<Side, number> = { left: 0, right: 0 };
function close(side: Side) {
    pending[side]++;
    observers[side]?.disconnect();
    delete observers[side];
    document.getElementById('mu-event-' + side)?.remove();
}
export function clearSpriteEvents() {
    editor?.close();
    close('left'); close('right'); resetMenu();
}
async function videoExists(path: string) {
    try {
        const r = await fetch(path, { method: 'HEAD' });
        return r.ok && !!r.headers.get('content-type')?.startsWith('video/');
    } catch { return false; }
}
export async function resolveMedia(who: string, image: string, list?: Media[]) {
    const custom = savedEvents(who).find(e => e.id === labelOf(image));
    const label = custom?.image ?? labelOf(image);
    if (custom) list = undefined;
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
    return { poster, video, custom, label };
}
export async function encounterMedia(who: string, image: string) {
    const media = await resolveMedia(who, image);
    if (media.video) return media;
    if (!media.poster) return;
    const img = new Image();
    img.src = media.poster;
    try { await img.decode(); return media; } catch { return; }
}
export function dismissEncounter(slot: Side) {
    if (document.getElementById('mu-event-' + slot)?.hasAttribute('data-encounter')) close(slot);
}
export async function show(who: string, image: string, slot: Side, list?: Media[], prepared?: Awaited<ReturnType<typeof resolveMedia>>) {
    const ticket = ++pending[slot], chat = currentChatId();
    const { poster, video, custom, label } = prepared ?? await resolveMedia(who, image, list);
    const root = document.getElementById(ROOT_ID);
    if (pending[slot] !== ticket || !root || !state.open || chat !== currentChatId()) return;
    if (!poster && !video) { toast('No matching media for ' + label, 'warn'); return; }
    close(slot);
    const box = document.createElement('aside');
    box.className = 'mu-event-popup';
    box.id = 'mu-event-' + slot;
    if (prepared) box.setAttribute('data-encounter', '');
    const bar = document.createElement('header');
    bar.textContent = baseSpriteFolder(who) + ' · ' + (custom?.name ?? title(image));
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
    positionPopup(root, box, bar, slot);
    return true;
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
        const card = eventCharacter(attrs.character);
        if (card && attrs.image) void show(card.avatar, attrs.image, key(attrs.slot) === 'left' ? 'left' : 'right');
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
