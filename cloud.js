import {CLOUD_URL} from './config.js?v=20261218.2';
export const CLOUD_TOKEN='mi-dia-cloud-token-v1';
async function call(path='',options={}){if(!CLOUD_URL)throw Error('El servicio de sincronización todavía no está configurado.');const r=await fetch(CLOUD_URL+path,options);const body=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(body.error||'No se pudo conectar con la sincronización.'),{status:r.status});return body;}
export const cloudAccounts=()=>call('?action=accounts',{cache:'no-store',signal:AbortSignal.timeout(12000)});
export const cloudLogin=(id,pinHash)=>call('',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'login',id,pinHash}),signal:AbortSignal.timeout(15000)});
const auth=token=>({'content-type':'application/json','authorization':`Bearer ${token}`});
export const cloudSetPin=(id,pinHash)=>call('',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'setPin',id,pinHash}),signal:AbortSignal.timeout(15000)});
export const cloudChangePin=(token,currentPinHash,pinHash)=>call('',{method:'POST',headers:{'content-type':'application/json','authorization':`Bearer ${token}`},body:JSON.stringify({action:'changePin',currentPinHash,pinHash})});
export const cloudData=token=>call('',{headers:auth(token)});
export const cloudSave=(token,data)=>call('',{method:'PUT',headers:auth(token),body:JSON.stringify({data})});
export const cloudMigrate=(token,registry,datasets)=>call('',{method:'POST',headers:auth(token),body:JSON.stringify({action:'migrate',registry,datasets})});
export const cloudUpsert=(token,account)=>call('',{method:'POST',headers:auth(token),body:JSON.stringify({action:'account',account})});
export const cloudDelete=(token,id)=>call(`?id=${encodeURIComponent(id)}`,{method:'DELETE',headers:auth(token)});
