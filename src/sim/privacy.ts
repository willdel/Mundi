import { cfg, type Save, type CharacterRule, type PrivacyLevel } from '../core/store.js';
import type { WorldDef } from '../core/world.js';
import { sceneHere, scenePlace, roomNow } from './homerooms.js';
import { isHome } from './places.js';
import { currentRoom, roomType } from './roomtypes.js';
import { backgroundOn } from './scenepeople.js';
import { crowdLevel } from './worldstate.js';

export const levels = { private:'Private', shared:'Semi-private', public:'Public', crowded:'Crowded' };
export const audiences = { alone:'Alone together', known:'Only familiar bystanders', strangers:'Strangers present' };
export const access = { open:'Walk-ins possible', secluded:'Secluded' };
export const privacyKey = (g:Save,w:WorldDef) => JSON.stringify([g.player.loc,roomNow(g,w)?.id??'']);

export function surroundings(g:Save,w:WorldDef) {
    const here=scenePlace(g,w), room=currentRoom(g,w);
    const people=sceneHere(g,w);
    const type=room && roomType(room);
    const home=!!room || !!here?.home || isHome(g.player.loc);
    const override=cfg(g).privacy?.[privacyKey(g,w)];
    const enclosed=home || here?.private;
    const ambient=!enclosed && backgroundOn(w,here) ? crowdLevel(g,w,g.player.loc,true) : 0;
    const automatic:PrivacyLevel = home ? (type==='bed'||type==='bath'?'private':'shared') :
        here?.private ? 'private' : people.length>=5 || (ambient>0 && crowdLevel(g,w,g.player.loc)>=3) ? 'crowded':'public';
    const level=override?.level??automatic;
    const background=level==='crowded'||(level==='public' && ambient>0);
    const entry=override?.entry??'open';
    return {people,level,automatic,entry,background,name:here?.name??g.player.loc};
}

export function privacyMatches(g:Save,w:WorldDef,who:string,p:CharacterRule) {
    if (!p.privacy?.length && !p.audience?.length && !p.entry) return true;
    const s=surroundings(g,w);
    if (!s.people.some(x=>x.avatar===who)) return false;
    if (p.privacy?.length && !p.privacy.includes(s.level)) return false;
    if (p.entry && p.entry!==s.entry) return false;
    const others=s.people.filter(x=>x.avatar!==who);
    const audience=s.background || others.some(x=>!x.met) ? 'strangers' : others.length ? 'known' : 'alone';
    return !p.audience?.length || p.audience.includes(audience);
}

/** The setting is observable regardless of relationship or adult settings. */
export function privacyContext(g:Save,w:WorldDef):string {
    const s=surroundings(g,w);
    const count=s.people.length;
    const cast=count===0?'no other characters here':count===1?'one other character here':count+' other characters here';
    const background=s.background?'background bystanders present':'no background crowd';
    const entry=s.entry==='open'?'someone could enter':'secluded';
    return `Privacy: ${levels[s.level]}; ${cast}, ${background}; ${entry}.`;
}
