import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {resolveBoard}=require('./lib/board-engine.cjs');
const folder=new URL('../layouts/boards/',import.meta.url);
let failed=false;
for(const name of await readdir(folder)) {
 if(!/^[a-z0-9-]+\.json$/.test(name))continue;
 try {
  const manifest=JSON.parse(await readFile(new URL(name,folder),'utf8'));
  const result=await resolveBoard(manifest,{},async address=>{
   const response=await fetch(address,{redirect:'error',signal:AbortSignal.timeout(6500),headers:{'User-Agent':'TodooCard Community Boards'}});
   if(!response.ok)throw Error('HTTP '+response.status);
   const raw=await response.text();if(raw.length>512*1024)throw Error('接口数据过大');
   return JSON.parse(raw);
  });
  if(result.errors.length)throw Error(result.errors.join(' · '));
  await writeFile(new URL('../layouts/scenes/live-'+name,import.meta.url),JSON.stringify(result.pack,null,2)+'\n');
  console.log('Updated',manifest.name);
 } catch(error) {failed=true;console.error(name+': '+error.message+'；保留上次已发布卡面');}
}
if(failed)process.exitCode=1;
