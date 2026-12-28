// Reads one document. documents.mjs runs this in a sandboxed process (security/sandbox.mjs): with --render it draws
// the first pages of a scanned PDF as pictures, and otherwise it reads text.
import { lockDown } from './security/sandbox.mjs';
const render = process.argv.includes('--render');
lockDown({ render });

let input='';for await(const chunk of process.stdin)input+=chunk;
const workerData=JSON.parse(input);
const bytes = Buffer.from(workerData.data, 'base64');
let text = '',images=[],scanned=false,layout=null;
// How a resume is laid out, for the ATS check: where each piece of text stands and how large it is, never what it says.
async function pdfLayout(doc) {
  const pages=[];
  for(let number=1;number<=Math.min(doc.numPages,4);number++) {
    const page=await doc.getPage(number),[x0,y0,x1,y1]=page.view,{items}=await page.getTextContent();let pictures=0;
    // 85 and 86 are PDF.js's own numbers for drawing a picture.
    try{pictures=(await page.getOperatorList()).fnArray.filter(code=>code===85||code===86).length;}catch{}
    pages.push({width:x1-x0,height:y1-y0,pictures,items:items.filter(item=>item.str?.trim()).slice(0,3000).map(item=>[item.transform[4]-x0,item.transform[5]-y0,item.width,item.height||Math.abs(item.transform[3]),item.str.trim().length].map(value=>Math.round(value*10)/10))});
  }
  return {kind:'pdf',pageCount:doc.numPages,pages};
}
async function wordLayout(bytes,html) {
  const out={kind:'docx',tables:(html.match(/<table/g)||[]).length,pictures:(html.match(/<img/g)||[]).length,columns:1,header:false,boxes:false};
  try{
    const zip=await (await import('jszip')).default.loadAsync(bytes),body=await zip.file('word/document.xml')?.async('string')||'';
    out.columns=Math.max(1,...[...body.matchAll(/<w:cols\b[^>]*w:num="(\d+)"/g)].map(match=>Number(match[1])));out.boxes=/<w:txbxContent\b/.test(body);
    for(const name of Object.keys(zip.files).filter(name=>/^word\/(?:header|footer)\d*\.xml$/.test(name)))if(/@|\d{7}/.test((await zip.file(name).async('string')).replace(/<[^>]+>/g,'')))out.header=true;
  }catch{}
  return out;
}
// Hyperlinks hidden behind words like "Repository" are kept so letters can cite the real URLs.
const links=new Map(),emails=new Set();
const addLink=(label,url)=>{url=String(url||'').trim();const mail=url.match(/^mailto:([\w.%+-]+@[\w.-]+\.[A-Za-z]{2,})(?:\?|$)/i)?.[1];if(mail&&emails.size<5)emails.add(mail);if(/^https?:\/\/\S{4,500}$/i.test(url)&&!links.has(url)&&links.size<60)links.set(url,String(label||'').replace(/\s+/g,' ').trim().slice(0,120));};
try {
  const extension = workerData.name.split('.').pop().toLowerCase();
  if (extension === 'pdf') {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: bytes, isEvalSupported: false });
    try {
      if (render) { const rendered=await parser.getScreenshot({first:3,desiredWidth:1200,imageDataUrl:false});images=rendered.pages.map(page=>Buffer.from(page.data).toString('base64')); }
      else { text = (await parser.getText()).text; try{const info=await parser.getInfo({parsePageInfo:true});for(const page of info.pages||[])for(const link of page.links||[])addLink(link.text,link.url);}catch{} scanned=text.replace(/--\s*\d+\s*of\s*\d+\s*--/g,'').trim().length<20;if(workerData.layout)try{layout=await pdfLayout(parser.doc);}catch{} }
    } finally { await parser.destroy(); }
  } else if (render) throw new Error('unsupported');
  else if (extension === 'docx') {
    const mammoth = await import('mammoth'); text = (await mammoth.default.extractRawText({ buffer: bytes })).value;
    try{const html=(await mammoth.default.convertToHtml({buffer:bytes})).value;for(const [,url,label] of html.matchAll(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g))addLink(label.replace(/<[^>]+>/g,''),url.replace(/&amp;/g,'&'));if(workerData.layout)layout=await wordLayout(bytes,html);}catch{}
  } else if (extension === 'xlsx') {
    const readXlsx=(await import('read-excel-file/node')).default,sheets=await readXlsx(bytes);
    const lines = []; let count = 0,totalLength=0;
    for (const sheet of sheets) {
      for(const [index,row] of sheet.data.entries()) {if(++count>10000||totalLength>120000)break;
        const line=`${sheet.sheet}!row ${index+1}: ${row.slice(0,40).map(cell=>cell instanceof Date?cell.toISOString():String(cell??'')).join(' | ')}`;lines.push(line);totalLength+=line.length;
      }
    }
    text = lines.join('\n');
  } else if (['txt','csv','tex','ics'].includes(extension)) text = bytes.toString('utf8');
  else throw new Error('unsupported');
  if(links.size)text=`${text.trimEnd()}\n\nDocument links\n${[...links].map(([url,label])=>label&&label!==url?`${label}: ${url}`:url).join('\n')}\n`;
  process.stdout.write('\nOMDOC:'+JSON.stringify(render ? { images } : { text: text.slice(0,120000), truncated: text.length > 120000, images, scanned, emails: [...emails], ...(layout ? { layout } : {}) }));
} catch (error) { process.stderr.write(String(error?.stack || error)); process.stdout.write('\nOMDOC:'+JSON.stringify({ error: 'This file could not be read. It may be damaged, protected with a password or a scan. Export it as a new PDF and try again.' })); }
