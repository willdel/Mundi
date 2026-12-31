import { esc, type CharacterRule } from '../core/store.js';
import { changes, limits, numbers, switches } from '../sim/characterfx.js';

export function characterPanel(prefix:'ix'|'ec',p:CharacterRule={}) {
    const fields=(group:typeof limits|typeof changes)=>Object.entries(group).map(([key,label])=>{
        const k=key as keyof typeof numbers;
        if (prefix==='ix' && k==='minLust') return '';
        const min=group===changes || k==='minFriendship'?-100:0;
        return `<label>${label}<input type="number" step="any" min="${min}" max="100" data-input="${prefix}-character" data-focus="${prefix}-${k}" data-k="${k}" placeholder="${group===changes?'0':'Any'}" value="${esc(String(p[k]??''))}"></label>`;
    }).join('');
    return `<fieldset><legend>Character requirements</legend><small>Leave blank to skip a check. All selected conditions must match. Higher Inhibition means more reserved.</small>
    <div class="mu-row">${fields(limits)}</div></fieldset>
    <fieldset><legend>Character effects</legend>
    <small>Signed changes applied once ${prefix==='ix'?'when your message posts, before the reply':'when narration posts'}. Positive Inhibition increases restraint. Lust and Inhibition require adult meters.</small>
    <div class="mu-row">${fields(changes)}</div>
    ${Object.entries(switches).map(([k,label])=>`<label class="mu-check"><input type="checkbox" data-input="${prefix}-character" data-k="${k}" ${p[k as keyof typeof switches]!==false?'checked':''}>${label}</label>`).join('')}
    <small>Options affect positive relationship gains. Attraction restrictions and tier caps still apply.</small></fieldset>`;
}
export function editCharacter(target:{character?:CharacterRule},el:HTMLInputElement) {
    const key=el.dataset.k;
    if (!key) return;
    const p=target.character??={};
    if (Object.hasOwn(switches,key)) p[key as keyof typeof switches]=el.checked;
    if (Object.hasOwn(numbers,key)) {
        const k=key as keyof typeof numbers;
        if (el.value==='' && !el.validity?.badInput) delete p[k];
        else p[k]=el.validity?.badInput?NaN:Number(el.value);
    }
}
