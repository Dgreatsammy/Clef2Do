// SIMULATED scans and phone photographs (NOT real captures). Deterministic (seeded RNG).
// usage: node degrade.mjs [--render-dir DIR] [--out DIR] [--sheets sheets.json] [--only ID]
//   Reads <id>-p<N>.png and <id>.pages from render.mjs (default ../work/render) and writes <id>-scan-p<N>.jpg,
//   <id>-scan.pdf, and for 1-page sheets <id>-photo-p1.jpg and <id>-photohard-p1.jpg (default ../work/degraded).
// Provenance: copied from the investigation's omr/degrade.mjs (a local working folder, not committed; contains no private
// material, only canvas maths on the rendered pages). Changes: configurable paths, shared browser launch, same degradation maths.
// The images are SIMULATIONS: they are not evidence about real phone photos.
import fs from 'node:fs'
import path from 'node:path'
import { FLAT_DIR, HERE, parseArgs, launchBrowser } from './lib.mjs'

const a = parseArgs(process.argv.slice(2))
const RENDER = a['render-dir'] || path.join(FLAT_DIR, 'work/render')
const OUT = a.out || path.join(FLAT_DIR, 'work/degraded')
const browser = await launchBrowser()
const sheets = JSON.parse(fs.readFileSync(a.sheets || path.join(HERE, 'sheets.json'), 'utf8'))
const ANG = { A: 0.8, B: 1.5, C: 0.5, D: 2.0, E: 1.0, F: 1.2, G: 1.3, H: 1.7, I: 0.9 }
fs.mkdirSync(OUT, { recursive: true })
const pg = await browser.newPage()
await pg.setContent('<canvas id=c></canvas>')
const fn=`async ({b64,mode,ang,seed,q})=>{
 let s=seed; const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}; const gauss=()=>{let u=rnd()||1e-9,v=rnd();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};
 const img=new Image(); img.src='data:image/png;base64,'+b64; await img.decode();
 const W0=img.width,H0=img.height;
 let c=document.createElement('canvas'),x=c.getContext('2d');
 if(mode==='scan'){ // 200 dpi greyscale, rotated, noisy
   const k=200/300,w=Math.round(W0*k),h=Math.round(H0*k); c.width=w;c.height=h;
   x.fillStyle='rgb(238,236,230)';x.fillRect(0,0,w,h);
   x.filter='blur(0.6px)';x.translate(w/2,h/2);x.rotate(ang*Math.PI/180);x.drawImage(img,-w/2,-h/2,w,h);x.setTransform(1,0,0,1,0,0);x.filter='none';
   const d=x.getImageData(0,0,w,h),p=d.data;
   for(let i=0;i<p.length;i+=4){let g=0.3*p[i]+0.59*p[i+1]+0.11*p[i+2]; g=g*0.92+8+gauss()*7; if(rnd()<0.0008) g-=120; g=Math.max(0,Math.min(255,g)); p[i]=p[i+1]=p[i+2]=g;}
   x.putImageData(d,0,0);
 } else { // photo: perspective + lighting + shadow + blur
   const hard=mode==='photohard';
   const CW=hard?1600:2400,CH=hard?2133:3200; c.width=CW;c.height=CH;
   const sc=CW*(hard?0.80:0.86)/W0; const pw=W0*sc,ph=H0*sc;
   const cx=CW/2+(hard?20:-10),cy=CH/2;
   const ks=hard?0.07:0.035, rot=(hard?-4:2.5)*Math.PI/180;
   // destination quad (TL,TR,BR,BL) with keystone + rotation
   const pts=[[-pw/2*(1-ks),-ph/2],[pw/2*(1-ks),-ph/2],[pw/2*(1+ks),ph/2],[-pw/2*(1+ks),ph/2]].map(([a,b])=>[cx+a*Math.cos(rot)-b*Math.sin(rot)+(hard?30:0)*(b>0?1:0),cy+a*Math.sin(rot)+b*Math.cos(rot)]);
   const src=[[0,0],[W0,0],[W0,H0],[0,H0]];
   // solve homography dst->src
   const A=[],B=[];
   for(let i=0;i<4;i++){const [X,Y]=pts[i],[u,v]=src[i];A.push([X,Y,1,0,0,0,-u*X,-u*Y]);B.push(u);A.push([0,0,0,X,Y,1,-v*X,-v*Y]);B.push(v);}
   const n=8;for(let i=0;i<n;i++){let m=i;for(let r=i+1;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[m][i]))m=r;[A[i],A[m]]=[A[m],A[i]];[B[i],B[m]]=[B[m],B[i]];for(let r=i+1;r<n;r++){const f=A[r][i]/A[i][i];for(let k=i;k<n;k++)A[r][k]-=f*A[i][k];B[r]-=f*B[i];}}
   const h=new Array(8);for(let i=n-1;i>=0;i--){let t=B[i];for(let k=i+1;k<n;k++)t-=A[i][k]*h[k];h[i]=t/A[i][i];}
   const sc2=document.createElement('canvas');sc2.width=W0;sc2.height=H0;const sx=sc2.getContext('2d');sx.drawImage(img,0,0);const sp=sx.getImageData(0,0,W0,H0).data;
   const out=x.createImageData(CW,CH),o=out.data;
   const lg=rnd()*0+ (hard?0.55:0.35);
   for(let Y=0;Y<CH;Y++)for(let X=0;X<CW;X++){
     const den=h[6]*X+h[7]*Y+1,u=(h[0]*X+h[1]*Y+h[2])/den,v=(h[3]*X+h[4]*Y+h[5])/den;
     let r,g,b;
     if(u>=0&&v>=0&&u<W0-1&&v<H0-1){const iu=u|0,iv=v|0,fu=u-iu,fv=v-iv,i00=(iv*W0+iu)*4,i10=i00+4,i01=i00+W0*4,i11=i01+4;
       const m=(ch)=>sp[i00+ch]*(1-fu)*(1-fv)+sp[i10+ch]*fu*(1-fv)+sp[i01+ch]*(1-fu)*fv+sp[i11+ch]*fu*fv; r=m(0)*0.96;g=m(1)*0.94;b=m(2)*0.88; // warm paper
       // lighting: gradient left->right and top->bottom + vignette
       let L=1-lg*((X/CW)*0.8+(Y/CH)*0.4); const dx=(X-CW/2)/CW,dy=(Y-CH/2)/CH; L*=1-0.5*(dx*dx+dy*dy);
       // diagonal soft shadow band (hand/phone shadow)
       const t=(X*0.6+Y*0.8)/ (CW*0.6+CH*0.8); const sh=Math.exp(-Math.pow((t-0.62)/0.07,2)); L*=1-(hard?0.45:0.28)*sh;
       r*=L;g*=L;b*=L;
     } else {const e=60+20*(X/CW);r=e+10;g=e-5;b=e-15;}
     const nz=gauss()*(hard?9:5); const i=(Y*CW+X)*4; o[i]=r+nz;o[i+1]=g+nz;o[i+2]=b+nz;o[i+3]=255;}
   x.putImageData(out,0,0);
   const c2=document.createElement('canvas');c2.width=CW;c2.height=CH;const y=c2.getContext('2d');y.filter='blur('+(hard?2.2:1.1)+'px)';y.drawImage(c,0,0);c=c2;
 }
 return c.toDataURL('image/jpeg',q);
}`;
const f = eval(fn)
for (const s of sheets) {
  if (a.only && s.id !== a.only) continue
  if (!fs.existsSync(path.join(RENDER, `${s.id}.pages`))) { console.log(`SKIP ${s.id}: not rendered`); continue }
  const L = s.id[0]
  const np = +fs.readFileSync(path.join(RENDER, `${s.id}.pages`), 'utf8')
  const jobs = [['scan', 0.75], ...(np === 1 ? [['photo', 0.80], ['photohard', 0.70]] : [])]
  for (const [mode, q] of jobs) for (let p = 1; p <= Math.min(np, 8); p++) {
    const b64 = fs.readFileSync(path.join(RENDER, `${s.id}-p${p}.png`)).toString('base64')
    const url = await pg.evaluate(eval('(' + fn + ')'), { b64, mode, ang: ANG[L] * (p % 2 ? 1 : -1), seed: 1234 + L.charCodeAt(0) + p, q })
    fs.writeFileSync(path.join(OUT, `${s.id}-${mode}-p${p}.jpg`), Buffer.from(url.split(',')[1], 'base64'))
  }
  // scanned PDF (one JPEG per page)
  const [w, h] = s.paper === 'A5' ? [148, 210] : [210, 297]
  const imgs = []
  for (let p = 1; p <= Math.min(np, 8); p++) imgs.push(`<div style="width:${w}mm;height:${h}mm;page-break-after:always"><img style="width:100%;height:100%;display:block" src="data:image/jpeg;base64,${fs.readFileSync(path.join(OUT, `${s.id}-scan-p${p}.jpg`)).toString('base64')}"></div>`)
  const pp = await browser.newPage()
  await pp.setContent(`<style>@page{size:${w}mm ${h}mm;margin:0}body{margin:0}</style>` + imgs.join(''))
  await pp.pdf({ path: path.join(OUT, `${s.id}-scan.pdf`), preferCSSPageSize: true })
  await pp.close()
  console.log('done', s.id)
}
await browser.close()
