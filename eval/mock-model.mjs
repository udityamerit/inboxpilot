// A stand-in for a model, for running the evaluation in tests and CI without Ollama. Its answers come from simple word
// rules, so its scores say nothing about a real model: it exercises the pipeline, the gates in code and the scoring.
const CALL = /interview|assessment|online test|shortlist|selected|selection|offer|application|next step|rescheduled|postponed|cancelled|withdrawn/i;
const ACT = /drive|registration|hiring|openings|god bless you|job posted|examination|timetable|hall ticket|course registration|project review|policy|fee|\bintern(?:ship)?\b|trainee/i;
const OTHER = /\b(?:MBA|M\.Tech|MCA|BBA|B\.Des|M\.Sc|Mechanical|2026 batch)\b|tips|webinar/i;
const FIT = { strong: /machine learning|data science|ai engineer|computer vision|nlp|mlops/i, some: /backend|software development|full stack|data analyst/i };

function lines(messages) {
  const input = JSON.parse(messages.at(-1).content);
  return input;
}

// The projects told as sentences of a letter, not copied from the resume as they stand.
const told = projects => String(projects || '').split(/(?<=\.)\s+|\n+/).filter(Boolean).map((text, at) => /^[A-Z][a-z]+ed\b/.test(text) ? `${at ? 'In another project' : 'In one project'} I ${text[0].toLowerCase()}${text.slice(1)}` : text).join(' ');
export class MockModel {
  constructor() { this.calls = 0; }
  async inspect() { return { running: true, models: [{ name: 'mock', eligible: true, fits: true, capabilities: ['completion'] }] }; }
  async start() { return this.inspect(); }

  async generate({ schema, messages }) {
    this.calls++;
    const properties = schema?.properties || {};
    if (properties.important) {
      const { emails } = lines(messages);
      const important = emails.split('\n').map((line, index) => ({ line, number: index + 1 }))
        .filter(({ line }) => { const subject = line.split('| Subject: ')[1]?.split(' | Preview:')[0] || ''; return (CALL.test(subject) || ACT.test(subject)) && !OTHER.test(subject); })
        .map(({ number }) => number);
      return { text: JSON.stringify({ important }), model: 'mock' };
    }
    if (properties.category) {
      const email = String(lines(messages).email);
      const category = /interview/i.test(email) ? 'interview' : /assessment|online test/i.test(email) ? 'test' : /shortlist|selected/i.test(email) ? 'shortlist' : /hiring|opening|intern|role/i.test(email) ? 'job' : 'general';
      return { text: JSON.stringify({ category, importance: category === 'general' ? 'normal' : 'high', summary: 'A synthetic email for the evaluation.', company: '', role: '', recruiterEmail: '', skills: [], resumeSuggestions: [] }), model: 'mock' };
    }
    if (properties.openings) {
      const { parts } = lines(messages);
      const openings = parts.map(part => {
        const role = part.text.match(/Role: (.+)|hiring an? (.+?)\.|\| (.+)\n|\(\d+\) (.+?) at /)?.slice(1).find(Boolean) || '';
        const company = part.text.match(/Company: (.+)|\n?(.+?) is hiring|\* (.+?) \||\(\d+\) .+? at (.+)/)?.slice(1).find(Boolean) || '';
        return { number: part.number, company: company.trim(), role: role.trim(), skills: [], applyByEmail: /resume|cv|applications?/i.test(part.text), fit: FIT.strong.test(role) ? 'strong' : FIT.some.test(role) ? 'some' : 'none' };
      });
      return { text: JSON.stringify({ openings }), model: 'mock' };
    }
    if (properties.subject && properties.body) {
      // A plain letter built only from the candidate's own verified facts.
      const { candidate, extractedFromJobEmail: job, signature } = lines(messages), role = job.role || 'advertised', company = job.company || 'your organisation';
      const body = [
        'Dear Hiring Team,',
        `I am writing to apply for the ${role} position at ${company}. I am a student with a strong interest in this work, and I have attached my resume for your review.`,
        `My skills include ${candidate.verifiedSkills}. ${told(candidate.projectsAndExperience)}`,
        'These projects taught me to turn an unclear problem into a working system, to measure the result carefully and to explain my choices to others. I would welcome the chance to bring the same care to your team.',
        'I work in small steps: I write down what a task has to achieve, build the simplest version that does it, and compare the result with what was asked before I add anything. I keep notes on every decision, so that a colleague can follow the work and continue it without a long handover.',
        `Thank you for considering my application.\n\n${signature}`,
      ].join('\n\n');
      return { text: JSON.stringify({ subject: `Application for ${role} - ${candidate.name}`, body }), model: 'mock' };
    }
    return { text: '{}', model: 'mock' };
  }
}
