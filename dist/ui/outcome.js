import { adultOn, nowAbs } from '../core/store.js';
import { personalContext, personalOn } from '../sim/knowledge.js';
import { memoryLines } from '../sim/facts.js';
import { audience } from '../sim/audience.js';
import { settings } from '../core/store.js';
import { sceneHere } from '../sim/homerooms.js';
import { charOf, me, quiet, personaName } from '../st/bridge.js';
import { fr, ro, statusOf, relOf, idOf, YOU } from '../sim/rel.js';
import { privacyKey, privacyContext } from '../sim/privacy.js';
import { currentRoom } from '../sim/roomtypes.js';
import { meterContext } from '../sim/metercontext.js';
import { placeOf } from '../sim/places.js';
import { isMinor } from '../sim/family.js';
export function sceneKey(g, w) {
    return JSON.stringify([nowAbs(g), privacyKey(g, w), privacyContext(g, w)]);
}
export async function decide(g, w, who, a, text) {
    const r = a.response, npc = g.cast[who], card = charOf(who);
    const name = npc.name, player = me();
    const expand = (s = '') => s.replaceAll('{{user}}', () => player).replaceAll('{{char}}', () => name).replaceAll('{character}', () => name);
    const adult = adultOn(g) && !isMinor(g, who) && !isMinor(g, YOU);
    const preferences = adult ? relOf(g).people[idOf(g, who)]?.intimate : undefined;
    const present = audience(g, sceneHere(g, w));
    const recall = present.some(r => r.avatar === who) && !settings().promptCfg?.off?.includes('memories')
        ? memoryLines(g, w, present, personaName(), text)[0] : undefined;
    const knowledge = personalOn() && present.length === 1 && present[0].avatar === who ? personalContext(g, w, present, personaName()) : '';
    const prompt = JSON.stringify({
        knowledge: knowledge || undefined, recall,
        character: name, player, description: expand(card?.description), personality: expand(card?.personality),
        location: placeOf(g, w, g.player.loc)?.name ?? g.player.loc, room: currentRoom(g, w)?.name,
        privacy: privacyContext(g, w), friendship: fr(g, who, YOU), romance: ro(g, who, YOU), relationship: statusOf(g, who, YOU),
        meters: meterContext(g, w, [npc]), likes: preferences?.prefs, limits: preferences?.limits,
        interaction: a.label, request: expand(text), instructions: expand(r.instructions),
        accepted: expand(r.accept), declined: r.canDecline ? expand(r.decline) : undefined
    });
    const system = [
        'Return only a JSON object {"decision":"accept","reply":"short in-character prose and dialogue"}.',
        r.canDecline ? 'Choose "accept" or "decline" based on personality, relationship, preferences and surroundings.' : 'The interaction is pre-approved. Return "accept" only.',
        'Respect personal boundaries and limits. If incompatible, decline or return {} when refusal is disabled.',
        adult ? '' : 'Keep this interaction nonsexual.',
        'Write only the selected character’s response to the request. Follow only the chosen outcome instructions.',
        'Never invent player actions or speech. Do not expose hidden values, output commands, markup or media tags.'
    ].join(' ');
    const raw = await quiet(prompt, 350, system, { lane: 'now' });
    const result = JSON.parse(raw.replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
    if (result?.decision !== 'accept' && !(r.canDecline && result?.decision === 'decline'))
        throw Error('Invalid decision');
    if (typeof result.reply !== 'string' || !result.reply.trim() || /[{}<>|]/.test(result.reply))
        throw Error('Invalid reply');
    return { accepted: result.decision === 'accept', reply: result.reply.trim().replace(/\s+/g, ' ') };
}
