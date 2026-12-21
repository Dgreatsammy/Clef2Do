import fs from 'fs'; import path from 'path'; import {createRequire} from 'module'; import {execSync} from 'child_process';
const require=createRequire(path.join(execSync('npm root -g').toString().trim(),'@playwright/mcp/node_modules/playwright'));
const {chromium}=require('playwright');
const R='/projects/sandbox/.compat4/omr/render/';
const parts=[['E-at-calvary','a5'],['G-levs','a4'],['I-thousand-tongues','a5']];
let html='<html><head><style>@page a5{size:148mm 210mm;margin:0}@page a4{size:210mm 297mm;margin:0}html,body{margin:0;background:#fff}.p{page-break-after:always;overflow:hidden}.p svg{width:100%;height:100%;display:block}.a5{page:a5;width:148mm;height:210mm}.a4{page:a4;width:210mm;height:297mm}</style></head><body>';
for(const [id,cls] of parts){
  const h=fs.readFileSync(R+id+'.html','utf8'); const body=h.split('<body>')[1].split('</body>')[0];
  html+=body.replace(/<div class="p">/g,`<div class="p ${cls}">`);
}
html+='</body></html>';
const b=await chromium.launch({executablePath:'/inner_container/opt/playwright/chromium_headless_shell-1232/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox']});
const p=await b.newPage(); await p.setContent(html); await p.pdf({path:'render/MP9-combined-E-G-I.pdf',preferCSSPageSize:true,printBackground:true}); await b.close();
