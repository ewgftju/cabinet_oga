import {zipSync} from "fflate";
import {cp,rm,mkdir,copyFile,readFile,writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import path from "node:path";
const here=fileURLToPath(new URL('.',import.meta.url));
const root=path.resolve(here,'..'),work=path.join(here,'.stage');
await rm(work,{recursive:true,force:true});
await mkdir(work,{recursive:true});
for(const item of ['src','public','tsconfig.json','tsconfig.node.json','tsconfig.app.json','index.html','vite.config.ts']){
  await cp(path.join(root,'oga/frontend',item),path.join(work,item),{recursive:true});
}
await cp(path.join(here,'src'),path.join(work,'src'),{recursive:true});
for(const f of ['LiberationSerif-Regular.ttf','LICENSE_LIBERATION']){
  await copyFile(path.join(root,'oga/backend/apps/cabinet/fonts',f),path.join(work,'public',f));
}
// Keep explicit .ts imports executable in Node's native test runner and in the Vite build.
const appConfig=path.join(work,'tsconfig.app.json');
const ts=JSON.parse(await readFile(appConfig,'utf8'));
ts.compilerOptions.allowImportingTsExtensions=true;
ts.compilerOptions.resolveJsonModule=true;
await copyFile(path.join(root,'demo/article-155.ru.json'),path.join(work,'src/audit/article-155.ru.json'));
await writeFile(appConfig,JSON.stringify(ts));
// Only the blank public fields are included. No source document or author metadata is bundled.
const template=path.join(root,'oga/backend/apps/cabinet/assets/execution');
await writeFile(path.join(work,'public/execution.docx'),zipSync({
  '[Content_Types].xml':await readFile(path.join(template,'content-types.xml')),
  '_rels/.rels':await readFile(path.join(template,'rels.xml')),
  'word/document.xml':await readFile(path.join(template,'document.xml')),
}));
// The stand imports a local demo adapter. Do not proxy requests or use production environment files.
await writeFile(path.join(work,'vite.config.ts'), 'import react from "@vitejs/plugin-react"; export default {plugins:[react()],envPrefix:"OGA_STAND_"};\n');
const run=(bin,args,cwd=work)=>execFileSync(process.execPath,[bin,...args],{cwd,stdio:'inherit'});
run(path.join(here,'node_modules/typescript/bin/tsc'),['-b']);
run(path.join(here,'node_modules/vite/bin/vite.js'),['build']);
const site=path.join(root,'dist');
// Keep the December personal stand available at /legacy/ without touching its data.
run(path.join(root,'scripts/build.mjs'),[],root);
const legacy=path.join(work,'dist/legacy');
await cp(site,legacy,{recursive:true});
for(const file of ['index.html','app.js','client.js']){
  const f=path.join(legacy,file);
  const html=(await readFile(f,'utf8')).replace(/"(\/(?:runtime\.json|demo\.json|prints\/|saq\.svg|style\.css|execution\.css|app\.js))"/g,'"/legacy$1"');
  await writeFile(f,html);
}
await rm(site,{recursive:true,force:true});
await cp(path.join(work,'dist'),site,{recursive:true});
