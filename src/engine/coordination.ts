import { HZ, type Gesture, type HandMotion } from './motion.ts'
import { clamp, sign } from './types.ts'
import { groupAttacks } from './transfer.ts'

export function coordinate(motions: HandMotion[]) {
  const gestures = motions.flatMap(m => m.tracks.flat()).sort((a,b) => a.note.start - b.note.start)
  const next = new Map<number,Gesture>()
  for(const g of gestures.slice().reverse()) {
    const n = next.get(g.note.pitch)
    if (n && n.contact < g.note.end + .012) {
      if(n.note.start<g.note.end-.02&&n.note.end-n.note.start<.05){n.contact+=.032;n.lift+=.009}
      g.lift = n.contact - .004
      if (g.note.finger!==n.note.finger && !g.position&&!n.position){
        const back=g.note.finger>n.note.finger?g:n
        const front=back===g?n:g
        back.contactZ = g.key.black ? -104 : -40
        front.contactZ = g.key.black ? -74 : -15
      }
      g.release = .021
    }
    next.set(g.note.pitch, g)
  }
  for(const m of motions){
    m.clearance = {start:-1,end:Infinity,limit:.25}
    m.coordinated = true
    const gs=m.tracks.flat()
    for (const track of m.tracks) for(let j=1;j<track.length;j++){
       const g=track[j-1], n=track[j]
       if (g.key!==n.key && n.contact<g.note.end+.02){
         g.lift=Math.min(g.lift,n.contact-.010)
         g.release=.018
       }
    }
    for(const track of m.tracks) for(let j=1;j<track.length;j++){
      const g=track[j-1], n=track[j]
      if(n.key===g.key&&g.note.end+.05>n.note.start&&!g.position&&!n.position&& !g.key.black && (gs.some(a=>a.note.finger===1&&a.key.black&&(a.note.start===g.note.start||a.note.start===n.note.start)))){
        n.deep=g.deep=true
      }
    }
    for (const track of m.tracks) for(let j=1;j<track.length;j++){
      const g=track[j-1], n=track[j]
      if(g.note.end+.02<n.note.start)continue
      if(!n.key.black&&n.note.finger>1&&g.key!==n.key&&gs.some(a=>a.note.finger===1&&a.key.black&&a.note.start===n.note.start)){
        if(!g.key.black){g.deep=true;g.contactZ=-91}
        const before=gestures.find(a=>a.key===n.key&&a.note.end===n.note.start&&a.note.side!==n.note.side)
        if(before)before.contactZ=-8
      }
    }
    m.anchors = m.anchors.map(a=>{
      const group = gs.filter(g=>Math.abs(a.time-g.note.start)<.012)
      const g = group[0]
      if (!g) return a
      if (group.some(g=>g.note.finger===1&&g.key.black)){
        for(const g of group) if(!g.key.black){g.deep=true;g.contactZ=undefined}
      }
      if(g.position==='over'&&g.contactZ && g.note.finger===2&& !g.deep){
        if(g.contactZ < -40){g.deep=true;g.contactZ=-91}
        else return {...a,z:15,height:58}
      }
      if(g.position==='over')return {...a,x:a.x+sign(m.side)*10,z: -62, height:74}
      if(g.position==='front')return {...a,z:70,height:40}
      return {...a,x:a.x+sign(m.side)*10,z:a.z+6}
    })
  }
}
