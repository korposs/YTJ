const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
function client(){
  const notices=[],settings=new Map(), stub={setAttribute(){},addEventListener(){},append(){},after(){}}
  const env={
    notices,settings,me:'local',members:[{name:'Я',id:'local'}],
    document:{...stub,createElement:()=>({...stub}),hasFocus:()=>false},
    desktop:{},window:stub,modal:stub,msg:stub,addEventListener(){},$:()=>stub,
    channel:()=>({name:'general'}),person:()=>({name:'Друг'}),
    localStorage:{getItem:key=>settings.get(key)},
    invoke:async(cmd,data)=>notices.push(data)
  }
  const js=['social','chat'].map(name=>fs.readFileSync(path.join(__dirname,'../ui/'+name+'.js'),'utf8')).join('\n')
  vm.runInNewContext(js,env)
  return env
}
test('Mute keeps personal and channel mentions independent of regular notifications',()=>{
  const c=client()
  const post=(body,by='friend')=>c.newMessage({ch:'general',m:{body,by}})
  c.settings.set('notice-messages','false')
  post('hey');post('name@all');post('@alliance');post('@all','local')
  assert.equal(c.notices.length,0)
  post('@Я!');post('@all привет')
  assert.equal(c.notices.length,2)
  c.settings.set('notice-tags','false')
  post('@all');post('@Я')
  assert.equal(c.notices.length,2)
  c.settings.set('notice-messages','true')
  post('обычное');post('@all')
  assert.equal(c.notices.length,3)
})

