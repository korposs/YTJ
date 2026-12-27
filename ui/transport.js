// 0.8.2 — Prefer WebSocket. Use acknowledged HTTPS frames only on failure.
const connectionLog=[]
let canPoll=false,usePoll=false,shortDrops=0,viaBrowser=false
function netLog(line){
  connectionLog.push(new Date().toLocaleTimeString('ru')+'  '+line)
  if(connectionLog.length>14)connectionLog.shift()
  const log=document.getElementById('netReport')
  if(log)log.textContent=connectionLog.join('\n')
}
function netReady(state){
  canPoll=state.poll===true
  const domain=state.origin?new URL(state.origin).hostname:location.hostname
  netLog(domain+' · HTTPS OK'+(state.secureDns?' · DNS через HTTPS '+(state.family||''):''))
}
function netButtons(){
  return act('network82','Диагностика сети','signal')+
    (typeof desktop==='undefined'?'':act('chromium82','Открыть через WebView2','monitor'))
}
function networkDialog(){
  box('Диагностика сети','<p>Текущий режим · '+(connected?(ws?.isPoll?'HTTPS Long Polling':'WebSocket'):'нет связи')+'</p>'+
    '<pre style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px" id="netReport">'+esc(connectionLog.join('\n'))+'</pre>'+
    '<small>В журнале нет паролей, ключей и содержимого чата.</small>'+
    (typeof desktop==='undefined'?'':act('chromium82','WebView2 · pages.dev','monitor','1')+act('chromium82','WebView2 · workers.dev','monitor','0')))
}
async function chromiumFallback(route){
  if(!confirm('Открыть веб-версию в отдельном окне WebView2? Может потребоваться вход. Текущий звонок при повторном входе прервётся.'))return
  viaBrowser=!connected
  if(viaBrowser)clearTimeout(retry)
  try{await invoke('browser_fallback',{route:route==='1'?1:route==='0'?0:desktop.route})}
  catch{viaBrowser=false;toast('Не удалось открыть WebView2. Попробуй снова.')}
}
const waitPoll=ms=>new Promise(resolve=>setTimeout(resolve,ms))
class PollSocket {
  isPoll=true
  readyState=0
  lastProbe=0
  ack=0
  seq=0
  out=[]
  constructor(){
    queueMicrotask(()=>this.start().catch(()=>this.fail()))
  }
  async call(data){
    const body={...data,id:this.key}
    if(typeof desktop!=='undefined')return desktop.request('poll',body)
    const r=await fetch('/api/poll',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      keepalive:data.op==='close',signal:AbortSignal.timeout(data.op==='read'?32000:15000)})
    if(!r.ok)throw Error('HTTP '+r.status)
    return r.json()
  }
  async exchange(data){
    for(let i=0;i<3&&this.readyState!==3;i++){
      try{
        const result=await this.call(data)
        if(result.closed){this.finish(result.closed,result.reason);return null}
        return result
      }catch(e){
        if(i===2)throw e
        netLog('HTTPS · повтор '+(i+1))
        await waitPoll(700*(i+1))
      }
    }
    return null
  }
  async start(){
    let result=await this.call({op:'open'})
    if(result.closed)return this.finish(result.closed,result.reason)
    if(!result.id)throw Error('Unsupported')
    this.key=result.id
    if(this.readyState===3)return this.release()
    this.lastProbe=Date.now()
    this.readyState=1
    while(this.readyState===1&&result){
      for(const {n,raw} of result.frames){
        if(this.readyState!==1)return
        if(n<=this.ack)continue
        if(n!==this.ack+1)throw Error('Missing frame')
        this.onmessage?.({data:raw})
        this.ack=n
      }
      if(this.readyState===1&&Date.now()-this.lastProbe>60000){
        this.lastProbe=Date.now()
        this.send(JSON.stringify({type:'ping',time:this.lastProbe}))
      }
      if(this.readyState===1)result=await this.exchange({op:'read',ack:this.ack})
    }
  }
  send(raw){
    if(this.readyState!==1)return
    if(this.out.length>=100)return this.fail()
    this.out.push({n:++this.seq,raw})
    if(!this.sending){
      this.sending=true
      queueMicrotask(()=>this.flush().catch(()=>this.fail()))
    }
  }
  async flush(){
    while(this.out.length&&this.readyState===1){
      const frames=this.out.slice(0,16)
      while(frames.length>1&&JSON.stringify(frames).length>84000)frames.pop()
      const result=await this.exchange({op:'emit',frames})
      if(!result)return
      if(result.sent<frames[frames.length-1].n)throw Error('Missing acknowledgement')
      this.out.splice(0,frames.length)
    }
    this.sending=false
  }
  release(){if(this.key)this.call({op:'close'}).catch(()=>{})}
  finish(code,reason){
    if(this.readyState===3)return
    this.readyState=3
    this.onclose?.({code,reason})
  }
  fail(){this.release();this.finish(1006)}
  close(){this.release();this.finish(1000)}
}
addEventListener('pagehide',()=>{if(ws?.isPoll)ws.close()})
addEventListener('pageshow',event=>{if(event.persisted&&ws?.isPoll&&ws.readyState===3)restore()})

