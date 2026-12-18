// Decide qué copia usar al iniciar sesión, para no perder actividades sin avisar.
export const hasContent=d=>!!(d?.tasks?.length||d?.projects?.length||d?.purchases?.items?.length||d?.purchases?.blocks?.length);
// mark: {status:'synced'|'pending', updated} de la última sincronización en este navegador.
export function chooseSource(local,remote,mark){
  if(JSON.stringify(local)===JSON.stringify(remote.data))return 'cloud';
  if(mark?.status==='synced')return 'cloud';
  if(mark?.status==='pending'&&mark.updated===remote.updated)return 'local';
  if(!hasContent(local)&&mark?.status!=='pending')return 'cloud';
  if(!remote.updated)return 'local';
  return 'ask';
}
export function lastChange(d){return [...(d.tasks||[])].map(t=>t.updated||'').sort().at(-1)||'';}
