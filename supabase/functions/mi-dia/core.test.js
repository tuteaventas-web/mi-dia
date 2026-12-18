import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi,pinHashOf,MAX_ATTEMPTS} from './core.js';

function memory(){
  const acc=new Map(),ses=new Map(),data=new Map(),copy=v=>v?structuredClone(v):null;let n=0;
  const update=async(id,f)=>{if(acc.has(id))Object.assign(acc.get(id),f);};
  return {acc,ses,data,listAccounts:async()=>[...acc.values()].map(copy),getAccount:async id=>copy(acc.get(id)),
    createAccount:async a=>acc.has(a.id)?false:(acc.set(a.id,copy(a)),true),updateAccount:update,setLock:update,deleteAccount:async id=>{acc.delete(id);},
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

test('sin PIN válido en Supabase no se crea el administrador',async()=>{
  for(const pin of [undefined,'abc','1608']){const s=setup(pin===undefined?null:pin);assert.equal((await s.call('GET',{query:{action:'accounts'}})).status,503);assert.equal(s.store.acc.size,0);}
});
test('Evelyn creada por el administrador aparece y entra desde otro dispositivo',async()=>{
  const s=setup(),admin=(await s.login('admin','7351')).body;
  assert.equal((await s.call('POST',{token:admin.token,body:{action:'account',account:{id:'evelyn',name:'EVELYN',pinHash:pinHashOf('2468'),order:1}}})).status,200);
  const list=await s.call('GET',{query:{action:'accounts'}});
  assert.deepEqual(list.body.accounts.map(a=>a.id),['admin','evelyn']);
  assert.ok(!/pin/i.test(JSON.stringify(list.body)));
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
