// Memory as atomic facts. Instead of long AI summaries running in the background (they drift and cost tokens),
// the engine writes short facts as things happen ("You met Bianca at the Café.") and keeps them in the save,
// each one pointing to the people and the place it is about. The AI only ever gets the facts of whoever is in
// the scene right now, and the Journal lists them all, in order, without asking the AI anything.
// A fact's text is an English template ("{u} met {0} at {1}."): {u} is the player (their name for the AI, "You" on
// screen), {0}, {1}… the names in it. It is translated on screen like the rest of Mundi.
import { cfg, type MemoryWeight, nowAbs, type Save } from '../core/store.js';
import type { WorldDef } from '../core/world.js';
import { placeOf, playerHomeId } from './places.js';
import { personaName } from '../st/bridge.js';
import { seenAs } from './hooks.js';
export { seenAs };

export type Visibility = 'personal'|'private'|'shared'|'public'|'world';
export interface Awareness {
    visibility: Visibility;
    participants: string[];
    witnesses: string[];
    informed: string[];
}
type Access = Partial<Awareness>;

// A subject need not be a participant. Never infer witnesses from the address.
// Old records have subjects only, so limit direct recall to those named avatars.
function awareness(who:string[], access:Access, kind?:string, place=''):Awareness {
    const participants=[...new Set(access.participants ?? who)];
    const witnesses=[...new Set(access.witnesses)].filter(a=>!participants.includes(a));
    const informed=[...new Set(access.informed)].filter(a=>!participants.includes(a) && !witnesses.includes(a));
    const sensitive=place.startsWith('home:') || ['love','plan','thread','family'].includes(kind??'');
    const visibility=access.visibility ?? (sensitive? 'private':'shared');
    return {visibility,participants,witnesses,informed};
}
export const knowledgeOf=(f:Fact)=>f.awareness ?? awareness(f.who,{},f.kind,f.place);
export const canSpread=(f:Fact)=>['world','public','shared'].includes(knowledgeOf(f).visibility);
export function knows(f:Fact,avatar:string) {
    if (f.forgot?.includes(avatar)) return false;
    const k=knowledgeOf(f);
    return k.visibility==='world' || k.visibility==='public' || k.participants.includes(avatar)
        || k.witnesses.includes(avatar) || k.informed.includes(avatar);
}
export function tell(f:Fact, avatar:string) {
    const k=f.awareness??=knowledgeOf(f);
    if (f.forgot) f.forgot=f.forgot.filter(a=>a!==avatar);
    if (!knows(f,avatar)) k.informed.push(avatar);
}

export const memoryFields={
    routineDays:['Routine recall (days)',7,1,365],
    importantDays:['Important recall (days)',30,1,365],
    limit:['Maximum facts',6,1,12],
    characters:['Fact text (characters)',600,100,1800]
} as const;

export function memoryOptions(g:Save) {
    const options=cfg(g).memory;
    function value(k:keyof typeof memoryFields) {
        const [,fallback,min,max]=memoryFields[k], n=options?.[k];
        return typeof n==='number' && Number.isFinite(n) ? Math.max(min,Math.min(max,Math.round(n))) : fallback;
    }
    return {routineDays:value('routineDays'),importantDays:value('importantDays'),
        limit:value('limit'),characters:value('characters'),conversations:options?.conversations===true};
}

// Templates are engine-authored, so old saves get the same milestones without rewriting the journal.
function weight(kind:string|undefined,t:string):MemoryWeight {
    if (kind==='meet' || ((kind==='love'||kind==='life') &&
        /started dating|got engaged|got married|got divorced|broke up|called off their engagement|started something casual|stopped seeing each other/.test(t))) return 'milestone';
    return ['family','gift','love','life','goal','crisis'].includes(kind??'')?'important':'routine';
}
export const importanceOf=(f:Fact)=>f.importance??weight(f.kind,f.t);

export interface Fact { pinned?:boolean; edited?:string; importance?: MemoryWeight; awareness?: Awareness; id: string; at: number; place: string; who: string[]; t: string; a?: string[]; kind?: string; u?: string; forgot?: string[] }   // u: who "{u}" was (the one being played then); forgot: who no longer remembers it (A fresh start)


export const facts = (g: Save): Fact[] => (((g as any).facts ??= []) as Fact[]);

// Writes a fact. `who`: the people it is about (their avatars); `place`: where it happened (by default, here).
export function note(g: Save, t: string, a: string[] = [], who: string[] = [], place = g.player.loc, kind = 'event', access:Access & {importance?:MemoryWeight}={}): Fact {
    const store=g as Save & {factSequence?:number};
    store.factSequence=Math.max(store.factSequence??0,facts(g).length)+1;
    const f: Fact = { importance:access.importance??weight(kind,t), awareness:awareness(who,access,kind,place), id: `k${nowAbs(g)}_${store.factSequence}`, at: nowAbs(g), place, who: [...new Set(who)], t, a, kind, u: seenAs.map(f => f(g)).find(Boolean) || personaName() };
    const list = facts(g);
    // Match the people and their access as well as the event text.
    // the same thing twice in a row (two clicks) is one fact
    const last = list.at(-1);
    if (kind!=='manual' && last && !last.edited && !last.pinned && last.place===place && last.kind===kind && last.u===f.u && !last.forgot?.length &&
        importanceOf(last)===f.importance && last.t===f.t && f.at>=last.at && f.at-last.at<30 &&
        JSON.stringify(last.a)===JSON.stringify(f.a) && JSON.stringify(last.who)===JSON.stringify(f.who) &&
        JSON.stringify(knowledgeOf(last))===JSON.stringify(f.awareness)) return last;
    list.push(f);

    return f;
}

// Text written for the player ("You nail the chorus") told to the AI: quoted, as what {{user}} was told, so the AI
// never reads "you" as itself.
export const toldAs = (t: string) => (/\b(you|your|yours|yourself)\b/i.test(t) ? `(as {{user}} was told: "${t.trim()}")` : t);
export const fill = (t: string, a: string[] = [], u = 'You') => t.replace(/\{u\}/g, u).replace(/\{(\d)\}/g, (_, n) => a[Number(n)] ?? '');
// someone else (an earlier character you played) did it: their name, not yours
export const factText = (f: Fact, u = 'You') => f.edited ?? fill(f.t, f.a, f.u && f.u !== personaName() ? f.u : u);
export const placeName = (g: Save, w: WorldDef, id: string) => (id === playerHomeId ? 'home' : id === 'out' ? 'out of the house' : placeOf(g, w, id)?.name ?? id);

// The journal retains the underlying event even after a character forgets it.
export const factsOf = (g: Save, avatar: string, n = 6) => facts(g).filter(f => knows(f,avatar)).slice(-n);
export const factsAt = (g: Save, place: string, n = 3) => facts(g).filter(f => f.place===place && ['public','world'].includes(knowledgeOf(f).visibility)).slice(-n);

export function forgetFacts(g: Save, avatar: string) {
    for (const f of facts(g)) if (knows(f,avatar)) (f.forgot??=[]).push(avatar);
}

// Pinning changes selection priority and expiry, never the audience or the budget.
export function recallState(f:Fact, now:number, opt:ReturnType<typeof memoryOptions>) {
    if (f.at>now) return 'Upcoming';
    if (f.pinned) return 'Pinned';
    const level=importanceOf(f);
    if (level==='milestone') return 'Permanent';
    return now-f.at >= 1440*(level==='routine'?opt.routineDays:opt.importantDays) ? 'Expired' : 'Eligible';
}

// The shared generation prompt is visible to every character, including strangers.
// Select once for the entire scene, independent of the number of people present.
export function memoryLines(g: Save, w: WorldDef, present: { avatar: string; name: string }[], me: string, topic=""): string[] {
    if (!present.length) return [];
    const opt=memoryOptions(g), now=nowAbs(g);
    const ignore=new Set(['this','that','they','your','with','have','what','when','about','from','said','remember','would','their','there','were','could','will']);
    const terms=new Set((topic.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)??[]).filter(word=>!ignore.has(word)));
    const ranked:{f:Fact;score:number}[]=[];
    for (const f of facts(g)) {
        const importance=importanceOf(f), age=(now-f.at)/1440;
        const state=recallState(f,now,opt);
        if (state==='Upcoming' || state==='Expired') continue;
        if (!present.every(r=>knows(f,r.avatar))) continue;
        if (!f.pinned && knowledgeOf(f).visibility==='public' && f.place!==g.player.loc && !present.some(r=>f.who.includes(r.avatar))) continue;
        const related=terms.size && factText(f,me).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)?.some(word=>terms.has(word));
        const score=(f.pinned?100:0)+(related?10:0)+(importance==='milestone'?3:importance==='important'?2:0)
            +(f.place===g.player.loc?1:0)+5/(1+age);
        ranked.push({f,score});
    }
    ranked.reverse().sort((a,b)=>b.score-a.score);
    const selected:{text:string;at:number}[]=[];
    const seen=new Set<string>();
    let remaining=opt.characters;
    for (const {f} of ranked) {
        if (selected.length>=opt.limit || remaining<20) break;
        const body=factText(f,me).replace(/\s+/g,' ');
        if (seen.has(body)) continue;
        const line=`(day ${Math.floor(f.at/1440)}, ${placeName(g,w,f.place)}) ${body}`;
        if (line.length>remaining && selected.length) continue;
        const text=line.length>remaining?line.slice(0,remaining-1)+'…':line;
        selected.push({text,at:f.at});
        seen.add(body);
        remaining-=text.length+1;
    }
    if (!selected.length) return [];
    const owner=present.length===1 ? present[0].name.slice(0,48)+' remembers' : 'Everyone here remembers';
    return [`What ${owner}: ${selected.sort((a,b)=>a.at-b.at).map(x=>x.text).join(' ')}`];
}
