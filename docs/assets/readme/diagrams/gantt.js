// data: {title, sub, max, step, rows:[{tag,color,bars:[{a,b,label,soft,bg}]}]}
function mmss(s){return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
function draw(d){
  const W=1040-96-28, x=s=>s/d.max*W;
  let h=`<div class="g"><h3>${d.title}</h3><div class="sub">${d.sub}</div><div class="plot">`;
  for(let s=0;s<=d.max;s+=d.step)h+=`<div class="grid" style="left:${x(s)}px"></div>`;
  for(const r of d.rows){
    h+=`<div class="row"><div class="tag" style="background:${r.color}">${r.tag}</div>`;
    for(const b of r.bars){
      const w=x(b.b-b.a), inside=b.label.length*15.5<w-24;
      h+=`<div class="bar${b.soft?' soft':''}" style="left:${x(b.a)}px;width:${w}px;background:${b.bg||r.color}">${inside?b.label:''}</div>`;
      if(!inside)h+=`<div class="out" style="left:${x(b.b)+16}px;color:${r.color}">${b.label}</div>`;
      if(!b.soft)h+=`<div class="end" style="left:${x(b.b)}px"></div>`;
    }
    h+=`</div>`;
  }
  h+=`<div class="axis">`;
  for(let s=0;s<=d.max;s+=d.step)h+=`<div class="tick" style="left:${x(s)}px">${mmss(s)}</div>`;
  h+=`</div></div><div class="note">${d.note}</div></div>`;
  document.querySelector('.canvas').innerHTML=h;
}
