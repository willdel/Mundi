import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stage, browser, world } from './env.mjs';
const ext = stage(fileURLToPath(new URL('../', import.meta.url)), 'workoutfits');
const D = p => import(pathToFileURL(ext + '/dist/' + p + '.js'));
browser({ mundi: JSON.parse(readFileSync(new URL('./fixtures/v0.1.0-modern.json', import.meta.url), 'utf8')) });
const ctx = globalThis.__ctx;
ctx.getRequestHeaders = () => ({});
const W = await D('core/world');
W.registerWorld(world(ext, 'modern'));
const { state, game, cfg, nowAbs } = await D('core/store');
await D('sim/rel');
const { worldCfgHtml } = await D('ui/worldcfg');
const { ACT } = await D('ui/reg');
const { workFolders, applyDress, dressLine, needFor } = await D('sim/dress');
const { workingAt } = await D('sim/people');
const { outfitOf } = await D('st/bridge');
const { shiftAt } = await D('sim/dayplan');
const g = game(), w = W.getWorld(g.world), a = 'ex0.png', r = g.cast[a];
const setTime = t => { g.day = Math.floor(t/1440); g.minutes = t%1440; };
function findShift() {
    for (let t=1440; t<30*1440; t+=60) {
        setTime(t);
        const place = workingAt(g,w,r,t);
        if (!place) continue;
        g.player.loc = place;
        (g.social ??= {}).stays = [{ avatar:a, loc:place, until:1e9 }];
        return t;
    }
    assert.fail('No shift');
}
const t = findShift();
const draw = (...folders) => {
    applyDress(g,w,()=>folders);
    return outfitOf(a);
};
assert.equal(draw('Uniform'),'Uniform');
assert.match(dressLine(g,w), /Uniform/);
const list = workFolders(' Blue, Red, blue, ,Green ');
assert.deepEqual(list,['Blue','Red','Green']);
ACT['wc-tab']({dataset:{tab:'uniforms'}});
assert.match(worldCfgHtml(),/data-job="barista"/);
const input = {value:'Blue, Red, blue, Green'};
await ACT['wc-uniform']({dataset:{job:r.occupation},parentElement:{querySelector:()=>input}});
assert.deepEqual(cfg(g).workOutfits[r.occupation],list);
assert.match(worldCfgHtml(),/Blue, Red, Green/);
const pick = draw('Red','Blue','Uniform');
assert.ok(['Red','Blue'].includes(pick));
setTime(t+30);
assert.equal(draw('Red','Blue'),pick);
g.manualOutfits = { [a]:'Casual' };
assert.match(dressLine(g,w),/Casual/);
delete g.manualOutfits;
assert.equal(draw('Green'),'Green');
assert.equal(draw('uniform'),'uniform');
assert.equal(draw(),'');
setTime(t+5);
assert.equal(draw('Red','Blue'),pick);
setTime(t+12*60);
assert.equal(draw('Uniform'),'');
const night = { ...w, occupations:w.occupations.map(o=>o.id===r.occupation ?
    {...o,hours:[22,5],shift:7,schedule:{days:7,from:22,to:5}} : o) };
const seeds = new Set();
for (let day=1; day<=14; day++) {
    const time = day*1440+23*60;
    const shift = shiftAt(g,night,r,time);
    if (!shift || shift.to <= time+120) continue;
    setTime(time);
    const seed = needFor(g,night,a)?.work?.seed;
    assert.ok(seed !== undefined);
    setTime(time+120);
    assert.equal(needFor(g,night,a)?.work?.seed,seed);
    seeds.add(seed);
}
assert.ok(seeds.size > 1);
console.log('Employee work outfits passed');
