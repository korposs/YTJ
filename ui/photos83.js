function clearPhotos83(){for(const f of uploadList)if(f.file)URL.revokeObjectURL(f.url)}
async function prepare83(){
  if(!uploadList.some(f=>f.file))return true
  const files=uploadList, ticket=pasteEpoch
  uploading=true;draft()
  try{
    for(const f of files){
      if(!f.file)continue
      const url=await upload(f.file,true)
      if(!url||ticket!==pasteEpoch||files!==uploadList)return false
      URL.revokeObjectURL(f.url);delete f.file;f.url=url
    }
    return connected&&!!files.length
  }catch(e){toast(e.message);return false}
  finally{if(ticket===pasteEpoch){uploading=false;draft()}}
}
function zoom83(img){
  if(!img)return
  const frame=document.createElement('div')
  frame.className='zoom83';img.replaceWith(frame);frame.append(img)
  let scale=1,x=0,y=0,last
  img.draggable=false
  const draw=()=>{
    const dx=(scale-1)*img.clientWidth/2,dy=(scale-1)*img.clientHeight/2
    x=Math.min(dx,Math.max(-dx,x));y=Math.min(dy,Math.max(-dy,y))
    img.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
    img.style.cursor=scale>1?'grab':'zoom-in'
  }
  frame.title='Колесо — масштаб, перетаскивание — обзор, двойной клик — сброс'
  frame.onwheel=e=>{
    e.preventDefault()
    const r=frame.getBoundingClientRect(),nx=e.clientX-r.left-r.width/2,ny=e.clientY-r.top-r.height/2
    const next=Math.max(1,Math.min(10,scale*Math.exp(-e.deltaY*.002)))
    x=nx-(nx-x)*next/scale;y=ny-(ny-y)*next/scale;scale=next;draw()
  }
  frame.onpointerdown=e=>{last=[e.clientX-x,e.clientY-y];frame.setPointerCapture(e.pointerId)}
  frame.onpointermove=e=>{if(last&&frame.hasPointerCapture(e.pointerId)){x=e.clientX-last[0];y=e.clientY-last[1];draw()}}
  frame.ondblclick=()=>{scale=scale===1?2:1;draw()}
  draw()
}
async function paint83(index){
  if(uploading)return
  const f=uploadList[index],img=await createImageBitmap(f.file,{imageOrientation:'from-image'})
  if(uploadList[index]!==f){img.close();return}
  box('Редактор фотографии','<div class="tools83">'+choice83('Инструмент','tool',[['pen','Кисть'],['erase','Ластик'],['text','Текст'],['crop','Обрезать']],'pen')+field('Цвет','ink','#a33aff','type=color')+field('Толщина','width','10','type=range min=1 max=80')+'</div><input name="caption" placeholder="Текст на фото" hidden maxlength=100><div id="actions83"></div><canvas id="paint83"></canvas><small>Проведи по фото. Для обрезки выдели область, для текста нажми в нужной точке. Сохранение в PNG, до 2560 пикселей.</small>',async()=>{
    if(uploadList[index]!==f||uploading)return
    const blob=await new Promise(r=>canvas.toBlob(r,'image/png'))
    if(!blob||blob.size>12582912)throw Error('Фото больше 12 МБ. Уменьши его обрезкой.')
    URL.revokeObjectURL(f.url);f.file=new File([blob],'edited.png',{type:'image/png'});f.url=URL.createObjectURL(blob);draft()
  },'Применить')
  const canvas=$('#paint83'),g=canvas.getContext('2d'),layer=document.createElement('canvas'),p=layer.getContext('2d'),form=$('#form').elements
  const ratio=Math.min(1,2560/Math.max(img.width,img.height))
  const ops=[],redo=[]
  let active=null
  form.tool.onchange=()=>{form.caption.hidden=form.tool.value!=='text'}
  function redraw(){
    let base=document.createElement('canvas')
    base.width=Math.max(1,Math.round(img.width*ratio));base.height=Math.max(1,Math.round(img.height*ratio))
    base.getContext('2d').drawImage(img,0,0,base.width,base.height)
    layer.width=base.width;layer.height=base.height
    for(const op of ops){
      const {tool,points,ink,width,text}=op
      if(tool==='crop'||tool==='rotate'){
        for(const target of [base,layer]){
          const copy=document.createElement('canvas')
          copy.width=target.width;copy.height=target.height;copy.getContext('2d').drawImage(target,0,0)
          const t=target.getContext('2d')
          if(tool==='rotate'){
            target.width=copy.height;target.height=copy.width
            t.save();t.translate(target.width,0);t.rotate(Math.PI/2);t.drawImage(copy,0,0);t.restore()
          }else{
            target.width=op.w;target.height=op.h;t.drawImage(copy,-op.x,-op.y)
          }
        }
      }else stroke(op)
    }
    canvas.width=base.width;canvas.height=base.height
    canvas.base=base;show()
  }
  function show(){
    g.clearRect(0,0,canvas.width,canvas.height);g.drawImage(canvas.base,0,0);g.drawImage(layer,0,0)
  }
  function stroke(op){
    const {tool,points,ink,width,text}=op
    p.save();p.lineWidth=width;p.strokeStyle=p.fillStyle=ink;p.lineCap=p.lineJoin='round'
    if(tool==='erase')p.globalCompositeOperation='destination-out'
    if(tool==='text'){p.font='bold '+Math.max(14,width*4)+'px sans-serif';p.fillText(text,...points[0])}
    else{
      p.beginPath();p.moveTo(...points[0]);for(const pt of points)p.lineTo(...pt);p.stroke()
      if(points.length===1){p.beginPath();p.arc(...points[0],width/2,0,Math.PI*2);p.fill()}
    }
    p.restore()
  }
  function point(e){
    const r=canvas.getBoundingClientRect()
    return [Math.max(0,Math.min(canvas.width,Math.round((e.clientX-r.left)*canvas.width/r.width))),Math.max(0,Math.min(canvas.height,Math.round((e.clientY-r.top)*canvas.height/r.height)))]
  }
  for(const [name,fn] of [['↶ Отменить',()=>{if(ops.length)redo.push(ops.pop())}],['↷ Повторить',()=>{if(redo.length)ops.push(redo.pop())}],['↻ 90°',()=>{ops.push({tool:'rotate'});redo.length=0}]]){
    const b=document.createElement('button');b.type='button';b.className='smallAction';b.textContent=name;b.onclick=()=>{fn();redraw()};$('#actions83').append(b)
  }
  canvas.onpointerdown=e=>{
    if(e.button||active)return
    const tool=form.tool.value
    if(tool==='text'&&!form.caption.value)return form.caption.focus()
    active={tool,points:[point(e)],ink:form.ink.value,width:+form.width.value,text:form.caption.value}
    canvas.setPointerCapture(e.pointerId)
    if(tool!=='crop'){stroke(active);show()}
  }
  canvas.onpointermove=e=>{
    if(!active)return
    const pt=point(e)
    if(active.tool==='crop'){
      show();const [x,y]=active.points[0]
      g.strokeStyle='#fff';g.lineWidth=3;g.strokeRect(x,y,pt[0]-x,pt[1]-y)
    }else if(active.tool!=='text'){
      active.points.push(pt);stroke({...active,points:active.points.slice(-2)});show()
    }
  }
  canvas.onpointerup=e=>{
    if(!active)return
    const op=active;active=null
    if(op.tool==='crop'){
      const [x,y]=op.points[0],[x1,y1]=point(e)
      Object.assign(op,{x:Math.min(x,x1),y:Math.min(y,y1),w:Math.abs(x1-x),h:Math.abs(y1-y)})
      if(op.w<4||op.h<4)return show()
    }
    ops.push(op);redo.length=0;redraw()
  }
  canvas.onpointercancel=()=>{active=null;redraw()}
  modal.addEventListener('close',()=>img.close(),{once:true});redraw()
}
