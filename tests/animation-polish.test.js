import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { poseSquad } from '../src/motion.js'
import { buildModels } from '../src/models.js'

const make = () => {
  const person={id:101, hp:100, yaw:0, mode:'move',moving:true,x:0,z:0}
  const unit={id:1,side:0,n:1,role:'rifle',x:0,z:0,yaw:0,moving:true,members:[person]}
  return {person,unit,s:{t:0},cache:new Map()}
}

test('固定十赫兹模拟、三十或六十赫兹绘制：匀速步行不再每帧前冲和减速',()=>{
  for (const fps of [30,60]) {
    const {person,unit,s,cache}=make(), dt=1/fps
    const subframes=fps/10, velocities=[]
    for(let frame=0;frame<fps*3;frame++) {
      if(frame%subframes===0){s.t+=.1;unit.z=person.z+=.28}
      const snap=structuredClone(s)
      const a=poseSquad(cache,s,unit,dt)[0]
      assert.deepEqual(s,snap)
      assert(person.z-a.z<.57 && a.z<=person.z+1e-9)
      if(frame>fps)velocities.push(a.velocity)
    }
    assert(Math.max(...velocities)-Math.min(...velocities)<1e-7)
    assert(Math.abs(velocities[0]-2.8)<1e-7)
  }
})

test('急转与停止不产生越界的脚步根位置，停止后追上最后一次模拟坐标',()=>{
  const {person,unit,s,cache}=make(), dt=1/60
  let lastZ=0, lastX=0
  for(let frame=0;frame<240;frame++) {
    if(frame%6===0) {
      s.t+=.1
      if(frame<84)unit.z=person.z+=.26
      else if(frame<156)unit.x=person.x+=.26
      else unit.moving=person.moving=false
    }
    const a=poseSquad(cache,s,unit,dt)[0]
    assert(a.x>=lastX-1e-8 && a.z>=lastZ-1e-8)
    assert(a.x<=person.x+1e-8 && a.z<=person.z+1e-8)
    if(frame) assert(Math.hypot(a.x-lastX,a.z-lastZ)<.09)
    if(frame>200)assert(Math.hypot(a.x-person.x,a.z-person.z)<1e-8 && a.walk<.04)
    lastX=a.x;lastZ=a.z
  }
})

test('重型装甲与原装甲车具有独立艺术批次，迷雾不会显示隐藏单位',()=>{
  const scene=new T.Scene(),models=buildModels(scene,0)
  const apc={id:1,n:1,role:'apc',side:0,x:0,z:0,yaw:0}
  const tank={...apc,id:2,x:8,variant:'tank'}
  const sim={t:0,units:[apc,tank],casualties:[]}
  const snapshot=structuredClone(sim)
  const mesh=(name)=>scene.children[0].children.find(m=>m.name===name)
  models.sync(sim,.1)
  assert.equal(mesh('vehicleapc0false').count,1)
  assert.equal(mesh('vehicleapcTank0false').count,1)
  assert.equal(mesh('trackTankfalse').count,2)
  assert.equal(mesh('turretTank0false').count,1)
  assert.equal(mesh('wheelTank0false').count,10)
  assert.equal(mesh('wheel0false').count,8)
  assert.deepEqual(sim,snapshot)
  for(const m of scene.children[0].children)assert(m.instanceMatrix.array.every(Number.isFinite))
  models.sync(sim,.1,u=>u.id===apc.id)
  assert.equal(mesh('vehicleapc0false').count,1)
  assert.equal(mesh('vehicleapcTank0false').count,0)
  assert.equal(mesh('trackTankfalse').count,0)
  models.dispose()
})
