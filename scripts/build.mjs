// Copia la web a dist/ y la conecta con el servidor que Amplify acaba de desplegar.
import {cp,mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises';
const {custom}=JSON.parse(await readFile('amplify_outputs.json','utf8'));
if(!/^https:\/\//.test(custom?.apiUrl||''))throw Error('amplify_outputs.json no contiene custom.apiUrl');
await rm('dist',{recursive:true,force:true});await mkdir('dist');
const files=(await readdir('.')).filter(f=>/\.(js|css|html)$/.test(f)&&!f.endsWith('.test.js'));
for(const f of files)await cp(f,`dist/${f}`);
await cp('assets','dist/assets',{recursive:true});
await writeFile('dist/config.js',`export const CLOUD_URL=${JSON.stringify(custom.apiUrl)};\n`);
console.log(`Web lista: ${files.length} archivos, servicio ${custom.apiUrl}`);
