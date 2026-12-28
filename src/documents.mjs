import { fileURLToPath } from 'node:url';
import { spawnSandboxed } from './security/sandbox.mjs';
import { randomUUID } from 'node:crypto';
import { AppError } from './errors.mjs';
import { hash } from './mail.mjs';
import { isQuoted, isTechnical } from './pipeline/evidence.mjs';

export const MIME = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv:'text/csv', txt:'text/plain', tex:'application/x-tex', ics:'text/calendar', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg' };
const WORKER = fileURLToPath(new URL('./document-worker.mjs', import.meta.url));
// Reads a document in the sandboxed reader. A scanned PDF has no text to read: unless `images` is false, its first
// three pages are drawn as pictures in a second reader, the only one that may load the native canvas library, so a
// vision model can read them.
export async function readDocument(name, data, { images = true, layout = false } = {}) {
  const parsed = await runReader(name, data, { layout });
  if (parsed.scanned && images) parsed.images = (await runReader(name, data, { render: true })).images;
  return parsed;
}
function runReader(name, data, { render = false, layout = false } = {}) {
  return new Promise((resolve, reject) => {
    const worker=spawnSandboxed(render?[WORKER,'--render']:[WORKER],{render});
    const timer = setTimeout(() => { worker.kill(); reject(new AppError('DOCUMENT_TIMEOUT', 'Document parsing exceeded its time limit. Use a smaller file.')); }, 20000);
    let output='';worker.stdout.on('data',chunk=>{output+=chunk;if(output.length>20*1024**2)worker.kill();});worker.stderr.resume();
    worker.once('error', () => { clearTimeout(timer); reject(new AppError('DOCUMENT_ERROR','The document could not be safely read.')); });
    worker.once('close', code => {clearTimeout(timer);try{const marker=output.lastIndexOf('\nOMDOC:');if(code!==0||marker<0)throw new Error();const value=JSON.parse(output.slice(marker+7));value.error?reject(new AppError('DOCUMENT_ERROR',value.error)):resolve(value);}catch{reject(new AppError('DOCUMENT_ERROR','This file could not be read. Try a smaller file, or export it as a PDF from Word or Google Docs.'));}});
    worker.stdin.on('error',()=>{});worker.stdin.end(JSON.stringify({name,data,layout}));
  });
}
// Version 2 keeps PDF and DOCX hyperlinks; older resumes are re-read once at startup.
export const TEXT_VERSION = 2;
export async function refreshResumeText(store) {
  for (const file of store.read().attachments.filter(item => (item.textVersion || 1) < TEXT_VERSION && [MIME.pdf, MIME.docx].includes(item.mimeType))) {
    try {
      const parsed = await readDocument(file.name, file.data);
      if (!parsed.text?.trim()) continue;
      await store.update(data => { const current = data.attachments.find(item => item.id === file.id); if (current) Object.assign(current, { text: parsed.text.slice(0, 30000), textVersion: TEXT_VERSION }); });
    } catch {}
  }
}
export async function importResume(input, store) {
  const extension = String(input.name || '').split('.').pop().toLowerCase();
  if (!['pdf','docx','txt','tex'].includes(extension)) throw new AppError('FILE_TYPE', 'Upload a PDF, DOCX, TXT or LaTeX resume.');
  if (typeof input.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) throw new AppError('FILE_DATA','This file could not be read. Choose it again.');
  const bytes = Buffer.from(input.data,'base64');
  if (!bytes.length || bytes.length > 8 * 1024 ** 2) throw new AppError('FILE_SIZE','Choose a resume smaller than 8 MB.');
  const state = store.read();
  if (state.attachments.reduce((total,file)=>total+file.size,0) + bytes.length > 100 * 1024 ** 2) throw new AppError('QUOTA','The 100 MB local resume library is full. Remove unused versions first.');
  const parsed = await readDocument(input.name, input.data);
  if (!parsed.text.trim()) throw new AppError('NO_TEXT','This file has no text InboxPilot can read. If it is a scan or a picture, export your resume as a PDF from Word, Google Docs or Overleaf and upload that.');
  const file = { id: randomUUID(), name: String(input.name).replace(/[\\/\r\n]/g,'_').slice(0,150), mimeType: MIME[extension], data: input.data, size: bytes.length, sha256: hash(bytes), text: parsed.text.slice(0,30000), textVersion: TEXT_VERSION, tags: String(input.tags || '').slice(0,500), approved: false, parentId: input.parentId || null, createdAt: new Date().toISOString() };
  await store.update(data => {
    if(data.attachments.reduce((total,item)=>total+item.size,0)+bytes.length>100*1024**2)throw new AppError('QUOTA','The 100 MB local resume library is full. Remove unused versions first.');
    data.attachments.push(file);
  }); return { id: file.id, text: file.text, name: file.name };
}
// Mail headers and quoted messages carry your name and address too (pipeline/evidence.mjs).
// A greeting ("Hi <name>") or a mailing-list footer ("sent to <email>") names every recipient; it is not a list match.
const GREETING_LINE = /^\W{0,3}(?:hi|hello|hey|dear|greetings)\b[^.!?:]{0,80}[,!:]?\s*$/i;
const FOOTER_LINE = /\b(?:sent to|was sent|is sent|intended for|receiving this|received this|unsubscribe|opted in|signed up|subscribed|registered (?:with|on|email)|manage (?:your )?(?:preferences|notifications|subscriptions?|alerts)|email preferences|notification settings|privacy policy|delivered to|this (?:e-?mail|message) (?:is|was) (?:meant|addressed))\b/i;
export function identityMatches(text, profile, { email = false, personalized = false } = {}) {
  const normalized = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  // In an email body, a link carrying your address is how the message reaches you, not a list entry.
  const searchable = line => email ? line.replace(/<?https?:\/\/[^\s>]+>?/gi, ' ') : line;
  // Job boards and account notices personalise every message, so only an exact student or employee ID is meaningful there.
  const fields = personalized ? [['identity','exact-id']] : [['identity','exact-id'],['email','exact-email'],['name','possible-name']];
  const matches = [];
  for (const line of text.split(/\r?\n/)) {
    if (isTechnical(line) || email && (GREETING_LINE.test(line) || FOOTER_LINE.test(line))) continue;
    const source = normalized(searchable(line));
    for (const [field, confidence] of fields) {
      const target = normalized(profile[field] || '');
      if (target.length < 3 || email && field !== 'identity' && isQuoted(line)) continue;
      const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])${escape(target)}($|[^\\p{L}\\p{N}_])`, 'u');
      if (pattern.test(source)) matches.push({ field, confidence, excerpt: line.slice(0,700) });
    }
  }
  return matches.slice(0,30);
}
export function chooseResume(files, skills = [], preferred = '') {
  const approved = files.filter(file => file.approved && file.mimeType !== MIME.tex);
  const scored = approved.map(file => ({ file, score: skills.reduce((sum,skill)=>sum + ((file.text+' '+file.tags).toLowerCase().includes(skill.toLowerCase()) ? 1 : 0),0) }));
  scored.sort((a,b)=>b.score-a.score || Number(b.file.id===preferred)-Number(a.file.id===preferred));
  return scored[0]?.file || null;
}

const texEscape = value => String(value).replace(/[\\{}$&#_%~^]/g, c => ({'\\':'\\textbackslash{}','{':'\\{','}':'\\}','$':'\\$','&':'\\&','#':'\\#','_':'\\_','%':'\\%','~':'\\textasciitilde{}','^':'\\textasciicircum{}'}[c]));
export function latexResume(profile, orderedSkills, projects, originalText='') {
  const highlight=`\n% Approved role-focused highlights; original content is preserved below.\n\\section*{Relevant skills}\n${texEscape(orderedSkills.join(', '))}\n`;
  if(originalText.includes('\\begin{document}'))return originalText.replace('\\begin{document}','\\begin{document}'+highlight);
  return `\\documentclass[11pt]{article}\n\\usepackage[margin=0.8in]{geometry}\n\\usepackage[T1]{fontenc}\n\\begin{document}\n\\begin{center}\\LARGE ${texEscape(profile.name)}\\\\\\normalsize ${texEscape(profile.email)}\\end{center}\n${highlight}\n\\section*{Original resume details}\n${originalText.split(/\n+/).map(texEscape).join('\n\n')}\n\\end{document}\n`;
}
export async function createResumePdf(profile, skills, projects) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595,842]), y = 790;
  function line(text, size=11, heading=false) {
    // The built-in Latin font cannot represent every script; fail visibly rather than corrupt names.
    const words = String(text).split(/\s+/); let current = '';
    for (const word of [...words,'']) {
      const next = current ? current+' '+word : word;
      if ((word === '' || font.widthOfTextAtSize(next,size) > 485) && current) {
        if (y < 60) { page=doc.addPage([595,842]); y=790; }
        page.drawText(current,{ x:55,y,size,font:heading?bold:font,color:rgb(.09,.22,.29) }); y-=size+7; current=word;
      } else current=next;
    }
  }
  try { line(profile.name,22,true); line(profile.email); y-=18; line('Skills',14,true); line(skills.join(', ')); y-=18; line('Projects',14,true); for (const p of projects.split('\n')) { line(p); y-=5; } }
  catch { throw new AppError('PDF_FONT','Some letters in your text cannot be shown in this PDF. Export the LaTeX file instead, make the PDF in Overleaf and upload it here.'); }
  return Buffer.from(await doc.save());
}
