// Usage: node tools/planner.js <none|round|small|oval|stadium> [seconds 60] [beam 30]
// Existence check: can a planner (beam search, decisions every 6 ticks = 0.1 s) survive each arena?
const Sim=require('../src/sim.js');const BASE=require('../config.json').values;
const bk=process.argv[2], secs=+process.argv[3]||60, W=+process.argv[4]||60, STEP=6;
const cfg=Object.assign({},BASE,{'run.end_mode':'endless','nearmiss.gap':1.5,'nearmiss.min_time':0.2,'nearmiss.rearm_m':2.0,'arena.block':bk});
let r0=Sim.createRun(cfg,1); Sim.step(r0,true);
let beam=[{r:r0,held:false,minc:99}];
const t0=Date.now();
for(let k=0;k<secs*60/STEP;k++){
  const next=[];
  for(const b of beam) for(const h of [false,true]){
    const r=Sim.cloneRun(b.r); let m=b.minc;
    for(let i=0;i<STEP&&!r.over;i++){Sim.step(r,h); m=Math.min(m,r.clearance); r._t=(r._t||0)+1; if(Math.abs(r.slip)>0.17) r._s=(r._s||0)+1; r._c=(r._c||0)+Math.min(r.clearance,20);}
    if(!r.over){ let fut=0; for(const h2 of [false,true]){const f=Sim.cloneRun(r);let n=0;while(!f.over&&n<120){Sim.step(f,h2);n++;}fut=Math.max(fut,n);} next.push({r,held:h,minc:m,score:r.distance+Math.min(r.clearance,8)*2+fut*0.5}); }
  }
  if(!next.length){console.log(bk,'planner dies at',(beam[0].r.tick/60).toFixed(1),'s',beam[0].r.distance.toFixed(0),'m');process.exit(0);}
  next.sort((a,b)=>b.score-a.score);
  // keep diversity: dedupe by coarse state
  const seen=new Set(); beam=[];
  for(const n of next){const key=[Math.round(n.r.x),Math.round(n.r.y),Math.round(n.r.heading*4),n.r.nextDir,n.held].join();if(seen.has(key))continue;seen.add(key);beam.push(n);if(beam.length>=W)break;}
}
const b=beam[0];
console.log(bk,'planner alive at',secs,'s:',b.r.distance.toFixed(0),'m, speed',b.r.speed.toFixed(1),'turns/min',(b.r.turns/(b.r.tick/3600)).toFixed(0),'min clearance',b.minc.toFixed(2),'m, slide',Math.round(100*b.r._s/b.r._t)+'%, mean wall',(b.r._c/b.r._t).toFixed(1),'m',((Date.now()-t0)/1000).toFixed(0)+'s');
