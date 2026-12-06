let input='';for await(const chunk of process.stdin)input+=chunk;
const workerData=JSON.parse(input);
const bytes = Buffer.from(workerData.data, 'base64');
let text = '',images=[];
try {
  const extension = workerData.name.split('.').pop().toLowerCase();
  if (extension === 'pdf') {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: bytes });
    try { text = (await parser.getText()).text; if(text.replace(/--\s*\d+\s*of\s*\d+\s*--/g,'').trim().length<20){const rendered=await parser.getScreenshot({first:3,desiredWidth:1200,imageDataUrl:false});images=rendered.pages.map(page=>Buffer.from(page.data).toString('base64'));} } finally { await parser.destroy(); }
  } else if (extension === 'docx') {
    const mammoth = await import('mammoth'); text = (await mammoth.default.extractRawText({ buffer: bytes })).value;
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
  process.stdout.write('\nOMDOC:'+JSON.stringify({ text: text.slice(0,120000), truncated: text.length > 120000,images }));
} catch { process.stdout.write('\nOMDOC:'+JSON.stringify({ error: 'The file could not be read. Password-protected, damaged and scanned PDFs may need a text export or a separately uploaded image.' })); }
