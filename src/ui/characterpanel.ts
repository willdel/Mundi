import { esc, type CharacterRule } from '../core/store.js';
import { changes, limits, numbers, switches } from '../sim/characterfx.js';

import { levels, audiences, access } from '../sim/privacy.js';

export function characterPanel(prefix:'ix'|'ec',p:CharacterRule={}) {
    const fields=(group:typeof limits|typeof changes)=>Object.entries(group).map(([key,label])=>{
        const k=key as keyof typeof numbers;
        if (prefix==='ix' && k==='minLust') return '';
        const min=group===changes || k==='minFriendship'?-100:0;
        return `<label>${label}<input type="number" step="any" min="${min}" max="100" data-input="${prefix}-character" data-focus="${prefix}-${k}" data-k="${k}" placeholder="${group===changes?'0':'Any'}" value="${esc(String(p[k]??''))}"></label>`;
    }).join('');
    const options=(key:'privacy'|'audience',labels:Record<string,string>)=>Object.entries(labels).map(([id,label])=>
        `<label class="mu-check"><input type="checkbox" data-input="${prefix}-character" data-k="${key}" value="${id}" ${p[key]?.some(v=>v===id)?'checked':''}>${label}</label>`).join('');
    return `<fieldset><legend>Privacy and surroundings</legend>
    <small>Leave a group empty for any. Each group must match. Set location overrides under World → Privacy.</small>
    <h4>Location</h4>${options('privacy',levels)}
    <h4>Who else is here?</h4>${options('audience',audiences)}
    <small>Excludes you and the selected character. Background crowds count as strangers. Talking alone does not remove bystanders.</small>
    <label>Access<select data-input="${prefix}-character" data-k="entry"><option value="">Any</option>
    ${Object.entries(access).map(([id,label])=>`<option value="${id}" ${p.entry===id?'selected':''}>${label}</option>`).join('')}</select></label>
    </fieldset><fieldset><legend>Character requirements</legend><small>Leave blank to skip a check. All selected conditions must match. Higher Inhibition means more reserved.</small>
    <div class="mu-row">${fields(limits)}</div></fieldset>
    <fieldset><legend>Character effects</legend>
    <small>Signed changes applied once ${prefix==='ix'?'on acceptance with AI response options, otherwise when your message posts':'when narration posts'}. Positive Inhibition increases restraint. Lust and Inhibition require adult meters.</small>
    <div class="mu-row">${fields(changes)}</div>
    ${Object.entries(switches).map(([k,label])=>`<label class="mu-check"><input type="checkbox" data-input="${prefix}-character" data-k="${k}" ${p[k as keyof typeof switches]!==false?'checked':''}>${label}</label>`).join('')}
    <small>Options affect positive relationship gains. Attraction restrictions and tier caps still apply.</small></fieldset>`;
}
export function editCharacter(target:{character?:CharacterRule},el:HTMLInputElement) {
    const key=el.dataset.k;
    if (!key) return;
    const p=target.character??={};
    if (key==='privacy'||key==='audience') {
        const values=new Set<string>(p[key]);
        if (el.checked) values.add(el.value); else values.delete(el.value);
        Object.assign(p,{[key]:[...values]});
        return;
    }
    if (key==='entry') {
        if (el.value==='open'||el.value==='secluded') p.entry=el.value; else delete p.entry;
        return;
    }
    if (Object.hasOwn(switches,key)) p[key as keyof typeof switches]=el.checked;
    if (Object.hasOwn(numbers,key)) {
        const k=key as keyof typeof numbers;
        if (el.value==='' && !el.validity?.badInput) delete p[k];
        else p[k]=el.validity?.badInput?NaN:Number(el.value);
    }
}
