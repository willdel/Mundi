import { residentIds } from '../core/store.js';
import { systemOn } from '../core/world.js';
import { directedAbove, fr, idOf, YOU } from './rel.js';
export const kinds = { friends: 'Friend group', work: 'Workplace', household: 'Household', family: 'Family', school: 'School', interest: 'Interest group', custom: 'Custom' };
export const roles = { founder: 'Founder', organizer: 'Organizer', regular: 'Regular', newcomer: 'Newcomer' };
export const statuses = { active: 'Active', inactive: 'Inactive', invited: 'Invited', former: 'Former' };
export const traits = { closeness: 'Closeness', activity: 'Activity', gossip: 'Gossip', confidentiality: 'Confidentiality', inclusiveness: 'Inclusiveness', coordination: 'Coordination' };
export const individual = { affinity: 'Affinity', participation: 'Participation', influence: 'Influence' };
export const controls = { form: 'NPCs can form friend groups', recruit: 'NPCs can add mutual friends' };
export const limits = { interval: ['Days between checks', 3, 1, 30], threshold: ['Minimum mutual friendship', 55, 30, 100], maxGroups: ['NPC-created circles', 5, 1, 30], maxMembers: ['Active members per automatic group', 8, 3, 30] };
export const defaults = { form: false, recruit: false, interval: 3, threshold: 55, maxGroups: 5, maxMembers: 8 };
export const groups = (g) => g.socialCircles?.groups ?? [];
export const circleState = (g) => g.socialCircles ??= { groups: [], settings: { ...defaults }, sequence: 0 };
export const member = (avatar, role = 'regular') => ({ avatar, role, status: 'active', affinity: 50, participation: 50, influence: 50 });
export const blankCircle = () => ({ id: '', name: '', kind: 'friends', private: true, dynamic: false, automated: false, members: [],
    closeness: 60, activity: 50, gossip: 30, confidentiality: 70, inclusiveness: 50, coordination: 50 });
export const active = (c, a) => c.members.some(m => m.avatar === a && m.status === 'active');
export const visibleCircles = (g, a) => groups(g).filter(c => active(c, a) && (!c.private || active(c, YOU)));
export function saveCircle(g, c) {
    const name = c.name.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 60 || /[{}<>|]/.test(name))
        throw Error('Enter a plain name of 1–60 characters.');
    if (groups(g).some(x => x.id !== c.id && x.name.toLowerCase() === name.toLowerCase()))
        throw Error('Choose a unique circle name.');
    if (!Object.hasOwn(kinds, c.kind) || !c.members.length || new Set(c.members.map(m => m.avatar)).size !== c.members.length)
        throw Error('Include at least one member and choose a group type.');
    const valid = (n) => Number.isInteger(n) && n >= 0 && n <= 100;
    if (Object.keys(traits).some(k => !valid(c[k])) ||
        c.members.some(m => !Object.hasOwn(roles, m.role) || !Object.hasOwn(statuses, m.status) ||
            Object.keys(individual).some(k => !valid(m[k]))))
        throw Error('Use whole numbers from 0 to 100.');
    const s = circleState(g), copy = structuredClone({ ...c, name });
    if (copy.id) {
        const index = s.groups.findIndex(x => x.id === copy.id);
        if (index < 0)
            throw Error('This circle no longer exists.');
        s.groups[index] = copy;
    }
    else {
        copy.id = 'circle-' + (++s.sequence);
        s.groups.push(copy);
    }
    return copy;
}
// Membership is context only. Never enumerate absent people or imply mutual friendship.
export function circleContext(g, listeners) {
    if (!listeners.length)
        return '';
    const lines = [];
    for (const c of groups(g)) {
        if (c.private && (!active(c, YOU) || !listeners.every(r => active(c, r.avatar))))
            continue;
        const here = listeners.filter(r => r.met && active(c, r.avatar)).map(r => r.name);
        if (active(c, YOU))
            here.unshift('{{user}}');
        if (here.length < 2)
            continue;
        const line = `${here.join(', ')} belong to ${c.name} (${kinds[c.kind]}).`;
        if ([...lines, line].join(' ').length > 200)
            continue;
        lines.push(line);
        if (lines.length === 2)
            break;
    }
    return lines.join(' ');
}
// One change per interval. Only mutual friends qualify. Existing groups must opt in.
export function circleDay(g, w) {
    const s = g.socialCircles;
    if (!s || !systemOn(w, 'relations'))
        return;
    const o = s.settings;
    if ((!o.form && !o.recruit) || g.day - (s.lastCheck ?? -Infinity) < o.interval)
        return;
    s.lastCheck = g.day;
    const ids = residentIds(g).filter(a => idOf(g, a) !== YOU);
    if (ids.length < 3)
        return;
    // Only inspect existing friendship edges, even in a world with a large cast.
    const eligible = new Set(ids), network = new Map();
    for (const { x, y } of directedAbove(g, 'f', o.threshold)) {
        if (x === y || !eligible.has(x) || !eligible.has(y) || fr(g, y, x) < o.threshold)
            continue;
        const peers = network.get(x) ?? new Set();
        peers.add(y);
        network.set(x, peers);
    }
    const friends = (a, b) => network.get(a)?.has(b) ?? false;
    if (o.recruit)
        for (const c of s.groups) {
            if (!c.dynamic || !c.activity || !c.inclusiveness)
                continue;
            const hosts = c.members.filter(m => m.status === 'active' && eligible.has(m.avatar));
            if (hosts.length < 2 || c.members.filter(m => m.status === 'active').length >= o.maxMembers)
                continue;
            const needed = Math.max(2, Math.ceil(hosts.length * (100 - c.inclusiveness) / 100));
            const next = ids.find(a => network.has(a) && !c.members.some(m => m.avatar === a) && hosts.filter(m => friends(m.avatar, a)).length >= needed);
            if (next) {
                c.members.push(member(next, 'newcomer'));
                return;
            }
        }
    if (!o.form || s.groups.filter(c => c.automated).length >= o.maxGroups)
        return;
    // Each pair can form only one autonomous circle, even across overlapping cliques.
    const linked = (a, b) => s.groups.some(c => c.kind === 'friends' && active(c, a) && active(c, b));
    for (const [a, contacts] of network) {
        if (contacts.size < 2)
            continue;
        const peers = [...contacts].filter(b => !linked(a, b));
        for (let j = 0; j < peers.length - 1; j++) {
            const b = peers[j], third = peers.slice(j + 1).find(x => friends(b, x) && !linked(b, x));
            if (!third)
                continue;
            let n = s.sequence + 1;
            while (s.groups.some(c => c.name.toLowerCase() === 'friends ' + n))
                n++;
            saveCircle(g, { ...blankCircle(), name: 'Friends ' + n, automated: true, dynamic: true,
                members: [member(a, 'founder'), member(b), member(third)] });
            return;
        }
    }
}
