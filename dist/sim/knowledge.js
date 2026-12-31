import { nowAbs, settings } from '../core/store.js';
import { systemOn } from '../core/world.js';
// Keep the original calendar and hash stable for existing saves.
export const calendarHash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
} return (h >>> 0) / 4294967296; };
export const birthdayOf = (g, avatar) => Math.floor(calendarHash(`${g.world}|bday|${avatar}`) * yearDays(g));
const yearDays = (g) => 4 * Math.max(1, Math.round(g.cfg?.seasonDays ?? 14));
export const isBirthday = (g, avatar, day = g.day) => ((day - 1) % yearDays(g)) === birthdayOf(g, avatar);
const socialData = (g) => g.social;
const compact = (text, max) => {
    const s = text.replace(/[{}<>\[\]\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
};
export const personalOn = () => !settings().promptCfg?.off?.includes('personalKnowledge');
export function personalFacts(g, w, r) {
    if (!systemOn(w, 'consults'))
        return '';
    const facts = [];
    if (isBirthday(g, r.avatar))
        facts.push('today is ' + compact(r.name, 32) + "'s birthday");
    const notes = socialData(g)?.personalNotices?.[r.avatar];
    for (const kind of ['sick', 'life']) {
        const n = notes?.[kind];
        if (!n || n.at > nowAbs(g) || Math.floor(n.at / 1440) !== g.day)
            continue;
        facts.push(compact(n.text, 85));
    }
    return facts.length ? compact(r.name, 32) + ' knows: ' + facts.join('; ') : '';
}
// Do not add a whole thread to the scene. Never infer read status from an unrelated incoming text.
export function personalContext(g, w, present, player) {
    if (present.length !== 1)
        return '';
    const r = present[0], s = socialData(g);
    if (s?.solo && s.solo !== r.avatar)
        return '';
    const facts = personalFacts(g, w, r);
    const thread = s?.threads?.[r.avatar] ?? [], now = nowAbs(g);
    const messages = [];
    for (let i = thread.length - 1; i >= 0 && messages.length < 2; i--) {
        const m = thread[i];
        if (m.at < now - 1440)
            break;
        if (m.at > now || (m.persona && m.persona !== player) || (m.me && (m.readAt == null || m.readAt > now)))
            continue;
        const text = compact(m.text, 65);
        if (!text)
            continue;
        const who = m.me ? 'read from ' + compact(player, 24) : 'sent';
        messages.unshift((m.at < g.day * 1440 ? 'yesterday ' : 'today ') + who + ' ' + JSON.stringify(text));
    }
    const prefix = compact(r.name, 32) + ' (private messages, recall only if relevant): ';
    while (messages.length) {
        const context = [facts, prefix + messages.join('; ')].filter(Boolean).join('\n');
        if (context.length <= 360)
            return context;
        messages.shift();
    }
    return facts;
}
