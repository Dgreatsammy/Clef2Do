import fs from 'fs'; import path from 'path'; import {createRequire} from 'module'; import {execSync} from 'child_process';
import createVerovioModule from 'verovio/wasm'; import {VerovioToolkit} from 'verovio/esm';
const require=createRequire(path.join(execSync('npm root -g').toString().trim(),'@playwright/mcp/node_modules/playwright'));
const {chromium}=require('playwright');
const ITEMS=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));   // [{id,file,paper,scale}]
const VM=await createVerovioModule();
const browser=await chromium.launch({executablePath:process.env.CHROME||'/inner_container/opt/playwright/chromium_headless_shell-1232/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox']});
for(const s of ITEMS){
  const tk=new VerovioToolkit(VM);
  const [wmm,hmm]=s.paper==='A5'?[148,210]:[210,297];
  tk.setOptions({scale:s.scale,pageWidth:Math.round(wmm*10*100/s.scale),pageHeight:Math.round(hmm*10*100/s.scale),adjustPageHeight:false,breaks:'auto',footer:'none',pageMarginLeft:100,pageMarginRight:100,pageMarginTop:120,pageMarginBottom:100,svgViewBox:true,lyricSize:4.5,lyricWordSpace:3});
  const ok=s.file.endsWith('.mxl')?tk.loadZipDataBuffer(fs.readFileSync(s.file).buffer.slice(0)):tk.loadData(fs.readFileSync(s.file,'utf8'));
  const n=tk.getPageCount(); console.log(s.id,'load',ok,'pages',n);
  let html='<html><head><style>@page{size:'+wmm+'mm '+hmm+'mm;margin:0}html,body{margin:0;background:#fff}.p{width:'+wmm+'mm;height:'+hmm+'mm;page-break-after:always;overflow:hidden}.p svg{width:100%;height:100%;display:block}</style></body>';
  html='<html><head><style>@page{size:'+wmm+'mm '+hmm+'mm;margin:0}html,body{margin:0;background:#fff}.p{width:'+wmm+'mm;height:'+hmm+'mm;page-break-after:always;overflow:hidden}.p svg{width:100%;height:100%;display:block}</style></head><body>';
  for(let i=1;i<=n;i++) html+='<div class="p">'+tk.renderToSVG(i)+'</div>';
  const pp=await browser.newPage(); await pp.setContent(html+'</body></html>'); await pp.pdf({path:`${s.out}/${s.id}.pdf`,preferCSSPageSize:true,printBackground:true}); await pp.close();
  fs.writeFileSync(`${s.out}/${s.id}.pages`,String(n));
}
await browser.close();
