import test from 'node:test'
import assert from 'node:assert/strict'
import {Sim} from '../src/sim.js'

test('field mode starts both sides in own areas and landmarks cannot give score',()=>{
  const s=new Sim({mode:'field',difficulty:'standard',scale:'large'})
  assert.equal(s.mode,'field')
  assert(s.units.filter(u=>u.n&&!u.abandoned).every(u=>u.side?u.x>0:u.x<0))
  assert.equal(s.units.filter(u=>u.variant==='tank').length,2)
  assert.equal(s.network[0].online.length,0); assert.equal(s.network[1].online.length,0)
  for(const o of s.objectives){o.taken=true;o.online=true;}
  s.victory(); assert.equal(s.result,null)
})
test('field victory requires sustained low opponent score and resets if recovered',()=>{
  const s=new Sim({mode:'field'})
  const combat=s.units.filter(u=>u.side&&['rifle','reserve','apc','scout','sniper','mg','at'].includes(u.role)&&u.n)
  const restore=combat.map(u=>u.n)
  for(const u of combat) u.n=0
  s.t=10;s.victory();assert.equal(s.fieldStatus().phase,'winning')
  s.t=24;s.victory();assert.equal(s.result,null)
  combat.forEach((u,i)=>u.n=restore[i])
  s.t=24.5;s.victory();assert.equal(s.fieldStatus().phase,'engage')
  for(const u of combat)u.n=0
  s.t=26;s.victory();s.t=40.9;s.victory();assert.equal(s.result,null)
  s.t=41;s.victory();assert(s.result.win)
})
test('timeout equal scores draw; campaign preserves node mode',()=>{
  const s=new Sim({mode:'field'});s.t=s.limit;s.victory();assert(s.result.draw)
  const c=new Sim({mode:'field',operation:true});assert.equal(c.mode,'nodes')
})
test('field match steps deterministically, leaves landmarks neutral, standard reserves activate',()=>{
  const cfg={mode:'field',difficulty:'standard',seed:337},a=new Sim(cfg),b=new Sim(cfg)
  for(let i=0;i<450;i++){a.step();b.step();}
  assert.deepEqual(a.fieldStatus(),b.fieldStatus())
  assert(a.objectives.every(o=>o.owner===null&&!o.online&&!o.taken))
  assert(a.command[1].fieldReserveReleased)
})
