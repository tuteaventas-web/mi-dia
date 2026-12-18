import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi,pinHashOf,MAX_ATTEMPTS} from './core.js';

function memory(){
  const acc=new Map(),ses=new Map(),data=new Map(),copy=v=>v?structuredClone(v):null;let n=0;
  const update=async(id,f)=>{if(acc.has(id))Object.assign(acc.get(id),f);};
  return {acc,ses,data,listAccounts:async()=>[...acc.values()].map(copy),getAccount:async id=>copy(acc.get(id)),
    createAccount:async a=>acc.has(a.id)?false:(acc.set(a.id,copy(a)),true),updateAccount:update,setLock:update,claimPin:async(id,c)=>{const a=acc.get(id);if(!a||a.pin)return false;Object.assign(a,c,{attempts:0,lockLevel:0,lockedUntil:0});return true;},deleteAccount:async id=>{acc.delete(id);},
    reserveAttempt:async(id,t)=>{const a=acc.get(id);if(!a||a.lockedUntil>t)return null;a.attempts=(a.attempts||0)+1;return copy(a);},
    putSession:async s=>{ses.set(s.token,copy(s));},getSession:async t=>copy(ses.get(t)),
    getData:async id=>copy(data.get(id)),putData:async(id,d)=>{const updated=String(++n);data.set(id,{data:copy(d),updated});return updated;},deleteData:async id=>{data.delete(id);}};
}
function setup(adminPin='7351'){
  const store=memory(),clock={t:Date.parse('2026-12-18T15:00:00Z')},api=createApi({store,adminPin,now:()=>new Date(clock.t)});
  const call=(method,{token,body,query}={})=>api({method,query,headers:token?{authorization:`Bearer ${token}`}:{},body:body&&JSON.stringify(body)});
  const login=(id,pin)=>call('POST',{body:{action:'login',id,pinHash:pinHashOf(pin)}});
  return {store,clock,call,login};
}
const tasks=id=>({version:1,tasks:[{id}],projects:[]});

const setPin=(s,id,pin)=>s.call('POST',{body:{action:'setPin',id,pinHash:pinHashOf(pin)}});
test('sin PIN en Supabase el Administrador crea su clave una sola vez',async()=>{
  for(const pin of [undefined,'abc','1608']){
    const s=setup(pin===undefined?null:pin),list=await s.call('GET',{query:{action:'accounts'}});
    assert.equal(list.status,200);assert.deepEqual(list.body.accounts.map(a=>[a.id,a.needsPin]),[['admin',true]]);
    assert.equal((await s.login('admin','1608')).status,409);
    assert.equal((await setPin(s,'admin','1608')).status,400,'la clave pública no se acepta');
    const created=await setPin(s,'admin','4826');
    assert.equal(created.status,200);assert.equal(created.body.account.role,'admin');
    assert.equal((await s.call('GET',{token:created.body.token})).status,200);
    assert.equal((await setPin(s,'admin','9999')).status,409,'nadie puede reemplazarla después');
    assert.equal((await s.login('admin','4826')).status,200);
    assert.equal((await s.call('GET',{query:{action:'accounts'}})).body.accounts[0].needsPin,false);
  }
});
test('el usuario creado sin clave crea la suya; el Administrador puede pedirle una nueva',async()=>{
  const s=setup(),admin=(await s.login('admin','7351')).body;
  assert.equal((await s.call('POST',{token:admin.token,body:{action:'account',account:{id:'evelyn',name:'EVELYN',order:1}}})).status,200);
  assert.equal((await s.call('GET',{query:{action:'accounts'}})).body.accounts[1].needsPin,true);
  const first=(await setPin(s,'evelyn','2468')).body;
  assert.equal(first.account.id,'evelyn');
  assert.equal((await s.call('POST',{token:first.token,body:{action:'account',account:{id:'evelyn',name:'EVELYN',resetPin:true}}})).status,403,'solo el Administrador reinicia claves');
  assert.equal((await s.call('POST',{token:admin.token,body:{action:'account',account:{id:'evelyn',name:'EVELYN',resetPin:true}}})).status,200);
  assert.equal((await s.call('GET',{token:first.token})).status,401,'la sesión anterior se cierra');
  assert.equal((await s.login('evelyn','2468')).status,409);
  assert.equal((await setPin(s,'evelyn','1357')).status,200);
  assert.equal((await s.login('evelyn','1357')).status,200);
  assert.equal((await s.call('POST',{token:admin.token,body:{action:'account',account:{id:'admin',name:'Administrador',resetPin:true}}})).status,400);
});
test('cada usuario cambia su propia clave con la clave actual',async()=>{
  const s=setup(),admin=(await s.login('admin','7351')).body,change=(token,current,next)=>s.call('POST',{token,body:{action:'changePin',currentPinHash:pinHashOf(current),pinHash:pinHashOf(next)}});
  assert.equal((await change(admin.token,'0000','5555')).status,403);
  assert.equal((await change(admin.token,'7351','1608')).status,400);
  const ok=await change(admin.token,'7351','5555');
  assert.equal(ok.status,200);
  assert.equal((await s.call('GET',{token:admin.token})).status,401);
  assert.equal((await s.call('GET',{token:ok.body.token})).status,200);
  assert.equal((await s.login('admin','7351')).status,401);
  assert.equal((await s.login('admin','5555')).status,200);
});
test('Evelyn creada por el administrador aparece y entra desde otro dispositivo',async()=>{
  const s=setup(),admin=(await s.login('admin','7351')).body;
  assert.equal((await s.call('POST',{token:admin.token,body:{action:'account',account:{id:'evelyn',name:'EVELYN',pinHash:pinHashOf('2468'),order:1}}})).status,200);
  const list=await s.call('GET',{query:{action:'accounts'}});
  assert.deepEqual(list.body.accounts.map(a=>a.id),['admin','evelyn']);
  assert.ok(!/[a-f0-9]{32}/.test(JSON.stringify(list.body)),'no se exponen claves');
  const e=(await s.login('evelyn','2468')).body;
  assert.equal((await s.call('PUT',{token:e.token,body:{data:tasks('t1')}})).status,200);
  const other=(await s.login('evelyn','2468')).body;
  assert.equal((await s.call('GET',{token:other.token})).body.data.tasks[0].id,'t1');
  assert.deepEqual((await s.call('GET',{token:admin.token})).body.data.tasks,[]);
});
test('bloquea tras varios intentos y vuelve a permitir al pasar el tiempo',async()=>{
  const s=setup();
  for(let i=0;i<MAX_ATTEMPTS;i++)assert.equal((await s.login('admin','0000')).status,401);
  assert.equal((await s.login('admin','7351')).status,429);
  s.clock.t+=16*6e4;assert.equal((await s.login('admin','7351')).status,200);
});
test('muchos intentos simultáneos no superan el límite',async()=>{
  const s=setup();await s.call('GET',{query:{action:'accounts'}});
  const r=await Promise.all(Array.from({length:40},()=>s.login('admin','0000')));
  assert.ok(r.filter(x=>x.status===401).length<=MAX_ATTEMPTS);
});
test('un usuario no puede administrar cuentas',async()=>{
  const s=setup(),admin=(await s.login('admin','7351')).body;
  await s.call('POST',{token:admin.token,body:{action:'account',account:{id:'evelyn',name:'Evelyn',pinHash:pinHashOf('2468')}}});
  const e=(await s.login('evelyn','2468')).body;
  for(const r of [await s.call('POST',{token:e.token,body:{action:'account',account:{id:'admin',name:'X'}}}),await s.call('POST',{token:e.token,body:{action:'migrate'}}),await s.call('DELETE',{token:e.token,query:{id:'admin'}})])assert.equal(r.status,403);
  assert.equal((await s.call('GET')).status,401);
});
test('cambiar el PIN cierra las sesiones anteriores y editar el nombre no',async()=>{
  const s=setup(),a=(await s.login('admin','7351')).body;
  await s.call('POST',{token:a.token,body:{action:'account',account:{id:'admin',name:'Henry'}}});
  assert.equal((await s.call('GET',{token:a.token})).status,200);
  const r=await s.call('POST',{token:a.token,body:{action:'account',account:{id:'admin',name:'Henry',pinHash:pinHashOf('9753')}}});
  assert.equal((await s.call('GET',{token:a.token})).status,401);
  assert.equal((await s.call('GET',{token:r.body.token})).status,200);
  assert.equal((await s.login('admin','7351')).status,401);
});
test('la migración completa lo que falta sin pisar PIN ni actividades',async()=>{
  const s=setup(),a=(await s.login('admin','7351')).body;
  const registry={accounts:[{id:'admin',name:'Administrador',pinHash:pinHashOf('1608')},{id:'evelyn',name:'EVELYN',role:'admin',pinHash:pinHashOf('2468')}]};
  await s.call('POST',{token:a.token,body:{action:'migrate',registry,datasets:{admin:tasks('a1'),evelyn:tasks('e1')}}});
  await s.call('POST',{token:a.token,body:{action:'migrate',registry,datasets:{evelyn:tasks('viejo')}}});
  assert.equal((await s.login('admin','1608')).status,401);
  const e=(await s.login('evelyn','2468')).body;assert.equal(e.account.role,'user');
  assert.equal((await s.call('GET',{token:e.token})).body.data.tasks[0].id,'e1');
});
test('eliminar una cuenta corta su acceso',async()=>{
  const s=setup(),a=(await s.login('admin','7351')).body;
  await s.call('POST',{token:a.token,body:{action:'account',account:{id:'evelyn',name:'Evelyn',pinHash:pinHashOf('2468')}}});
  const e=(await s.login('evelyn','2468')).body;
  assert.equal((await s.call('DELETE',{token:a.token,query:{id:'evelyn'}})).status,200);
  assert.equal((await s.call('GET',{token:e.token})).status,401);
  assert.equal((await s.call('DELETE',{token:a.token,query:{id:'admin'}})).status,400);
});
