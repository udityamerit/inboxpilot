import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync,strToU8 } from 'fflate';
import { PDFDocument,StandardFonts,PDFName,PDFString } from 'pdf-lib';
import { readDocument,importResume,refreshResumeText,TEXT_VERSION,MIME } from '../src/documents.mjs';
import { MemoryStore } from '../src/store.mjs';

test('reads text PDFs using the packaged parser',async()=>{
  const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);doc.addPage().drawText('Alex Example STU001 Python SQL',{x:50,y:700,font,size:14});
  const parsed=await readDocument('resume.pdf',Buffer.from(await doc.save()).toString('base64'));assert.match(parsed.text,/STU001/);
});
test('reads DOCX paragraphs without executing embedded content',async()=>{
  const zip=zipSync({'[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'_rels/.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Alex Example STU001 Python</w:t></w:r></w:p></w:body></w:document>')});
  const parsed=await readDocument('resume.docx',Buffer.from(zip).toString('base64'));assert.match(parsed.text,/STU001/);
});
test('reads candidate IDs and source rows from Excel sheets',async()=>{
  const zip=zipSync({'[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'),'xl/workbook.xml':strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Candidates" sheetId="1" r:id="rId1"/></sheets></workbook>'),'xl/_rels/workbook.xml.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),'xl/worksheets/sheet1.xml':strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>ID</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Alex Example</t></is></c><c r="B2" t="inlineStr"><is><t>STU001</t></is></c></row></sheetData></worksheet>')});
  const parsed=await readDocument('list.xlsx',Buffer.from(zip).toString('base64'));assert.match(parsed.text,/Candidates!row 2: Alex Example \| STU001/);
});
test('a scanned PDF is drawn as pictures by the reader that may load the canvas library, and only when asked',async()=>{
  const doc=await PDFDocument.create();doc.addPage([400,300]);
  const data=Buffer.from(await doc.save()).toString('base64');
  const quick=await readDocument('scan.pdf',data,{images:false});
  assert.deepEqual([quick.scanned,quick.images.length],[true,0]);
  const drawn=await readDocument('scan.pdf',data);
  assert.equal(drawn.images.length,1);
  assert.equal(Buffer.from(drawn.images[0],'base64').subarray(1,4).toString(),'PNG');
});
test('resume import starts unapproved and blocks unsupported files',async()=>{
  const store=new MemoryStore();await importResume({name:'resume.txt',data:Buffer.from('Alex Example Python').toString('base64')},store);assert.equal(store.read().attachments[0].approved,false);
  await assert.rejects(importResume({name:'run.exe',data:'aGVsbG8='},store),{code:'FILE_TYPE'});
});
test('PDF hyperlinks are kept, and older resumes are re-read once to gain them',async()=>{
  const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),page=doc.addPage([400,400]);
  page.drawText('Tracker Repository',{x:50,y:300,font,size:14});
  const link=doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Link',Rect:[110,295,200,315],Border:[0,0,0],A:{Type:'Action',S:'URI',URI:PDFString.of('https://github.com/alex/tracker')}}));
  const mail=doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Link',Rect:[50,295,105,315],Border:[0,0,0],A:{Type:'Action',S:'URI',URI:PDFString.of('mailto:alex@example.com')}}));
  page.node.set(PDFName.of('Annots'),doc.context.obj([link,mail]));
  const data=Buffer.from(await doc.save()).toString('base64');
  const parsed=await readDocument('resume.pdf',data);
  assert.match(parsed.text,/Tracker Repository[\s\S]*\n\nDocument links\n.*https:\/\/github\.com\/alex\/tracker\n$/);
  assert.doesNotMatch(parsed.text,/mailto:|alex@example\.com/,'only web links are listed');assert.deepEqual(parsed.emails,['alex@example.com']);
  const store=new MemoryStore({attachments:[{id:'old',name:'resume.pdf',mimeType:MIME.pdf,data,text:'Tracker Repository',size:1},{id:'txt',name:'r.txt',mimeType:MIME.txt,data:'',text:'plain',size:1}]});
  await refreshResumeText(store);
  const [old,txt]=store.read().attachments;
  assert.match(old.text,/github\.com\/alex\/tracker/);assert.equal(old.textVersion,TEXT_VERSION);assert.equal(txt.text,'plain');
});
