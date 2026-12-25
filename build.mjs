import {build} from 'esbuild'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {zipSync} from 'fflate'

const read=file=>readFileSync(file,'utf8')
const out='studio.bundle.js'
const worker=await build({entryPoints:['studio/site-worker.js'],bundle:true,minify:true,write:false})
const spawnWorker=await build({entryPoints:['studio/spawn-worker.js'],bundle:true,minify:true,write:false})
await build({entryPoints:['studio/app.js'],outfile:out,bundle:true,minify:true,legalComments:'external',loader:{'.png':'dataurl'},
  define:{SITE_WORKER:JSON.stringify(worker.outputFiles[0].text),SPAWN_WORKER:JSON.stringify(spawnWorker.outputFiles[0].text)}})
const deps=['fast-png','fflate','iobuffer','lucide','pako','three','yaml']
const notices=deps.map(dep=>dep+'\n\n'+read('node_modules/'+dep+'/LICENSE')).join('\n\n')
writeFileSync(out+'.LEGAL.txt',notices+'\n\n'+read(out+'.LEGAL.txt'))
const standalone=read('index.html')
  .replace('<link rel="stylesheet" href="studio/style.css">',()=>'<style>'+read('studio/style.css')+'</style>')
  .replace('<script src="studio.bundle.js"></script>',()=>'<script>'+read(out)+'</script>')
  .replace('</body>',()=>'<template id="notices">'+read(out+'.LEGAL.txt').replaceAll('&','&amp;').replaceAll('<','&lt;')+'</template>\n</body>')
mkdirSync('dist',{recursive:true})
writeFileSync('dist/Worldsmith.html',standalone)
const desktop=['Start Worldsmith.cmd','worldsmith.py','index.html','studio/style.css',out,out+'.LEGAL.txt','README.md','LICENSE']
writeFileSync('dist/Worldsmith-Windows.zip',zipSync(Object.fromEntries(desktop.map(f=>['Worldsmith/'+f,readFileSync(f)]))))
console.log('Built index.html resources, dist/Worldsmith.html and dist/Worldsmith-Windows.zip')
