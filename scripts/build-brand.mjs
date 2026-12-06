// Editable vector master and reproducible, local raster exports.
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createCanvas,loadImage,convertSVGTextToPath,GlobalFonts} from '@napi-rs/canvas';

const root=fileURLToPath(new URL('../',import.meta.url));
const output=resolve(root,'../output/branding/inboxpilot');
await mkdir(output,{recursive:true});
GlobalFonts.registerFromPath(join(process.env.SystemRoot||'C:\\Windows','Fonts','seguisb.ttf'),'InboxPilot Sans');
const navy='#173F50',teal='#2C8C83',mint='#B8E4DC';
const symbol=`<rect width="64" height="64" rx="16" fill="${navy}"/>
<path d="M14 29v17a4 4 0 0 0 4 4h28a4 4 0 0 0 4-4v-9M14 36h11l4 6h8l4-6h9" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="m26 24 24-11-10 24-5-10Z" fill="${mint}"/>
<path d="m35 27 15-14-10 24Z" fill="${teal}"/>`;
const svg=(width,height,body)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;
const icon=svg(64,64,symbol);
const master=svg(282,64,`${symbol}<text x="80" y="44" fill="${navy}" font-family="InboxPilot Sans" font-size="35" font-weight="600" letter-spacing="-1.1">InboxPilot</text>`);
const outline=source=>Buffer.from(convertSVGTextToPath(source).toString().replace('<svg ','<svg viewBox="0 0 282 64" '));
const logo=outline(master);
const dark=outline(master.replace(`fill="${navy}" font-family`, 'fill="#FFFFFF" font-family'));
const renderAt=(source,width,height)=>loadImage(Buffer.from(source.toString().replace(/\bwidth="[^"]+"/,`width="${width}"`).replace(/\bheight="[^"]+"/,`height="${height}"`)));
await writeFile(join(root,'public/icon.svg'),icon);
await writeFile(join(root,'public/logo.svg'),logo);
await writeFile(join(root,'public/logo-dark.svg'),dark);
await writeFile(join(output,'inboxpilot-logo-master.svg'),master);
for(const [name,source]of [['inboxpilot-icon',icon],['inboxpilot-logo',logo],['inboxpilot-logo-dark',dark]]){
  await writeFile(join(output,name+'.svg'),source);
  const width=name==='inboxpilot-icon'?1024:1692,height=name==='inboxpilot-icon'?1024:384,asset=await renderAt(source,width,height);
  const canvas=createCanvas(width,height);canvas.getContext('2d').drawImage(asset,0,0,width,height);
  await writeFile(join(output,name+'.png'),await canvas.encode('png'));
}
const canvas=createCanvas(1600,1000),ctx=canvas.getContext('2d');
ctx.fillStyle='#F3F6F8';ctx.fillRect(0,0,1600,1000);
ctx.fillStyle='#FFFFFF';ctx.fillRect(72,72,1456,570);
ctx.drawImage(await renderAt(logo,1020,232),290,240,1020,232);
ctx.fillStyle='#58707B';ctx.font='26px "InboxPilot Sans"';ctx.fillText('Your inbox. A clear next step.',290,540);
ctx.fillStyle=navy;ctx.fillRect(72,680,700,248);
ctx.drawImage(await renderAt(dark,550,125),138,760,550,125);
ctx.drawImage(await renderAt(icon,144,144),826,733,144,144);
ctx.fillStyle=navy;ctx.font='22px "InboxPilot Sans"';ctx.fillText('Inbox + direction',1015,766);
ctx.fillStyle='#58707B';ctx.font='19px "InboxPilot Sans"';ctx.fillText('Navy  /  Teal  /  Mint',1015,808);
for(const [index,color]of [navy,teal,mint].entries()){ctx.fillStyle=color;ctx.fillRect(1015+index*72,837,56,14);}
await writeFile(join(output,'inboxpilot-brand-preview.png'),await canvas.encode('png'));
console.log('Created InboxPilot vector logo, dark variant, icon and transparent PNG exports: '+output);
