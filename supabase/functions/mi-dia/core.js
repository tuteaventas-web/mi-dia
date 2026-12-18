import {createHash,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';

// Reglas del servicio, sin dependencias de Supabase para poder probarlas.
export const MAX_ATTEMPTS=5,MAX_BYTES=5*1024*1024;
const LOCK_MINUTES=15,MAX_LOCK_MINUTES=24*60,SESSION_DAYS=30;
const PUBLIC_PIN_HASH=sha('mi-jornada-local:1608');
const ID=/^[-_a-zA-Z0-9]{1,80}$/,HASH=/^[a-f0-9]{64}$/;
const empty=()=>({version:1,tasks:[],projects:[]});
function sha(text){return createHash('sha256').update(text).digest('hex');}
export const pinHashOf=pin=>sha(`mi-jornada-local:${pin}`);
function protect(pinHash,salt=randomBytes(16).toString('hex')){return `${salt}:${scryptSync(pinHash,salt,32).toString('hex')}`;}
function matches(pinHash,stored){const [salt]=stored.split(':');return timingSafeEqual(Buffer.from(protect(pinHash,salt)),Buffer.from(stored));}
class Fail extends Error{constructor(status,message){super(message);this.status=status;}}
const publicAccount=({id,name,role,order,created,updated})=>({id,name,role,order,created,updated});
const validData=d=>!!d&&d.version===1&&Array.isArray(d.tasks)&&Array.isArray(d.projects);
const hasContent=d=>!!d&&!!(d.tasks?.length||d.projects?.length||d.purchases?.items?.length||d.purchases?.blocks?.length);
const cleanName=v=>String(v??'').trim().replace(/\s+/g,' ').slice(0,80);

export function createApi({store,adminPin,now=()=>new Date()}){
  async function seed(){
    if(await store.getAccount('admin'))return;
    if(!/^\d{4}$/.test(adminPin||'')||pinHashOf(adminPin)===PUBLIC_PIN_HASH)throw new Fail(503,'Falta definir un PIN de administrador válido (MI_DIA_ADMIN_PIN) en Supabase.');
    const n=now().toISOString();
    await store.createAccount({id:'admin',name:'Administrador',role:'admin',pin:protect(pinHashOf(adminPin)),pinVersion:1,order:0,created:n,updated:n});
  }
  async function openSession(account){
    const token=randomBytes(32).toString('hex'),expires=new Date(now().getTime()+SESSION_DAYS*864e5);
    await store.putSession({token:sha(token),accountId:account.id,pinVersion:account.pinVersion,ttl:Math.floor(expires.getTime()/1000)});
    return token;
  }
  async function auth(headers){
    const token=String(headers.authorization||'').replace(/^Bearer /,'');
    const session=/^[a-f0-9]{64}$/.test(token)?await store.getSession(sha(token)):null;
    const account=session&&session.ttl>now().getTime()/1000?await store.getAccount(session.accountId):null;
    // Cambiar el PIN o eliminar la cuenta cierra las sesiones abiertas.
    if(!account||account.pinVersion!==session.pinVersion)throw new Fail(401,'Tu sesión terminó. Vuelve a iniciar sesión.');
    return account;
  }
  const onlyAdmin=account=>{if(account.role!=='admin')throw new Fail(403,'Solo el administrador puede hacer esto.');};
  async function login({id,pinHash}){
    const wrong=new Fail(401,'Usuario o PIN incorrecto.');
    if(!ID.test(id||'')||!HASH.test(pinHash||''))throw wrong;
    if(!await store.getAccount(id))throw wrong;
    // El intento se cuenta antes de comprobar el PIN: así no sirve lanzar muchos a la vez.
    const attempt=await store.reserveAttempt(id,now().getTime());
    if(!attempt||attempt.attempts>MAX_ATTEMPTS)throw new Fail(429,'Demasiados intentos. Espera unos minutos y vuelve a probar.');
    const account=await store.getAccount(id);
    if(!account)throw wrong;
    if(!matches(pinHash,account.pin)){
      if(attempt.attempts===MAX_ATTEMPTS){
        const level=attempt.lockLevel||0,minutes=Math.min(LOCK_MINUTES*2**level,MAX_LOCK_MINUTES);
        await store.setLock(id,{attempts:0,lockLevel:level+1,lockedUntil:now().getTime()+minutes*6e4});
      }
      throw wrong;
    }
    await store.setLock(id,{attempts:0,lockLevel:0,lockedUntil:0});
    return {token:await openSession(account),account:{id:account.id,name:account.name,role:account.role}};
  }
  async function newAccount(a,fallbackOrder=0){
    const name=cleanName(a?.name);
    if(!a||!ID.test(a.id||'')||!name||!HASH.test(a.pinHash||''))throw new Fail(400,'Los datos de la cuenta no son válidos.');
    const n=now().toISOString();
    return store.createAccount({id:a.id,name,role:'user',pin:protect(a.pinHash),pinVersion:Date.now(),order:Number.isFinite(a.order)?a.order:fallbackOrder,created:n,updated:n});
  }
  async function saveAccount(me,a){
    const current=ID.test(a?.id||'')?await store.getAccount(a.id):null;
    if(!current){if(!await newAccount(a))throw new Fail(409,'Esa cuenta ya existe.');return {ok:true};}
    const name=cleanName(a.name);
    if(!name||(a.pinHash!==undefined&&!HASH.test(a.pinHash)))throw new Fail(400,'Los datos de la cuenta no son válidos.');
    if(current.role==='admin'&&a.pinHash===PUBLIC_PIN_HASH)throw new Fail(400,'Ese PIN es público. Elige otro para el administrador.');
    const changes={name,updated:now().toISOString()};
    if(a.pinHash)Object.assign(changes,{pin:protect(a.pinHash),pinVersion:current.pinVersion+1,attempts:0,lockLevel:0,lockedUntil:0});
    await store.updateAccount(a.id,changes);
    return a.pinHash&&a.id===me.id?{ok:true,token:await openSession({...current,...changes})}:{ok:true};
  }
  async function migrate({registry,datasets}){
    // Solo completa lo que falta: nunca cambia un PIN ni pisa actividades que ya están en la nube.
    for(const a of Array.isArray(registry?.accounts)?registry.accounts.slice(0,200):[]){
      if(!ID.test(a?.id||''))continue;
      if(!await store.getAccount(a.id))await newAccount(a);
      const incoming=datasets?.[a.id];
      if(validData(incoming)&&hasContent(incoming)&&!hasContent((await store.getData(a.id))?.data))await store.putData(a.id,incoming);
    }
    return {ok:true};
  }
  async function route({method,query={},headers={},body}){
    if(body&&Buffer.byteLength(body)>MAX_BYTES)throw new Fail(413,'La información supera 5 MB.');
    let input={};
    if(body)try{input=JSON.parse(body)||{};}catch{throw new Fail(400,'Solicitud no válida.');}
    if(method==='GET'&&query.action==='accounts'){
      await seed();
      return {version:1,accounts:(await store.listAccounts()).map(publicAccount).sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name))};
    }
    if(method==='POST'&&input.action==='login'){await seed();return login(input);}
    const me=await auth(headers);
    if(method==='GET'){const saved=await store.getData(me.id);return {account:{id:me.id,name:me.name,role:me.role},data:saved?.data||empty(),updated:saved?.updated||null};}
    if(method==='PUT'){if(!validData(input.data))throw new Fail(400,'Las actividades no tienen un formato válido.');return {ok:true,updated:await store.putData(me.id,input.data)};}
    if(method==='POST'&&input.action==='account'){onlyAdmin(me);return saveAccount(me,input.account);}
    if(method==='POST'&&input.action==='migrate'){onlyAdmin(me);return migrate(input);}
    if(method==='DELETE'){
      onlyAdmin(me);
      if(!ID.test(query.id||'')||query.id==='admin')throw new Fail(400,'Cuenta no válida.');
      await store.deleteAccount(query.id);await store.deleteData(query.id);return {ok:true};
    }
    throw new Fail(400,'Acción no permitida.');
  }
  return async request=>{
    try{return {status:200,body:await route(request)};}
    catch(e){if(e instanceof Fail)return {status:e.status,body:{error:e.message}};console.error(e);return {status:500,body:{error:'El servicio tuvo un problema. Inténtalo de nuevo.'}};}
  };
}
