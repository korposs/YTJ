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
  box('Редактор фотографии','<div class="tools83">'+choice83('Инструмент','tool',[['pen','Кисть'],['erase','Ластик'],['text','Текст'],['crop','Обрезать']],'pen')+field('Цвет','ink','#a33aff','type=color')+field('Толщина','width','10','type=range min=1 max=80')+'</div><div id="actions83"></div><div id="sheet34"><canvas id="paint83"></canvas></div><small>Проведи по фото. Для обрезки выдели область, для текста нажми на фото. Перетащи надпись или дважды нажми для правки. Ctrl+Z / Ctrl+Y. Сохранение в PNG, до 2560 пикселей.</small>',async()=>{
    if(uploadList[index]!==f||uploading)return
    finishText();selected=null;show()
    const blob=await new Promise(r=>canvas.toBlob(r,'image/png'))
    if(!blob||blob.size>12582912)throw Error('Фото больше 12 МБ. Уменьши его обрезкой.')
    URL.revokeObjectURL(f.url);f.file=new File([blob],'edited.png',{type:'image/png'});f.url=URL.createObjectURL(blob);draft()
  },'Применить')
  const canvas=$('#paint83'),g=canvas.getContext('2d'),layer=document.createElement('canvas'),p=layer.getContext('2d'),form=$('#form').elements
  const ratio=Math.min(1,2560/Math.max(img.width,img.height))
  const ops=[],redo=[]
  let active=null
  let objects=new Map(),selected=null,editor=null,drag=null,serial=0
  const sheet=$('#sheet34')
  const font=o=>'bold '+Math.max(14,o.width*4)+'px sans-serif'
  function change(op){
    ops.push(op);redo.length=0;redraw()
  }
  function finishText(cancel=false){
    if(!editor)return
    const {input,object}=editor
    editor=null
    const text=input.value.trim()
    input.remove();canvas.tabIndex=-1;canvas.focus({preventScroll:true})
    if(!cancel&&text!==object.text&&(text||objects.has(object.id)))change({...object,text})
    else show()
  }
  function editText(object){
    const input=document.createElement('input')
    input.type='text';input.maxLength=100;input.placeholder='Текст';input.value=object.text
    editor={input,object}
    input.className='object34'
    const ratio=canvas.clientWidth/canvas.width
    Object.assign(input.style,{left:Math.min(Math.max(0,canvas.clientWidth-140),object.x*ratio)+'px',top:Math.max(0,object.y*ratio-4)+'px',color:object.ink,fontSize:Math.max(15,object.width*4*ratio)+'px'})
    input.onkeydown=e=>{
      if(['Escape','Enter'].includes(e.key)){e.preventDefault();e.stopPropagation();finishText(e.key==='Escape')}
    }
    input.onblur=()=>finishText()
    sheet.append(input);input.focus();input.select();show()
  }
  function hit(x,y){
    return [...objects.values()].reverse().find(o=>{
      g.font=font(o)
      return x>=o.x-5&&x<=o.x+g.measureText(o.text).width+5&&y>=o.y-5&&y<=o.y+Math.max(14,o.width*4)+5
    })
  }
  form.tool.onchange=()=>{selected=null;show()}
  for(const field of [form.ink,form.width])field.addEventListener('change',()=>{
    const o=objects.get(selected)
    if(o)change({...o,ink:form.ink.value,width:+form.width.value})
  })
  const listener=new AbortController()
  modal.addEventListener('close',()=>listener.abort(),{once:true})
  document.addEventListener('keydown',e=>{
    if(!canvas.isConnected||!modal.open)return
    if(editor||active||drag)return
    const key=e.code
    if((e.ctrlKey||e.metaKey)&&['KeyZ','KeyY'].includes(key)){
      e.preventDefault();selected=null;$('#actions83').children[key==='KeyY'||e.shiftKey?1:0].click()
    }else if(key==='Delete'&&objects.has(selected)){
      e.preventDefault();change({...objects.get(selected),text:''});selected=null
    }
  },{signal:listener.signal})
  function redraw(){
    let base=document.createElement('canvas')
    base.width=Math.max(1,Math.round(img.width*ratio));base.height=Math.max(1,Math.round(img.height*ratio))
    base.getContext('2d').drawImage(img,0,0,base.width,base.height)
    layer.width=base.width;layer.height=base.height
    objects.clear()
    for(const op of ops){
      if(op.tool==='text'){
        if(op.text)objects.set(op.id,{...op});else objects.delete(op.id)
        continue
      }
      for(const o of objects.values()){
        if(op.tool==='crop'){o.x-=op.x;o.y-=op.y}
        if(op.tool==='rotate')[o.x,o.y]=[base.height-o.y-Math.max(14,o.width*4),o.x]
      }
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
    for(const o of objects.values()){
      if(editor?.object.id===o.id)continue
      g.save();g.textBaseline='top';g.font=font(o);g.fillStyle=o.ink;g.fillText(o.text,o.x,o.y)
      if(o.id===selected){
        g.strokeStyle='#ad81ff';g.lineWidth=Math.max(1,canvas.width/canvas.clientWidth);g.setLineDash([6,4])
        g.strokeRect(o.x-4,o.y-4,g.measureText(o.text).width+8,Math.max(14,o.width*4)+8)
      }
      g.restore()
    }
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
    e.preventDefault();finishText()
    const [x,y]=point(e),o=hit(x,y)
    if(o&&tool==='text'){
      selected=o.id;form.ink.value=o.ink;form.width.value=o.width
      drag={o,x,y,ox:o.x,oy:o.y};canvas.setPointerCapture(e.pointerId);show();return
    }
    selected=null
    if(tool==='text'){
      selected=++serial
      editText({id:selected,tool,x,y,ink:form.ink.value,width:+form.width.value,text:''});return
    }
    active={tool,points:[[x,y]],ink:form.ink.value,width:+form.width.value}
    canvas.setPointerCapture(e.pointerId)
    if(tool!=='crop'){stroke(active);show()}
  }
  canvas.ondblclick=e=>{const o=hit(...point(e));if(o&&form.tool.value==='text')editText(o)}
  canvas.onpointermove=e=>{
    if(drag){
      const [x,y]=point(e)
      drag.o.x=Math.max(0,Math.min(canvas.width-10,drag.ox+x-drag.x))
      drag.o.y=Math.max(0,Math.min(canvas.height-12,drag.oy+y-drag.y))
      show();return
    }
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
    if(drag){
      const {o,ox,oy}=drag;drag=null
      if(o.x!==ox||o.y!==oy)change({...o})
      return
    }
    if(!active)return
    const op=active;active=null
    if(op.tool==='crop'){
      const [x,y]=op.points[0],[x1,y1]=point(e)
      Object.assign(op,{x:Math.min(x,x1),y:Math.min(y,y1),w:Math.abs(x1-x),h:Math.abs(y1-y)})
      if(op.w<4||op.h<4)return show()
    }
    ops.push(op);redo.length=0;redraw()
  }
  canvas.onpointercancel=()=>{drag=null;active=null;redraw()}
  modal.addEventListener('close',()=>img.close(),{once:true});redraw()
}
