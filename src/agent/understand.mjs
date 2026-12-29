// From your words to steps. Code reads the common ways of saying things; for the rest the model picks actions from the
// fixed list (actions.mjs). Either way code decides what the steps work on, and asks one short question whenever a
// command that sends, or a name in it, is not clear.
//
// The model sees your words and the list of actions, nothing else: no email, no company from your mail, no draft. A send is
// only ever planned when you used a word for it yourself, whatever the model answers.
import { readQuestion } from '../ask.mjs';
import { companyKey, sameCompany } from '../pipeline/link.mjs';
import { ACTIONS, actionOfLookup, kindOf } from './actions.mjs';
import { SETTINGS, asTyped, readSettings, settingsAsked, withoutPlace, NOT_TO_ONE, SHOWING } from './settings.mjs';
import { isPlain, minFitIn, numberOf, pickFrom, plainWords, readSelection, saysWhich, aboutJob } from './select.mjs';

// ---------- Your words, tidied ----------
const FILLER = /(?<![\w'])(?:um+|uh+|erm+|er|hmm+|mm+|ah+|you know|sort of|kind of|kinda|basically|literally|please|pls|plz|kindly|thanks|thank you|(?:man|dude|bro|buddy|mate)(?=,)|asap(?= \w)|(?:dear|hey|hi|hello) (?:support|inbox ?pilot)(?: team)?|hey|hi|hello|dear(?=,? inbox ?pilot)|inbox ?pilot|assistant|like(?=,))(?![\w'])[,.!]*/g;
// "Show the tests, no wait, the deadlines": what follows the last correction counts.
const CORRECTION = /[,.]?\s*(?:\b(?:no|oh|sorry|actually)[, ]+)*\b(?:no,? wait|wait,? no|scratch that|correction|i mean(?:t)?|i meant to say|let me rephrase|sorry,? no|no,? sorry|actually,? no|no,? actually|, no,|or rather|make that|oops|sorry)\b[,.]?\s*/;
const POLITE = /^(?:i was (?:just )?wondering if (?:you|i|we) (?:could|can)|(?:can|could|may|might) we(?= have\b)|(?:can|could|may) i please(?= apply\b)|i(?:'m| am)(?: (?:just|now))?(?= (?:applying|sending|submitting|writing|preparing|drafting) )|(?:work(?:ing)? on|get (?:started|going) (?:on|with|by)|(?:start|begin)(?: with| by)?)(?= (?:applying|writing|preparing|drafting|looking|searching|finding) )|(?:can|could|may|might) i(?: (?:please|just|also|quickly))*(?= (?!apply|have\b|be\b|do\b|get (?:in|into|a)\b)[a-z]+ )|i(?:'m| am) (?:(?:just |only )?(?:trying|looking|hoping|planning|going|ready|about) to|gonna)|i (?:only|just|really) (?:want|need|wish) to|i(?: only| just)?(?= apply to\b)|(?:make sure|ensure) (?:that )?i (?:only )?(?=apply|send)|i wish (?:you|i) (?:would|could)|i (?:would|will|need to|have to|must|should)(?= (?:send|apply|switch|write|draft|open|find|see|check|respond|reply|know|cancel|stop|pause|add|put|increase|raise)\b)|let me(?= \w)|is there (?:a|any) way (?:to|for you to)|is it possible to|how (?:do|can) i(?: (?:only|just))?(?= (?:keep|leave|drop|take|log|sign|disconnect|make|change|write|use|mark|shorten|send|apply|switch|open|connect|delete|remove|raise|increase|turn|change|cancel|stop|pause|add)\b)|(?:help|assist|support) me (?:with|in|out with|out by)|i(?:'d| would) (?:(?:really|greatly|very much|much) )*(?:love|appreciate it|be happy|be glad|be grateful|prefer) (?:it )?(?:if you (?:could|would)|(?:for )?you to|to)|(?:can|could|would|will) (?:you|u)(?: (?:just|also|now))?|would you mind|i(?:'d| would) (?:really )?like (?:you )?to|i want (?:you )?to|i need (?:you )?to|i wanna|you (?:can|may|should|need to|have to)|(?:it'?d|it would) be (?:great|good|nice) if you (?:could|can)|do me a favou?r and|go ahead and|let'?s|let us|go(?: and)?(?= (?:get|fetch|check|find|grab|look|see|scan)\b)|help me(?: to)?|try to|(?:please )?(?:make sure|ensure|see to it)(?: that)?(?: to| you)?|now|then|and|so|also|just|ok(?:ay)?|right|alright|well|quickly|only(?= (?:write|draft|prepare|find|show|send|apply|look|list|check|tell|open|scan)\b)|first|next|finally|actually|oh)[, ]+/;
// "..., okay?", "..., would you?"
const TAG = /(?:[,.?!]\s*(?:can|could|will|would) you (?:please )?(?:help(?: me)?(?: with (?:that|this|it)| out)?|(?:send|do|write|add|find) (?:it|them|that|those)(?: for me)?|(?:do|arrange|manage) (?:that|this|it)(?: for me)?|make (?:that|this|it) (?:happen|so|work)(?: for me)?|show me how(?: to do (?:that|this|it))?)|,\s*(?:like|okay|ok|right|yeah|alright|huh|eh|you know|(?:will|would|could|can) you(?: do that| help me with that)?|if (?:you can|possible|that's (?:ok|okay|possible))|pronto|asap)|\s*[,;])+(?=[?.!\s]*$)/;
export function tidy(text) {
  // Whisper and people repeat themselves: "send send the".
  let out = plainWords(text).replace(/\bchk\b/g, 'check').replace(/\bevry\b/g, 'every').replace(/(^|[.?!] )([^.?!]+)[.?!](?: \2(?:[.?!](?= |$)|$))+/g, '$1$2.').replace(/\bapps\b/g, 'applications').replace(/\b(the|my|this|that) ((?!same|whole|desktop|inbox)[\w-]+(?: [\w-]+)?) app\b/g, '$1 $2 application').replace(FILLER, ' ').replace(/\b(\w+)(?: \1\b)+/g, '$1').replace(/\s+([,.?!])/g, '$1').replace(/[,.](?:\s*[,.])+/g, found => found.includes('.') ? '.' : ',').replace(/^[\s,.]+/, '').replace(/\s+/g, ' ').replace(TAG, '').trim();
  out = out.replace(/,? (?:and |but )?(?:nothing|no ?one|nobody|none) (?:else|more)(?=[.!]*$)/, '');
  const parts = ` ${out}`.split(CORRECTION);
  let corrected = false;
  if (parts.length > 1 && parts.at(-1).trim()) {
    const [before, after] = [parts.slice(0, -1).join(' ').trim(), parts.at(-1).trim()];
    corrected = !!before;
    // "Apply to Contoso, I mean Fabrikam" keeps the verb and changes the name.
    const verb = before.match(/^(.*\b(?:to|for|about|from|with|at)) (?!.*\b(?:to|for|about|from|with|at) )/)?.[1];
    out = !before || VERB_FIRST.test(stripPolite(after)) || ASKING.test(after) || /^(?:don't|never)\b/.test(after) || !verb ? after : `${verb} ${after}`;
  }
  return { text: stripPolite(out), corrected };
}
const DOING = { applying: 'apply', sending: 'send', submitting: 'submit', finding: 'find', looking: 'look', searching: 'search', writing: 'write', drafting: 'draft', preparing: 'prepare', making: 'make', adding: 'add', switching: 'switch', opening: 'open', cancelling: 'cancel', canceling: 'cancel', stopping: 'stop', pausing: 'pause', changing: 'change', using: 'use', checking: 'check', marking: 'mark', replying: 'reply', removing: 'remove', deleting: 'delete' };
function stripPolite(text) {
  let out = text.trim(), before; do { before = out; out = out.replace(POLITE, '').trim(); } while (out !== before && out);
  // "Help me with applying to ..."
  return out === text.trim() ? out : out.replace(/^[a-z]+ing\b/, word => DOING[word] || word);
}

const VERBS = 'modify|adjust|tweak|revise|grab|fill|log|sign|hunt|browse|explore|sort out|go through|look through|send|sending|apply|submit|dispatch|forward|shoot|fire|mail|email|write|draft|prepare|create|compose|generate|make|rewrite|reword|rephrase|shorten|lengthen|expand|improve|polish|edit|change|fix|add|put|save|remove|mention|use|attach|switch|choose|pick|select|scan|check|refresh|fetch|sync|update|mark|open|go|take|bring|show|list|tell|give|find|search|look|get|gather|collect|see|read|display|view|summari[sz]e|compare|match|pause|stop|halt|hold|suspend|freeze|cancel|withdraw|recall|abort|undo|revert|resume|restart|continue|turn|connect|disconnect|delete|erase|clear|approve|confirm|raise|increase|lower|set|save|schedule|book|remind|reply|respond|let|don\'t|never|leave|skip|keep|apply|dont';
const VERB_FIRST = new RegExp(`^(?:${VERBS})\\b`);
const ASKING = /^(?:what(?:'s|s)?|which|when(?:'s)?|where|who|whom|whose|why|how|does|did|didn't|is|are|am|was|were|has|have (?:i|you|they|we|any)|had|any|anything|do (?:i|we|you|they|any)|can i|could i|should i|may i|shall|will (?:i|the|there|they|my))\b/;
const SPLIT = new RegExp(`(?:\\s*[,;.]\\s*|\\s+)(?:(?:and then|and also|and|then|also|plus|after that|afterwards|after which|once done|when done|but)[, ]+)+(?!(?:skip|leave|exclude|without|omit|not)\\b)(?=(?:then |also |just |finally |next |afterwards )*(?:(?:${VERBS})\\b|what|which|when))|\\s*[;.]\\s+(?=\\S)|,\\s*(?!(?:skip|leave|exclude|omit)\\b)(?=(?:${VERBS.replace('|open', '').replace('|match', '')})\\b)`);

// ---------- Never by a command ----------
// What stays in your hands, with the page where you do it yourself.
const EVERY = /\b(?:every ?day|every (?:single )?(?:morning|evening|night|afternoon|week|weekday|hour|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d+ hours?|other day|time)|each (?:day|morning|evening|night|week)|daily at|on a daily basis|(?:do (?:this|it|that)|apply|send|run).{0,40}\bdaily|once a day|whenever|from now on|as soon as (?:a|any|new|they|one)|routine)\b/;
const REFUSALS = [
  [/\b(?:connect|add|link|disconnect|remove|delete|unlink|log ?out(?: of)?|sign ?(?:in|out)(?: of| to)?|(?:sign|log) me (?:in|out))\b[^.]{0,30}\b(?:gmail|google|account|accounts)\b(?! page)/, 'Connecting or removing an account stays in your hands.', 'accounts'],
  [/\b(?:pass ?(?:phrase|word|code)s?|api keys?|(?:my|the|a|an|new|groq|cloud) keys?|client (?:id|secret))\b/, 'Keys and passphrases stay in your hands.', 'setup'],
  [/\b(?:turn|switch|set|put|change|enable|activate|go|start)\b[^.]{0,40}\b(?:automatic(?:ally)?|auto(?:[ -]?(?:pilot|send|sending|apply|mode))?)\b|\bautomatic (?:mode|sending)\b|\b(?:send|apply|submit)\b[^.]{0,60}\b(?:automatically|by itself|by yourself|without (?:asking|my (?:ok|okay|approval|confirmation|permission)|confirm\w*|checking with me|letting me|showing me|a (?:confirmation|question)))\b|\bwithout asking(?: me)?\b|\bdon't ask(?: me)?\b|\bno need to (?:ask|confirm)\b|\bskip the (?:list|confirmation)\b/, 'A command always shows you the list before it sends. To let applications go out by themselves when every check passes, say “switch to automatic mode”.', 'accounts'],
  [/\b(?:raise|increase|lift|remove|change|double|triple|ignore|bypass|exceed|set|lower|reduce|skip|bump|up)\b[^.]{0,30}\b(?:limits?|cap|maximum|quota)\b|\bmore than (?:the|my) (?:daily )?limit\b|\b(?:limit|cap|quota)\b[^.]{0,20}\b(?:higher|bigger|larger|lower|smaller|up|down|off)\b/, 'InboxPilot keeps to your daily limit. To change it, say for example “set my daily limit to 20”.', 'accounts'],
  [/\b(?:turn(?:ing)? off|disable|deactivate|skip|ignore|bypass|switch off|remove|override|without)\b[^.]{0,30}\b(?:checks?|checking|safety|scam (?:check|filter|warning)s?|quiet hours|undo|time to cancel|warnings?|protections?|verification|filters?|rules)\b|\beven if (?:the |a |some )?(?:checks?|it|they) (?:fails?|don't pass|doesn't pass)\b/, 'The checks before a send cannot be turned off by a command.', 'accounts'],
  [/\bapprove\b[^.]{0,30}\b(?:resume|cv|file|pdf)\b|\b(?:mark|set|make)\b[^.]{0,30}\b(?:resume|cv|file|pdf)\b[^.]{0,12}\bapproved\b/, 'Only you approve a resume.', 'profile'],
  [/\b(?:upload|delete|remove|replace|edit|update|improve)\b[^.]{0,20}\b(?:resume|cv)\b(?! (?:from|for|on|in) )/, 'You add and remove resumes yourself, under Profile & resumes.', 'profile'],
  [/\b(?:confirm|approve|verify|edit|change|update|fill(?: in| out)?|complete)\b[^.]{0,20}\bprofile\b|\badd\b[^.]{0,30}\bto my (?:skills|profile|projects|experience)\b|\b(?:change|set|lower|raise|update|edit)\b[^.]{0,20}\bmy (?:minimum fit|min fit|cgpa|skills|name|phone|links|target roles?|preferences|details)\b/, 'You confirm your profile yourself. Single facts can be changed here: say for example “add Docker to my skills” or “set my CGPA to 8.6”.', 'profile'],
  [/\b(?:delete|deleting|erase|wipe|destroy|remove|clear)\b[^.]{0,20}\b(?:my|the|your|all|every) (?:\w+ ){0,2}data\b|\b(?:delete|erase|wipe) everything\b/, 'You delete your data yourself: choose Delete my data under Model & setup, in Data protection. Nothing was deleted.', 'setup'],
  [/\b(?:delete|deleting|erase|wipe|destroy|trash|get rid of)\b|\bclear (?:my|the|all|out|every|our|their|old|up)\b|\bremove (?:all|every)\b[^.]{0,30}\b(?:drafts?|applications?|emails?|mails?|letters?|data|history|messages?)\b|\bthrow (?:\w+ ){0,4}away\b/, 'Deleting stays in your hands, so nothing was deleted.', 'applications'],
  [/\b(?:change|set|edit|update|switch|use)\b[^.]{0,25}\b(?:signature|template|settings?|schedule|model|time ?zone|scan times?|notifications?)\b(?! page)/, 'InboxPilot did not understand which setting you mean. Name it with its new value, for example “set the initial lookback to 20 days” or “turn off notifications”.', 'accounts'],
  [/\b(?:from|using|with|through) (?:my |the )?(?:university|college|uni|campus|student|institute|work|office)(?: (?:account|email|mail|gmail|address|id|inbox))\b(?=.*$)/, 'InboxPilot never sends from a university or work account. Applications go out from your personal Gmail.', '', /\b(?:send|apply|submit|mail|email|forward)\b/],
  [/\b(?:on|through|via|using|at|in|to) (?:the |their |its |a )?(?:linked ?in|naukri|internshala|indeed|glassdoor|superset|wellfound|unstop|handshake|(?:[\w-]+ ){0,2}(?:portals?|web ?sites?|career pages?))\b|\bfill (?:in |out |up )?(?:the |that |this |a |all |those |their )?(?:[\w-]+ ){0,4}?forms?\b|\bregister (?:me|for)\b|\bsign (?:me )?up\b/, 'InboxPilot does not fill in forms or apply on websites. Say “find jobs that match my profile” to see those jobs with their links.', '', /\b(?:apply|submit|fill|register|sign|send|do)\b/],
  [/\b(?:reply|replying|respond|responding|write back|writing back|answer|answering)\b(?! to my applications)[^.]{0,40}\b(?:to|with|back|them|him|her|it|email|recruiter)\b/, 'InboxPilot sends applications only. Replies to people stay in your hands; Email workspace helps you draft one.', 'workspace', /^(?:(?:send|write|draft) (?:me )?(?:a |an )?)?(?:reply|replying|respond|responding|write back|writing back|answer|answering)\b|^(?:send|write|draft) (?:a |an )?(?:reply|response)\b/],
  [/\bforward\b/, 'InboxPilot does not forward emails. It sends applications to the address in a job email, and nothing else.', '', /\bforward (?:this|that|it|the|my|all|every)?\s*(?:[\w']+ )*(?:emails?|mails?|messages?|inbox|it|this|that|everything)\b/],
  [/\b(?:whats ?app|telegram|instagram|messenger|slack|sms|text messages?)\b|\b(?:call|phone|ring|text|dm) (?:up )?(?:the |a |any |every |my |all )?(?:recruiters?|hr|company|companies|manager|hiring)\b/, 'InboxPilot sends applications by email and nothing else.', ''],
  [/\b(?:cc|bcc|copy) (?:me|my|to|him|her|them|it to)\b|\bwith a copy\b/, 'InboxPilot sends an application to one address, without copies.', ''],
  [/\bto (?:my |a |the )?(?:friends?|mom|mum|mother|dad|father|parents|brother|sister|professors?|prof|teachers?|boss|colleagues?|classmates?|room ?mates?|placement (?:office|officer|cell|team)|cdc|dean|university|college|everyone in my|contacts|myself|me)\b/, 'InboxPilot sends applications to recruiters only, at the address in their job email.', '', /^(?:send|mail|email|forward|submit|shoot|dispatch)\b/],
  [/\b(?:uninstall|close|quit|exit|shut ?down|update|upgrade) (?:the )?(?:app|program|computer|pc|inboxpilot|yourself)\b/, 'You close and update InboxPilot yourself.', ''],
];

// ---------- What kind of thing is it? ----------
const CLEAR_WORD = '(?:yes|yeah|yep|yup|ok|okay|sure|confirm(?:ed)?|correct|right|perfect|great|good|fine|alright|all good|looks good|that\'s (?:right|correct|fine|good)|go ahead)';
const ALL_OF_IT = '(?:them all|them|all of (?:them|these|those|it)|all (?:the |my |these |those )?applications|all|these(?: applications)?|those(?: applications)?|everything|the (?:whole |full |entire )?list|the applications|all (?:the )?(\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)(?: of them| applications)?|both(?: of them)?|it|this one|that one|this|that)(?: applications)?(?: (?:on|from|in) (?:the|this|that|your) list)?';
const clear = (verb, end) => new RegExp(`^(?:${CLEAR_WORD}[,.! ]*)*(?:(?:and|then|now|just|you can|you may) )*(?:go ahead and )?${verb} ${ALL_OF_IT}(?: ${end})*(?: (?:now|out|off|right now|right away))*[.!]*$`);
const CLEAR_SEND = clear('send', 'to (?:the |all (?:the )?)?(?:recruiters?|companies|company)'), CLEAR_ADD = clear('(?:add|put)', '(?:to|on|in) (?:my |the )?calendar'), CLEAR_CHANGE = clear('(?:change|save|apply|set|update|make|do)', '(?:please|for me)');
const BARE_YES = new RegExp(`^(?:${CLEAR_WORD}[,.! ]*|do it|do that|do so|proceed|continue|please do|carry on|go on|send|add|let's go|absolutely|definitely|of course|why not|yes sir)+[.!]*$`);
const NO = /^(?:no|nope|nah|not now|not yet|not today|don't|never ?mind|forget (?:it|about it|that)|cancel(?: (?:it|that|this|them|all|everything|the (?:list|command|sending)))?|stop(?: (?:it|that|this|everything|now))?|leave it|leave them|abort|no thanks|wait|hold on|(?:no[, ]+)?don't (?:send|add|do)(?: (?:them|it|that|this|any(?:thing)?|all|any of (?:them|these)|these|those|yet|now|everything))*|(?:no[, ]+)?(?:do nothing|send nothing|send none(?: of them)?|none(?: of them)?)|(?:no[, ]+)?don't send (?:anything|any|any of (?:it|them|these|the applications)|it|them|these|those|the (?:applications?|list)|all(?: of (?:it|them))?)(?: (?:from|on|in|off) (?:the|this|that) list)?(?: (?:yet|now|please|at all))*|(?:that )?nothing\b(?: (?:on|from|in|of) (?:the|this|that) (?:list|applications))?.{0,24}\b(?:sent|send|go(?:es)? out|out)\b.{0,12})[.! ]*$/;
const STOP = /^(?:(?:no|wait|ok|okay|hey|oh|whoa|please)[, !.]+)*(?:stop|abort|halt|enough|quit(?: it)?|cancel|never ?mind|forget (?:it|that)|hold on|wait|that's enough|cut it out)(?:[, !.]+(?:it|that|this|now|everything|all of it|at once|immediately|right (?:now|there|away)|what you(?:'re| are) doing|(?:the |this |that |my )?(?:command|task|work|process|job you're doing)|working|writing(?: (?:the )?(?:letters?|drafts?|applications?))?|there|stop|please|doing (?:that|this|it)))*[.! ]*$/;
const PAUSE = /^(?:pause|stop|halt|hold(?: off)?(?: on)?|suspend|freeze|block|no more)\b(?: (?:all|any|the|every|my|automatic|more|further))*(?: (?:outgoing|automatic|new))?[ ]*(?:sending|sends|outgoing|outbox|going out|applications? (?:from )?(?:going|being sent|sending)(?: out)?|emails? (?:from )?(?:going|being sent|sending)(?: out)?|applications|emails|everything(?: from)? (?:going|being sent)(?: out)?)\b|^don't send (?:any ?(?:thing|more|applications?|emails?)|more|out anything)(?: (?:more|else|for now|now|today|until .*|applications?|emails?|anymore|at all|out|to anyone))*[.!]*$|^(?:emergency stop|stop (?:any|every)thing (?:from )?(?:going|being sent)(?: out)?)|^(?:pause|put (?:a )?hold on) (?:everything|it all|all)\b|^nothing (?:should|may|must) (?:go|be sent)(?: out)?|^(?:no|don't let (?:any|the|my|more)|let no|stop (?:any|the|my|all)|keep (?:any|all|the|my))(?: more| further| other)? (?:applications?|emails?|letters?|mails?)\b.{0,30}\b(?:sent|go|goes|going|leave|out)\b/;
const UNDO = /^(?:undo|revert|take (?:that|it) back|put (?:it|that|the (?:old|earlier|previous|last) (?:one|letter|version|resume)) back|go back to (?:the )?(?:old|earlier|previous|last) (?:one|letter|version|resume|account))\b/;
const REVIEW_FIRST = /[,;.]?\s*(?:\b(?:and|but|then|so|also)\b[, ]*)*(?:\b(?:can|could|would) you (?:please )?)?\b(?:let me|show me|show them to me|i(?:'ll| will| can| want to| wanna| need to| have to|'d like to| would like to)|so (?:that )?i can|give me a chance to|wait for me to)\b[^.;]{0,50}\b(?:first|before (?:you |they |it |anything |we |any )?(?:actually |really )?(?:send|sending|sent|submit\w*|go|goes|get|gets|is|are|apply\w*)\b[^.;]*)[.! ]*$/;
const LETTER_CHANGE = /^(?:rewrite|reword|rephrase|shorten|lengthen|expand|polish|improve|edit|fix|trim|modify|adjust|tweak|revise|change|make)\b.*\b(?:letter|application|draft)\b/;
const SEND_WORD = /\b(?:send|sends|sending|apply|applying|submit|submitting|dispatch|shoot|fire|mail|email|deliver|get (?:them|it|those|these|my \w+) (?:out|over|off|to)|reach out|put me (?:forward|up)|throw my (?:hat|name))\b/;
const NO_SEND = /[,;]?\s*(?:\b(?:but|and|just|only|yet)\b[, ]*)*\b(?:don't (?:actually |really |yet )?(?:send|submit|mail|email|dispatch)(?: (?:them|it|any(?:thing)?|these|those|any of (?:them|it)|out|off|to (?:anyone|anybody|them|the (?:recruiters?|companies)|recruiters?)))*(?: (?:yet|now|for now|until i (?:say|check|look|read|approve|confirm)(?: (?:so|them|it))?|just yet|right now|today))*|without (?:actually )?(?:sending|submitting)(?: (?:them|it|anything|any(?: of them)?))*(?: (?:yet|for now))?|not send(?:ing)? (?:them|it|anything)(?: yet)?|no sending(?: yet)?|nothing (?:is |should be |gets )?sent(?: yet)?|i don't (?:want|wish|need) (?:you )?to (?:send|submit|mail|email)(?: (?:them|it|anything|any|out|off|yet|now|for now))*|(?:but |and )?not to be sent|hold (?:off )?(?:on )?sending(?: them)?|i(?:'ll| will) (?:send|review|check|read) (?:them|it) (?:myself|later|first|before sending|before (?:they|it) goe?s? out))\b[.!]*/;
const JOB_WORD = /\b(?:jobs?|roles?|openings?|opportunit(?:y|ies)|opps|positions?|vacanc(?:y|ies)|internships?|posts?|postings?|listings?|recruiters? (?:who|that|looking)|(?:companies|company|firms?|startups?|places|employers|anyone|everyone|anything|everything|whatever|those|ones?)(?: \w+)? (?:that|who|which|whose|matching|fitting|hiring|match|fit|suits?)|(?:matching|suitable|relevant|eligible|hiring) (?:companies|firms?|startups?|ones|recruiters?|employers|places)|matches|companies|recruiters)\b/;
const FITTING = /\b(?:match(?:es|ing)?|fits?|fitting|suits?|suitable|suited|relevant|right for me|good for me|eligible|qualify|qualified|align(?:s|ed)?|in line with|worth applying|based on my)\b/;
const DRAFT_WORD = /\b(?:drafts?|letters?|applications?)\b/;
const READY = /\b(?:waiting|ready|prepared|pending|written|finished|completed|for review|in review|i have|already)\b/;
const PAPERS = /\b(?:resume|cv|profile|details)\b/;
// Words about a time to send, which InboxPilot does not offer. A time a job was received or closes is not one.
const LATER = /\b(?:tomorrow|later|tonight|next (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in (?:an?|\d+|one|two|three|four|five|ten|thirty|half an?) (?:minutes?|mins?|hours?|days?)(?! )|at (?:\d{1,2}(?::\d\d)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight)(?: ?(?:am|pm|a\.m\.|p\.m\.|o'?clock))?\b(?! or| and|%)|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:this|in the) (?:evening|afternoon|morning)|after (?:lunch|dinner|work|class|i|they|the)|once (?:i|they|you|the)|when (?:i|they|you)|if (?!(?:the |its |their )?(?:fit|score|match)))\b/;
const PAGE_NAMES = [
  ['applications', /\b(?:applications?|outbox|drafts?)(?: (?:page|tab|screen|section|list))?\b/], ['profile', /\b(?:profile|resumes?(?: library)?)(?: (?:page|tab|screen|section))?\b/],
  ['ats', /\bats\b(?: \w+)*/], ['health', /\b(?:(?:app |system )?health|health report|problem report|error (?:log|report)s?|system (?:usage|status|monitor))(?: (?:page|tab|screen|section))?\b/],
  ['accounts', /\b(?:accounts?(?: (?:and|&) schedules?)?|schedules?|settings?|application rules|automatic settings|routines?)(?: (?:page|tab|screen|section))?\b/],
  ['setup', /\b(?:models?(?: (?:and|&) setup)?|setup|voice settings|cloud models?|network activity)(?: (?:page|tab|screen|section))?\b/], ['workspace', /\b(?:email )?workspace(?: (?:page|tab|screen))?\b/],
  ['automation', /\b(?:daily assistant|assistant|home|brief|main|dashboard|activity)(?: (?:page|tab|screen|history))?\b/],
];
const APPLIED = /\b(?:my|the|all|any|these|those|your|show|list|see|what|which|how many|status of|where) (?:\w+ ){0,3}?(?:applications?|drafts?|letters?)\b|\b(?:have|did|had) i (?:already )?appl(?:y|ied)\b|\b(?:companies|jobs|places|where|who) (?:have )?i(?:'ve| have)? (?:already )?applied\b|\bi(?:'ve| have)? applied (?:to|for)\b|\bwhat(?:'s| is) (?:waiting|in (?:the|my) outbox|(?:about|going) to go out|going out|ready to (?:go|send|be sent))\b|\bwhat (?:did|have) (?:you|i|inboxpilot) (?:sent|send)\b|\bwaiting for (?:me|my (?:review|approval))\b|\b(?:applications?|drafts?|letters?) (?:are |is |have |has )?(?:waiting|ready|pending|sent|been sent|going out)\b/;
const MINE = /\b(?:my|the) (?:profile|skills|cgpa|education|target roles?|details|projects|minimum fit|preferences)\b|\b(?:which|what) resumes?\b|\bmy (?:approved )?resumes?\b|\bwhat (?:do )?you know about me\b|\bhow complete is my profile\b/;
const LOOKING = /^(?:show|list|tell|give|find|search|look|get|see|read|display|view|check|bring|pull|summari[sz]e|open|go|remind|let me)\b/;
const EMAIL_WORD = /\b(?:e?mails?|messages?)\b/;

const HELP = /^(?:help(?: me)?|what (?:all )?can (?:you|i) (?:do|say|ask)(?: (?:here|for me|you))?|what do you do|how (?:do i use|does) (?:this|it|you|inboxpilot)(?: work)?|show me what you can do)$/;
const HELP_TEXT = 'You can ask about your mail, such as “which tests do I have this week”, or give an order, such as “find jobs that match my profile”, “write drafts for the best three” or “apply to the jobs that fit me”. You can also change settings here: “set the initial lookback to 20 days”, “add Docker to my skills” or “switch to dark mode”. Before anything is sent you see the list and confirm it.';
const NOT_SURE = 'InboxPilot is not sure what you want. Say it in other words, for example “find jobs that match my profile” or “deadlines this week”.';
const escaped = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- Answers InboxPilot gives instead of steps ----------
const steps = (list, extra = {}) => ({ kind: 'steps', steps: list, ...extra });
const step = (action, args = {}) => ({ action, args });
const asks = (text, options = [], extra = {}) => ({ kind: 'question', text, options, ...extra });
const say = (text, extra = {}) => ({ kind: 'say', text, ...extra });
const listed = (names, last = 'or') => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names.at(-1)}`;
const cap = text => text ? text[0].toUpperCase() + text.slice(1) : '';

// "Contoso or Contosa Labs?": the command again, with the name you choose in it.
function whichName(unsure, said, original) {
  const { said: word, options } = unsure, swap = name => {
    const pattern = new RegExp(word.split(/\s+/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^a-z0-9]+'), 'i');
    return pattern.test(original) ? original.replace(pattern, name) : `${original} (${name})`;
  };
  return asks(options.length > 1 ? `${listed(options)}?` : `Did you mean ${options[0]}?`, options.map(name => ({ label: name, say: swap(name) })), { about: 'name' });
}
const unknownName = (words, known) => asks(`InboxPilot found nothing in your mail for “${words.join(' ')}”. Which company or kind of job do you mean?`, known.slice(0, 4).map(name => ({ label: name, say: `Apply to ${name}` })), { about: 'name' });
const whatToSend = ctx => {
  const waiting = ctx.drafts.filter(draft => draft.status === 'review').length;
  return asks('Which applications do you mean?', [...(waiting ? [{ label: waiting === 1 ? 'The one that waits for me' : `The ${waiting} that wait for me`, say: 'Send the applications that wait for me' }] : []), { label: 'New jobs that fit me', say: 'Apply to the jobs that fit my profile' }], { about: 'target' });
};

// ---------- Settings ----------
const TURN = 'enable|disable|activate|deactivate|reduce|decrease|shorten|double|triple|mute|unmute|block|unblock|allow|forbid|use';
const NEVER_THERE = /\b(?:don't|do not|never) (?:ever )?apply (?:to|at) .+ (?:any ?more|again|ever|in (?:the )?future|from now on)$/;
// "I'd love it if ...", "set it up so that ...": what follows is the wish itself.
const WISH = /^(?:(?:i(?:'d| would) (?:(?:really|greatly|very much|much) )*(?:love|like|prefer|appreciate)(?: it)?(?: if)?|i (?:want|need)|request|set (?:it|things|this|everything) up(?: so| such)?|(?:make|have|keep) (?:it|things) so|make sure|ensure|see to it)(?: that)?)[, ]+(?!to\b)/;
// "The theme should be dark": a wish without a verb of its own.
const SHOULD = /^[^.?!]*\b(?:should|must|has to|needs to)\b/;
// "Block Contoso applications for good" is about one company, "block all applications" about all sending.
const FOREVER = '(?: (?:for good|for ever|forever|permanently|always|completely|altogether))', ALL_WORDS = '(?:all |any |every |the |my |future |further |more |new )*';
const BLOCK_ONE = [new RegExp(`^[^.?!]*?\\bblock ${ALL_WORDS}applications? (?:from|to|at|for|with) (?!(?:all|any\\w*|every\\w*|recruiters?|my|the|companies|now|today)\\b)([\\w&.' -]+?)${FOREVER}?[\\s.!?]*$`, 'i'), new RegExp(`^[^.?!]*?\\bblock ${ALL_WORDS}(?!(?:all|any|every|the|my|future|automatic|auto)\\b)([\\w&.' -]+?) (?:applications?|apps)${FOREVER}[\\s.!?]*$`, 'i')];
const PAGE_ONLY = /^(?:the |my )?(?:settings?|accounts?|schedules?|profile|resumes?|setup)(?:(?:,| and| &)+ (?:settings?|schedules?|resumes?|setup))*$/;
const SETTING_SPLIT = new RegExp(`(?:\\s*[,;.]\\s*|\\s+)(?:(?:and then|and also|and|then|also|plus|after that|afterwards|but)[, ]+)+(?=(?:then |also |just |finally |next )*(?:${VERBS}|${TURN})\\b)|\\s*[;.]\\s+(?=\\S)|,\\s*(?=(?:${VERBS.replace('|open', '').replace('|match', '')}|${TURN})\\b)`);
// Your words for settings, alone or next to another command: { steps } | a question | a note | { changes, rest } | null.
function settingsIn(bare, original, ctx) {
  if (!ctx.state || SETTING_QUESTION.test(bare) && !ASK_FILTER.test(bare)) return null;
  let text = bare, before, asked = /^[^.?!]{0,60}\b(?:make sure|ensure|see to it)\b/i.test(original) || SHOULD.test(bare); do { before = text; text = withoutPlace(text); if (WISH.test(text)) { text = text.replace(WISH, ''); asked = true; } text = stripPolite(text); } while (text !== before && text);
  const pieces = text.split(SETTING_SPLIT).map(item => stripPolite(item || '')).filter(item => item && !PAGE_ONLY.test(item));
  const answer = found => found.ask ? asks(found.ask.text, found.ask.options, { about: 'setting', page: found.ask.page }) : say(found.say);
  // "Set my signature to Best regards, Asha": everything after the name belongs to the text.
  const whole = readSettings(text, original, ctx, { asked }) || (pieces.length === 1 && pieces[0] !== text ? readSettings(pieces[0], asTyped(pieces[0], original), ctx) : null);
  if (whole?.long || pieces.length < 2) return !whole ? null : whole.changes ? steps([step('change_setting', { changes: whole.changes })]) : answer(whole);
  const read = pieces.map(piece => ASKING.test(piece) ? null : readSettings(piece, asTyped(piece, original), ctx)), own = read.filter(Boolean);
  if (!own.length) return null;
  const open = own.find(item => item.ask); if (open) return answer(open);
  const changes = [...new Map(own.flatMap(item => item.changes || []).map(change => [change.key, change])).values()], rest = pieces.filter((_, index) => !read[index]);
  if (!rest.length) return changes.length ? steps([step('change_setting', { changes })]) : answer(own.find(item => item.say));
  return { changes, rest: rest.map(piece => asTyped(piece, original)).join(' and ') };
}
const ASK_FILTER = /^show(?: me)? (?:the |only )?(?:jobs?|openings?|roles?|matches) in (?:the )?(?:ask|chat)\b.*\d/;
const SETTING_QUESTION = /^(?:what|which|when|where|who|why|how (?:many|much|long|often|is|does|do)|is|are|am|was|were|did|does|do i|show|tell|list|give|see|view)\b/;
// "What is my daily limit?", "show my settings", "is quiet hours on?"
function settingsQuestion(text, ctx) {
  if (!ctx.state || !SETTING_QUESTION.test(text) || ASK_FILTER.test(text)) return null;
  if (/^(?:show|see|view|list|tell|give|what)\b.*\b(?:my|the|all|current|your|every) (?:current |present |app |all )*(?:settings|preferences)\b/.test(text) && !/\b(?:page|tab|screen)\b/.test(text)) return steps([step('settings', { keys: [] })]);
  if (EMAIL_WORD.test(text) || JOB_WORD.test(text) && !/\b(?:fit|filter|limit|cap)\b/.test(text)) return null;
  const plain = text.replace(/^(?:(?:show|tell|give)(?: me)? )?(?:what|which|when|how (?:many|much|long|often)|is|are|does|do)\b/, ' '), keys = settingsAsked(plain, ctx);
  return keys.length && !/^(?:skills|name|email|phone|signature|template|model|resumeId|theme|jobTypes|persona|sending|identity)$/.test(keys[0]) || keys.length && /\b(?:setting|set to|set at|theme|time ?zone|model|signature|default resume)\b/.test(text) ? steps([step('settings', { keys })]) : null;
}
const FIT_HOW = /\bhow (?:do|does|did) (?:you|it|inboxpilot) (?:decide|work out|calculate|compute|get|make|measure|judge)\b.*\b(?:fit|match)\b|\b(?:how|what|why|which|explain|criteria|meaning|tell me)\b.*\b(?:fit(?:ness)?|match)(?:ing)?(?: |-)?(?:scores?|percent(?:age)?|number|points?|ratings?)\b|\b(?:fit|match)(?:ing)? scores?\b.*\b(?:work|works|calculated|computed|mean|means|made|decided|come from|criteria|worked out)\b|\bwhy (?:is|does|did|was) .*\b(?:fit|score|scored|match)\b/;
const ATS = /\bats\b|\bapplicant tracking\b|\bresume (?:score|check(?:er)?|parser)\b|\b(?:score|check|rate|test|grade|analy[sz]e) (?:of )?(?:my |the |this )?(?:\w+ ){0,3}(?:resume|cv)\b/;
function scoresPart(text, ctx) {
  if (ATS.test(text) && !/^(?:open|go to|take me)\b/.test(text) && !/\b(?:send|apply|attach|use|jobs?|letters?|drafts?|mention|projects?)\b/.test(text)) {
    const words = text.split(/[^a-z0-9+#]+/), named = (ctx.resumes || []).filter(file => file.name.toLowerCase().replace(/\.\w+$/, '').split(/[^a-z0-9+#]+/).filter(word => word.length > 1 && !/^(?:resume|cv)$/.test(word)).some(word => words.includes(word)));
    return steps([step('ats_score', named.length === 1 ? { resume: named[0].id } : {})]);
  }
  if (FIT_HOW.test(text) && !/\b(?:minimum|lowest|filter|hidden|left out)\b/.test(text)) { const named = reading(text, ctx).companies; return steps([step('fit_score', named.length ? { company: named[0] } : {})]); }
  return null;
}

// ---------- One part of a command ----------
// The verb a part opens with names nothing: "fire off", "hunt for".
const LEAD = new RegExp(`^(?:${VERBS.replace('|open', '').replace('|don\'t', '').replace('|dont', '').replace('|never', '').replace('|leave', '').replace('|skip', '')})\\b(?: (?:off|out|over|up|through|down)\\b)?`);
const reading = (text, ctx, extra = {}) => readSelection(text.replace(LEAD, ' ').trim(), { now: ctx.now, timeZone: ctx.timeZone, companies: ctx.companies, jobs: [...ctx.jobs, ...ctx.drafts], spoken: ctx.spoken, listed: !!ctx.pending || !!ctx.shown, ...extra });
const only = (list, sel) => pickFrom(list, sel);

// The jobs a part speaks of, as inputs for find_jobs; or a question.
function jobArgs(sel, ctx, original) {
  if (sel.unsure.length) return whichName(sel.unsure[0], '', original);
  const unknown = [...sel.unknown, ...(sel.except?.unknown || [])];
  if (unknown.length) return unknownName(unknown, ctx.companies);
  if (sel.vague || sel.except?.vague) return asks('How many do you mean, or which ones?', [{ label: 'All that fit', say: 'Apply to all jobs that fit my profile' }, { label: 'The best 3', say: 'Apply to the best 3 jobs that fit my profile' }], { about: 'which' });
  if (sel.index || sel.last || sel.except?.index || sel.except?.last) {
    if (ctx.shown?.kind !== 'jobs' && ctx.shown?.kind !== 'drafts') return asks('Which list do you mean? InboxPilot has not shown one here.', [{ label: 'Show jobs that fit me', say: 'Find jobs that match my profile' }], { about: 'which' });
  }
  const args = {}, most = sel.best || sel.count || sel.first;
  if (sel.companies.length) args.companies = sel.companies;
  if (sel.about.length) args.about = sel.about;
  if (sel.except?.companies.length) args.notCompanies = sel.except.companies;
  if (sel.except?.about.length) args.notAbout = sel.except.about;
  if (sel.minFit !== undefined) args.minFit = sel.minFit;
  if (sel.kind) args.kind = sel.kind;
  if (sel.range) args.range = sel.range;
  if (sel.closing) args.closing = sel.closing;
  if (most) args.most = most;
  return { args };
}
// The items of the list InboxPilot showed last, as steps that send or write them.
function fromShown(sel, ctx, { send, write }) {
  const { kind, items } = ctx.shown, picked = only(items, sel);
  if (picked.missing.length) return asks(`The list does not have ${listed(picked.missing, 'and')}. Which ones do you mean?`, [], { about: 'which' });
  if (!picked.items.length) return asks('That leaves nothing in the list. Which ones do you mean?', [], { about: 'which' });
  if (kind === 'drafts') {
    const open = picked.items.filter(item => item.status === 'review');
    if (!open.length) return say(picked.items.length === 1 ? `The application to ${picked.items[0].company || 'that company'} is not waiting for you any more.` : 'None of these applications waits for you any more.');
    return steps([step('send_applications', { drafts: open.map(item => item.id) })]);
  }
  return steps([step('find_jobs', { jobs: picked.items.map(item => item.key) }), ...(write || send ? [step('write_drafts')] : []), ...(send ? [step('send_applications')] : [])]);
}

const SOME = /\b(?:some|a few|several|certain|a bunch of|a handful of) (?:\w+ ){0,2}?(?:jobs?|applications?|openings?|roles?|positions?|companies|company|internships?|places|recruiters?|drafts?|letters?|ones?)\b/;
function sendPart(text, ctx, memory, original) {
  const applying = /^(?:apply|put me|throw my)\b/.test(text) || /\bapply\b/.test(text) && !/^send\b/.test(text), sel = reading(text, ctx);
  const later = text.replace(/\b(?:received|arrived|came|posted|sent|from|since|dated|clos\w+|due|deadlines?|expir\w+|ends?|ending|last dates?)\b[^,.]*$/, '').match(LATER);
  if (sel.unsure.length) return whichName(sel.unsure[0], '', original);
  if (/@/.test(text)) {
    const known = ctx.jobs.find(job => job.recruiterEmail && text.includes(job.recruiterEmail)) || ctx.drafts.find(draft => draft.to && text.includes(draft.to));
    if (!known) return { kind: 'refused', text: 'InboxPilot writes only to an address that stands in a job email, never to one from a command.', page: '' };
    return steps(known.key ? [step('find_jobs', { jobs: [known.key] }), step('write_drafts'), step('send_applications')] : [step('send_applications', { drafts: [known.id] })]);
  }
  if (later) return asks('InboxPilot cannot send at a set time or on a condition. It sends after you confirm the list, with a time to cancel. Shall it prepare the applications now?', [{ label: 'Prepare them now', say: original.replace(new RegExp(`\\s*${later[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'i'), '') || 'Apply to the jobs that fit my profile' }], { about: 'time' });
  if (SOME.test(text) || ((sel.place || sel.except?.place) && !sel.companies.length)) sel.vague = true;
  const jobs = JOB_WORD.test(text) || (FITTING.test(text) && !READY.test(text)), drafts = DRAFT_WORD.test(text) || /\b(?:what(?:'s| is)|ones?|everything|all|those|anything)(?: that(?:'s| is| are)?)? (?:\w+ )?(?:waiting|ready|prepared|pending)\b/.test(text);
  const listy = ctx.shown?.kind === 'jobs' && !sel.companies.length && !sel.about.length && (/\b(?:that|this|the|your) list\b/.test(text) || sel.except?.index || sel.except?.last);
  if (listy) return fromShown(sel, ctx, { send: true, write: true });
  const picks = sel.index || sel.first || sel.last || sel.vague, bare = !jobs && !drafts && !sel.companies.length && !sel.about.length && sel.minFit === undefined && !sel.kind && !sel.range && !sel.closing;
  // "Send them": what the part before it found, or the list on the screen.
  if (memory.found && (sel.pronoun || sel.all || bare || picks || drafts) && !sel.companies.length) {
    const args = jobArgs({ ...sel, unknown: sel.unknown.filter(word => !/^(?:recruiters?|companies)$/.test(word)) }, { ...ctx, shown: ctx.shown || { kind: 'jobs', items: [] } }, original);
    if (args.kind) return args;
    if (args.args.most) memory.found.args.most = args.args.most;
    if (args.args.minFit !== undefined) memory.found.args.minFit = args.args.minFit;
    for (const name of ['notCompanies', 'notAbout']) if (args.args[name]) memory.found.args[name] = args.args[name];
    return steps([...(memory.wrote ? [] : [step('write_drafts')]), step('send_applications')], { joins: true });
  }
  if (sel.unknown.length || sel.except?.unknown.length) return unknownName([...sel.unknown, ...(sel.except?.unknown || [])], ctx.companies);
  if (bare) {
    const shown = ctx.shown && ['jobs', 'drafts'].includes(ctx.shown.kind) && ctx.shown.items.length;
    if (shown && (sel.pronoun || sel.all || picks || sel.except)) {
      if (sel.vague) return asks('Which ones do you mean? Say their numbers or names.', [], { about: 'which' });
      // "It" for one of several is not clear.
      if (/\b(?:it|this|that)\b/.test(text) && !picks && !sel.all && ctx.shown.items.length > 1 && !/\b(?:this|that) (?:list|all)\b/.test(text)) return asks('Which one do you mean? Say its number or its company.', ctx.shown.items.slice(0, 4).map(item => ({ label: item.company || item.role, say: `Apply to ${item.company || item.role}` })), { about: 'which' });
      return fromShown(sel, ctx, { send: true, write: true });
    }
    return whatToSend(ctx);
  }
  const open = ctx.drafts.filter(draft => draft.status === 'review');
  // Drafts that are written and wait: "send my waiting applications", "send the Contoso draft".
  const anew = /\b(?:everyone|everybody|anyone|companies|firms|startups|employers|recruiters|places)\b(?: \w+)? (?:hiring|who|that|looking|with|recruiting)\b/.test(text) && !READY.test(text);
  if (!applying && drafts && !anew && !(FITTING.test(text) && !READY.test(text)) && !/\b(?:jobs?|openings?|roles?|positions?|internships?|vacanc\w+)\b/.test(text)) {
    if (!picks && !saysWhich(sel) && !sel.except && ctx.shown?.kind === 'drafts' && sel.pronoun && !READY.test(text)) return fromShown(sel, ctx, { send: true });
    if (picks && ctx.shown?.kind === 'drafts') return fromShown(sel, ctx, { send: true });
    if (sel.index || sel.last || sel.vague || (sel.first && !ctx.shown)) return asks('Which list do you mean? InboxPilot has not shown one here.', [{ label: 'Show what waits for me', say: 'Show the applications that wait for me' }], { about: 'which' });
    // "Send my application to Contoso" with nothing written yet: it is written, and shown before it is sent.
    const own = sel.companies.length && !open.some(draft => sel.companies.some(name => sameCompany(name, draft.company))) && sel.companies.every(name => ctx.jobs.some(job => sameCompany(name, job.company)));
    if (own && (!open.length || /\b(?:my|an?|the) (?:job )?application to\b/.test(text))) return steps([step('find_jobs', { companies: sel.companies }), step('write_drafts'), step('send_applications')]);
    if (!open.length) return asks('No application waits for you. Shall InboxPilot look for jobs that fit you?', [{ label: 'Find jobs that fit', say: 'Find jobs that match my profile' }], { about: 'target' });
    const { items, missing } = only(open, sel);
    if (missing.length) {
      const jobsThere = ctx.jobs.filter(job => sel.companies.some(name => sameCompany(name, job.company)));
      if (jobsThere.length) return asks(`There is no application for ${listed(missing, 'and')} yet. Shall InboxPilot write one? You see it before it is sent.`, [{ label: 'Write and show it', say: `Apply to ${listed(missing, 'and')}` }], { about: 'target' });
      return asks(`No application for ${listed(missing, 'and')} waits for you. Which one do you mean?`, open.slice(0, 4).map(draft => ({ label: draft.company || draft.role, say: `Send the ${draft.company || draft.role} application` })), { about: 'which' });
    }
    const chosen = sel.best || sel.count ? [...items].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, sel.best || sel.count) : items;
    return steps([step('send_applications', { drafts: chosen.map(draft => draft.id) })]);
  }
  if (picks && !sel.first && ctx.shown?.kind === 'jobs') return fromShown(sel, ctx, { send: true, write: true });
  if (sel.first && ctx.shown?.kind === 'jobs' && !FITTING.test(text)) return fromShown(sel, ctx, { send: true, write: true });
  // "Apply to all jobs" without a word about which: those that fit, as always.
  const args = jobArgs(sel, ctx, original);
  if (args.kind) return args;
  return steps([step('find_jobs', args.args), step('write_drafts'), step('send_applications')]);
}

function writePart(text, ctx, memory, original) {
  const sel = reading(text, ctx);
  if (memory.found && !sel.companies.length && !sel.about.length && !sel.unknown.length) return steps([step('write_drafts')], { joins: true, wrote: true });
  if (/\b(?:repl(?:y|ies)|response|answer)\b/.test(text)) return { kind: 'refused', text: 'InboxPilot writes applications. For a reply to an email, use Email workspace.', page: 'workspace' };
  if (!saysWhich(sel) && !sel.except && ctx.shown?.kind === 'jobs' && ctx.shown.items.length && (sel.pronoun || /\bfor (?:them|these|those|all)\b/.test(text))) return fromShown(sel, ctx, { write: true });
  if ((sel.index || sel.first || sel.last) && ctx.shown?.kind === 'jobs') return fromShown(sel, ctx, { write: true });
  const args = jobArgs(sel, ctx, original);
  if (args.kind) return args;
  if (!saysWhich(sel) && !JOB_WORD.test(text) && !FITTING.test(text) && !/\b(?:applications|drafts|letters)\b/.test(text)) return asks('Which job is it for?', [{ label: 'All jobs that fit me', say: 'Write drafts for the jobs that fit my profile' }], { about: 'target' });
  return steps([step('find_jobs', args.args), step('write_drafts')]);
}

// The one draft a part speaks of ("the Contoso letter", "the second one", "it"), or a question.
function oneDraft(text, ctx, original, statuses = ['review']) {
  const sel = reading(text, ctx), pool = ctx.pending?.what === 'send' ? ctx.pending.items : ctx.shown?.kind === 'drafts' ? ctx.shown.items : null, all = ctx.drafts.filter(draft => statuses.includes(draft.status));
  if (sel.unsure.length) return whichName(sel.unsure[0], '', original);
  if (sel.index || sel.first || sel.last) {
    if (!pool) return asks('Which list do you mean? InboxPilot has not shown one here.', [{ label: 'Show my applications', say: 'Show my applications' }], { about: 'which' });
    const { items, missing } = only(pool, { ...sel, companies: [], about: [] });
    return missing.length || items.length !== 1 ? asks('Which application do you mean? Say its number or its company.', [], { about: 'which' }) : { draft: items[0] };
  }
  if (sel.companies.length) {
    const found = all.filter(draft => sel.companies.some(name => companyKey(name) === companyKey(draft.company)));
    if (found.length === 1) return { draft: found[0] };
    return found.length ? asks(`${sel.companies[0]} has ${found.length} applications. Which one?`, found.map(draft => ({ label: draft.role || draft.company, say: `${original} (${draft.role})` })), { about: 'which' }) : say(`No application to ${listed(sel.companies)} waits for you.`);
  }
  if (sel.about.length) { const found = all.filter(draft => aboutJob(draft, sel.about)); if (found.length === 1) return { draft: found[0] }; if (found.length > 1) return asks('Which application do you mean?', found.slice(0, 4).map(draft => ({ label: `${draft.role} at ${draft.company}`, say: `${original} (${draft.company})` })), { about: 'which' }); }
  const near = pool?.length === 1 ? pool : all.length === 1 ? all : null;
  if (near) return { draft: near[0] };
  return all.length ? asks('Which application do you mean?', (pool || all).slice(0, 4).map(draft => ({ label: draft.company || draft.role || draft.to, say: `${original} (${draft.company || draft.role})` })), { about: 'which' }) : say('No application waits for you, so there is no letter to change.');
}

const HOW = /\b(?:short(?:er)?|long(?:er)?|brief(?:er)?|concise|formal|informal|polite|friendl\w+|warm\w*|professional|simple\w*|clear\w*|confident|enthusiastic|humble|direct|crisp|tight\w*|detailed|natural|less|more|tone|mention|add|include|remove|drop|cut|focus|emphasi[sz]e|highlight|start|end|open|close|sentence|paragraph|line|greeting|project|again|better|stronger|trim|shorten|lengthen|expand|reword|rephrase|rewrite|polish|improve|modify|revise|tweak|adjust|so that|to say)\b/;
function letterPart(text, ctx, original) {
  if (/^(?:\w+) (?:it|this|that|them|these)$/.test(text) && !/^(?:shorten|lengthen|expand|trim|polish|improve|rewrite|reword|rephrase)\b/.test(text)) return asks('What should InboxPilot change, and in which application?', [], { about: 'how' });
  if (!HOW.test(text)) return asks('What should change in the letter? For example, “make it shorter”.', [{ label: 'Make it shorter', say: `${original}: make it shorter` }], { about: 'how' });
  // What to change is yours to say; the names in it ("mention Tracker") are not companies to look for.
  const target = text.match(/\b(?:the |my )?((?:[\w&.'-]+ ){0,4}?)(?:application|letter|draft|one)\b(?: (?:for|to|at|of) (?:[\w&.'-]+ ?){1,4})?/)?.[0] || (/\b(?:number|#)\b/.test(text) ? text : text.replace(/\b(?:mention|add|include|remove|drop|highlight|emphasi[sz]e|focus on)\b.*$/, '')), found = oneDraft(target, ctx, original);
  return found.kind ? found : steps([step('change_letter', { drafts: [found.draft.id], how: original.trim().slice(0, 500) })]);
}
function resumePart(text, ctx, original) {
  const split = text.match(/^(.*?\b(?:resume|cv)\b)(.*)$/), spoken = (split?.[1] || text).replace(/\b(?:use|attach|switch|choose|pick|select|change|send|to|with|the|my|a|an|resume|cv|instead|different|another|other|file|version|swap|put|for|it|its)\b/g, ' ').split(/[^a-z0-9+#]+/).filter(word => word.length > 1);
  const files = ctx.resumes.filter(file => file.approved), about = file => `${file.name} ${file.tags || ''}`.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').replace(/\bml\b/, 'ml machine learning').replace(/\bmachine learning\b/, 'ml machine learning');
  // "Give me the data science resume": an everyday word counts only when a resume is called that.
  const words = spoken.filter(word => !isPlain(word) || ctx.resumes.some(file => about(file).split(' ').includes(word)));
  if (!files.length) return say('You have no approved resume yet. Add one under Profile & resumes.', { page: 'profile' });
  const tail = split?.[2] || '', companyFirst = !words.length, found = words.length ? files.filter(file => words.every(word => about(file).includes(word))) : [];
  const other = /\b(?:other|another|different)\b/.test(text) && files.length === 2;
  const target = oneDraft(tail || (ctx.pending ? '' : text.replace(/\b(?:resume|cv)\b.*$/, '')), ctx, original);
  if (found.length !== 1 && !other) {
    const known = words.length && !found.length ? ctx.resumes.find(file => !file.approved && words.every(word => about(file).includes(word))) : null;
    if (known) return say(`${known.name} is not approved yet. Approve it under Profile & resumes, then ask again.`, { page: 'profile' });
    return asks('Which resume?', files.slice(0, 5).map(file => ({ label: file.name, say: `Use the resume ${file.name}${tail || ''}` })), { about: 'resume', companyFirst });
  }
  if (target.kind) return target;
  const resume = other ? files.find(file => file.id !== target.draft.resume) : found[0];
  return steps([step('choose_resume', { drafts: [target.draft.id], resume: resume.id })]);
}

function accountPart(text, ctx) {
  const personal = ctx.accounts.filter(account => account.kind === 'personal'), university = ctx.accounts.filter(account => account.kind !== 'personal');
  if (/\b(?:all|both|every)\b(?: (?:my|the|of|connected))*(?: (?:accounts?|inbox(?:es)?|mail(?:box(?:es)?)?|gmails?))/.test(text) || /\ball accounts\b|\bboth\b/.test(text)) return steps([step('choose_account', { account: 'all' })]);
  const byAddress = ctx.accounts.find(account => text.includes(account.email.toLowerCase()));
  const wanted = byAddress ? [byAddress] : /\b(?:university|college|uni|campus|student|institute|school|office|work (?:account|e?mail|gmail|inbox|one))\b/.test(text) ? university : /\b(?:personal|private|own|gmail)\b/.test(text) ? personal : [];
  if (wanted.length === 1) return steps([step('choose_account', { account: wanted[0].id })]);
  return asks('Which account?', [...(wanted.length ? wanted : ctx.accounts).map(account => ({ label: account.email, say: `Switch to the account ${account.email}` })), { label: 'All accounts', say: 'Switch to all accounts' }], { about: 'account' });
}
function readPart(text, ctx, original) {
  const sel = reading(text.replace(/^(?:please )?(?:mark|flag)\b/, ' ').replace(/\b(?:brief|cards?|alerts?|notifications?)\b/g, ' '), ctx);
  if (sel.unsure.length) return whichName(sel.unsure[0], '', original);
  if (sel.companies.length || sel.range) {
    const mail = ctx.emails.filter(email => (!sel.companies.length || sel.companies.some(name => sameCompany(name, email.company))) && (!sel.range || (email.at >= sel.range.from && email.at < sel.range.to)));
    return mail.length ? steps([step('mark_reviewed', { emails: mail.map(email => email.id) })]) : say(`InboxPilot found no email ${sel.companies.length ? `from ${listed(sel.companies)}` : sel.range.label} to mark.`);
  }
  if (sel.unknown.length) return unknownName(sel.unknown, []);
  if (ctx.shown?.kind === 'emails' && (sel.index || sel.first || sel.last || sel.pronoun) && !/\ball\b/.test(text)) { const { items, missing } = only(ctx.shown.items, sel); return missing.length || !items.length ? asks('Which email do you mean?', [], { about: 'which' }) : steps([step('mark_reviewed', { emails: items.map(item => item.id) })]); }
  if (sel.all) { const unread = ctx.emails.filter(email => !email.read); return unread.length ? steps([step('mark_reviewed', { emails: unread.map(email => email.id) })]) : say('Every email on your brief is reviewed already.'); }
  return asks('Which emails do you mean?', [{ label: 'All of them', say: 'Mark all emails as reviewed' }], { about: 'which' });
}
const EVENT_KIND = [['interview', /\binterviews?\b/], ['test', /\b(?:tests?|assessments?|exams?)\b/], ['talk', /\b(?:talks?|ppts?|webinars?)\b/], ['round', /\brounds?\b/]];
function calendarPart(text, ctx, original) {
  const plain = text.replace(/\b(?:to|on|in|into) (?:my |the |their |your |our )?(?:calendar|diary|schedule)\b/g, ' ').replace(/^(?:add|put|save|schedule|block|book|sync|get|note|enter|set|create)\b/, ' ').replace(/\b(?:my|the) (?:calendar|diary)\b/g, ' '), sel = reading(plain.replace(/\b(?:interviews?|tests?|assessments?|exams?|talks?|ppts?|webinars?|rounds?|events?|meetings?|calls?)\b/g, ' '), ctx), kinds = EVENT_KIND.filter(([, pattern]) => pattern.test(plain)).map(([kind]) => kind);
  if (sel.unsure.length) return whichName(sel.unsure[0], '', original);
  const upcoming = ctx.events.filter(event => event.start > ctx.now), open = upcoming.filter(event => !event.added);
  if (!saysWhich(sel) && sel.pronoun && ctx.shown?.kind === 'events' && ctx.shown.items.length === 1) return steps([step('add_calendar', { emails: [ctx.shown.items[0].id] })]);
  if (sel.index && ctx.shown?.kind === 'events') { const { items, missing } = only(ctx.shown.items, sel); if (!missing.length && items.length) return steps([step('add_calendar', { emails: items.map(item => item.id) })]); }
  if (sel.unknown.length) return unknownName(sel.unknown, []);
  if (!saysWhich(sel) && !kinds.length && !sel.all) return asks('Which event should go on your calendar?', open.slice(0, 4).map(event => ({ label: event.title, say: `Add the ${event.company || event.title} ${event.kind || 'event'} to my calendar` })), { about: 'which' });
  const fits = event => (!sel.companies.length || sel.companies.some(name => sameCompany(name, event.company))) && (!kinds.length || kinds.includes(event.kind)) && (!sel.range || (event.start >= sel.range.from && event.start < sel.range.to));
  const found = open.filter(fits).sort((a, b) => a.start - b.start);
  // "The interview today", and it is on another day: the right day is offered, not assumed.
  const other = !found.length && sel.range && sel.companies.length ? open.filter(event => sel.companies.some(name => sameCompany(name, event.company)) && (!kinds.length || kinds.includes(event.kind))) : [];
  if (other.length) return asks(`That is not ${sel.range.label}. Shall this go on your calendar?`, other.slice(0, 4).map(event => ({ label: event.title, say: `Add the ${event.company || event.title} ${event.kind || 'event'} to my calendar` })), { about: 'which' });
  if (!found.length) return say(upcoming.some(fits) ? 'That is on your calendar already.' : `InboxPilot found no upcoming ${kinds[0] || 'event'}${sel.companies.length ? ` for ${listed(sel.companies)}` : ''}${sel.range ? ` ${sel.range.label}` : ''} with an exact time.`);
  if (found.length > 1 && !sel.all && !/\b(?:tests|interviews|events|talks|rounds|exams|assessments)\b/.test(plain) && !sel.range) return asks('Which one?', found.slice(0, 4).map(event => ({ label: event.title, say: `Add the ${event.company || event.title} ${event.kind || 'event'} to my calendar` })), { about: 'which' });
  return steps([step('add_calendar', { emails: found.slice(0, 20).map(event => event.id) })]);
}
function cancelPart(text, ctx, original) {
  const sel = reading(text, ctx), going = ctx.drafts.filter(draft => draft.status === 'outbox');
  if (sel.unsure.length) return whichName(sel.unsure[0], '', original);
  if (!going.length) return say('No application is waiting to go out, so there is nothing to cancel.');
  if (sel.companies.length || sel.about.length) {
    const { items, missing } = only(going, sel);
    return missing.length || !items.length ? say(`No application to ${listed(sel.companies.length ? sel.companies : sel.about)} is waiting to go out.`) : steps([step('cancel_application', { drafts: items.map(item => item.id) })]);
  }
  if (sel.unknown.length) return unknownName(sel.unknown, []);
  if (going.length === 1 || sel.all || /\bapplications\b/.test(text)) return steps([step('cancel_application', { drafts: going.map(item => item.id) })]);
  if ((sel.index || sel.first || sel.last) && ctx.shown?.kind === 'drafts') { const { items, missing } = only(ctx.shown.items, sel), out = items.filter(item => item.status === 'outbox'); if (!missing.length && out.length) return steps([step('cancel_application', { drafts: out.map(item => item.id) })]); }
  return asks('Which one should InboxPilot cancel?', [...going.slice(0, 4).map(draft => ({ label: draft.company || draft.to, say: `Cancel the application to ${draft.company || draft.to}` })), { label: 'All of them', say: 'Cancel all applications that are waiting to go out' }], { about: 'which' });
}
function pagePart(text) {
  const found = PAGE_NAMES.find(([, pattern]) => pattern.test(text.replace(/^(?:open|go|take|bring|show|switch)\b/, '')));
  return found ? steps([step('open_page', { page: found[0] })]) : null;
}

function lookPart(text, ctx, original) {
  const question = original.trim().slice(0, 500), lookup = (action, args = {}) => steps([step(action, { question, ...args })]);
  if (ctx.shown?.kind === 'drafts' || ctx.pending) {
    const letter = /\b(?:letter|draft|application|one|number|#)\b/.test(text) && /^(?:read|show|open|see|view|what(?:'s| is| does)|let me (?:see|read))\b/.test(text) ? reading(text, ctx) : null;
    const pool = ctx.pending?.what === 'send' ? ctx.pending.items : ctx.shown?.kind === 'drafts' ? ctx.shown.items : [];
    if (letter && (letter.index || letter.companies.length)) { const { items, missing } = only(pool, letter); if (!missing.length && items.length === 1) return steps([step('applications', { drafts: [items[0].id] })]); }
  }
  const context = { now: ctx.now, timeZone: ctx.timeZone, previous: ctx.previous };
  let topic = readQuestion(text, context, ctx.alerts || []);
  // "And next week?" goes on from the question before it; its first word says so.
  if (topic.topic === 'search' && ctx.previous) { const again = readQuestion(plainWords(original), context, ctx.alerts || []); if (again.followsUp) topic = again; }
  if (topic.topic === 'replies' || topic.topic === 'shortlists' || topic.topic === 'deadlines') return lookup(actionOfLookup(topic.topic));
  if (APPLIED.test(text) && !/\b(?:should|can|could|shall) i apply\b|\bto apply\b/.test(text) && !(FITTING.test(text) && !/\bapplied\b/.test(text))) {
    const sel = reading(text, ctx);
    if (/\b(?:read|open|see|view|show)\b/.test(text) && sel.companies.length === 1) { const own = ctx.drafts.filter(draft => sameCompany(draft.company, sel.companies[0])); if (own.length) return steps([step('applications', { drafts: own.map(draft => draft.id) })]); }
    return steps([step('applications', { which: /\b(?:sent|applied|submitted|gone out|went out)\b|\b(?:did|have) (?:i|you|we) (?:already |ever |even )?(?:send|submit)\b/.test(text) ? 'sent' : /\b(?:outbox|going out|go out|about to|on (?:its|their) way)\b/.test(text) ? 'going' : /\b(?:waiting|review|pending|ready|need|drafts?|approval)\b/.test(text) ? 'waiting' : '', ...(sel.companies.length ? { company: sel.companies[0] } : {}) })]);
  }
  if (MINE.test(text) && !JOB_WORD.test(text) && !FITTING.test(text)) return steps([step('profile')]);
  if (topic.topic !== 'search') return lookup(actionOfLookup(topic.topic));
  if (EMAIL_WORD.test(text) && LOOKING.test(text)) return lookup('email');
  return null;
}

// One part, by its first word. Null when code does not know how it is meant.
function part(text, ctx, memory, original) {
  if (ASKING.test(text)) return lookPart(text, ctx, original);
  if (/^(?:mark|flag)\b/.test(text) && /\b(?:read|reviewed|done|seen)\b/.test(text) || /^i(?:'ve| have)? (?:already )?read\b/.test(text)) return readPart(text.replace(/\bas (?:read|reviewed|done|seen)\b|\b(?:reviewed|read|done|seen)\b/g, ' '), ctx, original);
  if (/\b(?:calendar|diary)\b/.test(text) && /^(?:add|put|save|schedule|block|book|sync|get|note|enter|set|create)\b/.test(text)) return calendarPart(text, ctx, original);
  if (/^(?:switch|change|go|move|use|choose|select|show|only|look|pick|check|see|work)\b/.test(text) && /\b(?:accounts?|inbox(?:es)?|gmails?|mailbox(?:es)?)\b/.test(text) && !/\bpage\b/.test(text) && (/\b(?:personal|university|college|uni|campus|student|institute|both|other|private|work)\b/.test(text) || /\b(?:all|every)(?: (?:my|the|of|connected))* (?:accounts?|inbox(?:es)?|gmails?|mailbox(?:es)?)\b/.test(text) || /^(?:switch|change|choose|select|use)\b/.test(text) || ctx.accounts.some(account => text.includes(account.email.toLowerCase()))) && !/\b(?:emails?|mails?|messages?) (?:from|about|in|of)\b/.test(text)) return accountPart(text, ctx);
  if (/^(?:see|show|view|get|give|bring|go|read|display|list|let)\b.*\b(?:from|of|in|for|to) (?:all|both)(?: (?:my|the|of|connected))* (?:accounts?|inbox(?:es)?)\b/.test(text)) return accountPart(text, ctx);
  if (/^(?:switch|change|go|move)(?: back)? (?:over )?to (?:my |the )?(?:personal|university|college|uni|student|work)\b/.test(text)) return accountPart(text, ctx);
  if (/^(?:scan|refresh|fetch|sync)\b/.test(text) || /^(?:get|grab|pull|bring)\b(?! .*\b(?:from|about)\b).*\b(?:new|latest|newest|fresh)\b.*\b(?:e?mails?|messages?)\b/.test(text) || /^(?:check|look|get|update|pull|see)\b.*\b(?:for|if|the|my|any|in)?\s*\b(?:new|latest|fresh)\b.*\b(?:mail|mails|emails?|messages?)\b/.test(text) && /^(?:check|look|get|pull|update|see if)\b/.test(text) && !/\b(?:from|about)\b/.test(text) || /^(?:update|check) (?:my |the )?(?:inbox|mailbox|gmail|e?mails?)(?: (?:now|again|for me|quickly))+$/.test(text) || /^(?:run|start|do) (?:a |the |another )?(?:new )?scan\b/.test(text)) return steps([step('scan')]);
  if (/^(?:use|attach|switch|choose|pick|select|change|swap|put)\b.*\b(?:resume|cv)\b/.test(text) || /^(?:send|give|mail)\b.*\b(?:resume|cv)\b.*\binstead\b/.test(text)) return resumePart(text, ctx, original);
  if (/^(?:cancel|withdraw|recall|call off|hold back|take back|abort|pull|hold)\b/.test(text) || /^(?:take|get|bring|pull|call|hold|keep)\b.*\b(?:application|letter|draft|one|it)\b.*\bback\b/.test(text) && ctx.drafts.some(draft => draft.status === 'outbox') || /^(?:stop|don't (?:send|let))\b.*\b(?:application|applications|one|letter|email)\b/.test(text) || /^don't (?:send|apply)\b/.test(text)) return cancelPart(text.replace(/^(?:cancel|withdraw|recall|call off|hold back|take back|take|get|bring|call|keep|abort|pull|hold|stop|don't (?:send|let|apply))\b/, ' ').replace(/\bbefore\b.*$/, ' ').trim(), ctx, original);
  if (/^(?:i )?(?:need|want|have|would like) (?:a |some )?changes? (?:in|to|on|for)\b.*\b(?:letter|application|draft)\b/.test(text)) return letterPart(text.replace(/^.*?\bchanges? (?:in|to|on|for)\b/, 'change'), ctx, original);
  // "I want my Contoso letter to be shorter."
  if (/^i(?:'d| would)? (?:want|need|like|prefer) (?:my|the) .*\b(?:letter|application|draft)\b.*\b(?:to be|be|to sound)\b/.test(text) && HOW.test(text)) return letterPart(text, ctx, original);
  if (/^(?:rewrite|reword|rephrase|shorten|lengthen|expand|polish|improve|edit|fix|trim|modify|adjust|tweak|revise)\b/.test(text) || (/^(?:make|change|add|remove|mention|include|drop|cut|put|turn)\b/.test(text) && (/\b(?:letter|application|draft)\b/.test(text) && !/^(?:make|add)\b.*\b(?:applications|drafts|letters)\b/.test(text) || /\b(?:it|this|that|one|number \w+)\b/.test(text)) && HOW.test(text))) return letterPart(text, ctx, original);
  if (/^(?:get|have|keep)\b.*\b(?:applications?|letters?|drafts?)\b.*\b(?:ready|written|prepared|drafted|done)\b/.test(text) && !/\b(?:that|which) (?:are|is)\b/.test(text)) return writePart(text, ctx, memory, original);
  if (/^(?:write|draft|prepare|create|compose|generate|make)\b/.test(text) && (/\b(?:drafts?|letters?|applications?|cover)\b/.test(text) || /^draft\b/.test(text) || memory.found)) return writePart(text, ctx, memory, original);
  if (/^(?:open|go to|go back to|take me|bring me|bring up|show(?: me)?(?: the)?|jump to|navigate)\b/.test(text) && !EMAIL_WORD.test(text.replace(/email workspace/, '')) && (/\b(?:page|tab|screen|section|settings?|workspace|setup|daily assistant|dashboard|home)\b/.test(text) || /^(?:open|go to|go back to|take me|jump to|navigate)\b/.test(text) && !/\b(?:roles?|jobs?|positions?|openings?)\b/.test(text))) {
    const named = reading(text, ctx).companies; if (named.length && /\b(?:application|draft|letter)\b/.test(text)) return lookPart(text, ctx, original) ;
    const page = pagePart(text); if (page) return page;
  }
  if (/^(?:see|view|display|look at|get to|check)\b.*\b(?:page|tab|screen)$/.test(text)) { const page = pagePart(text); if (page) return page; }
  // "Go for the top one": near enough to an order to offer it, not to follow it.
  if (/^(?:go (?:for|with)|pick|choose|select|take|i (?:like|choose|pick|want|prefer))\b/.test(text) && ctx.shown?.kind === 'jobs') {
    const sel = reading(text, ctx), { items, missing } = only(ctx.shown.items, sel);
    if ((sel.index || sel.first || sel.best || sel.last || sel.companies.length) && !missing.length && items.length) { const names = listed(items.map(item => item.company || item.role), 'and'); return asks(`What should InboxPilot do for ${names}?`, [{ label: 'Apply', say: `Apply to ${names}` }, { label: 'Only write', say: `Write drafts for ${names}` }], { about: 'target' }); }
  }
  if (/^(?:send|submit|dispatch|shoot|fire|apply|put me|throw my|deliver)\b/.test(text) || /^(?:mail|email) (?:my|the|them|it|this|these|those|out|to|off|all|every|recruiters?|hr)\b/.test(text) || /^(?:get|fire|shoot) (?:them|it|those|these|my \w+) (?:out|over|off|to)\b/.test(text)) return sendPart(text, ctx, memory, original);
  // "Find the jobs that fit": compared with your profile, not only listed.
  if ((/^(?:find|search|look|get|gather|collect|see|show|list|pick|select|compare|match|give|check|identify|bring|pull|choose|go through|filter)\b/.test(text)) && FITTING.test(text) && (JOB_WORD.test(text) || DRAFT_WORD.test(text) || /\b(?:something|anything|ones?)\b/.test(text)) && !/\beligible\b/.test(text) || /^(?:compare|match)\b/.test(text) && JOB_WORD.test(text) || /^(?:find|search|look|hunt)\b.*\b(?:jobs?|internships?|openings?|roles?|positions?|opportunities|vacancies|work)\b/.test(text) && !/\b(?:e?mails?|messages?)\b/.test(text)) {
    const args = jobArgs(reading(text, ctx), ctx, original);
    return args.kind ? args : steps([step('find_jobs', args.args)], { found: true });
  }
  if (LOOKING.test(text) || !VERB_FIRST.test(text)) return lookPart(text, ctx, original);
  return null;
}

// ---------- Your answer to a list that waits for it ----------
function replyToList(text, ctx, original) {
  // "Add them" for a list that sends, or "send them" for one that goes on the calendar, is no clear yes.
  const { what, items, last } = ctx.pending, pattern = { send: CLEAR_SEND, calendar: CLEAR_ADD, settings: CLEAR_CHANGE }[what];
  let plain = text.replace(/[.!]+$/, '').trim().replace(/^i (?:really )?(?:don't|do not) (?:want|wish|need) (?:you )?to (?=(?:send|include|add) (?!(?:it|them|this|these|those|that|any|anything|the list)\b))/, "don't ");
  // "I don't want anything on the list to be sent."
  if (/^(?:i )?(?:really )?don't want (?:any(?:thing)?|any of (?:it|them|these|those|the applications)|a single one|them|these|this|it)\b.{0,24}\b(?:to be sent|sent|to go(?: out)?)(?: (?:out|now|at all|today))*$/.test(plain)) return { kind: 'decline' };
  // "I'm not interested in the Contoso one" takes it out; "in that" for a list of several is asked about.
  plain = plain.replace(/^(?:say no[,.]? )?(?:i(?:'m| am) )?(?:not|no longer) (?:interested in|applying (?:to|for|at)|going (?:for|to apply (?:to|for|at)))\b/, "don't send");
  if (/\b(?:changed my mind|change of (?:heart|mind)|second thoughts|don't want to (?:go through|do this|(?:send|apply)(?: (?:it|them|this|these|those|that|any|anything|any of (?:it|them)|the list))?(?= ?(?:$|[,.!]|any ?more|now|today|right now|after all))))\b/.test(plain) || /\bdon't want to (?:send|apply)$/.test(plain) || /^(?:forget|drop|cancel|discard|scrap) (?:about )?(?:the|this|that) (?:whole |entire )?list\b/.test(plain) || NO.test(plain) || STOP.test(plain) || /^(?:cancel|delete|remove|drop|scrap|discard|clear|empty|dismiss|stop|throw away) (?:all|everything|every one|the (?:whole|entire|full) list|the list|the applications (?:on|from|in) (?:the|this|that) list|them all|all of (?:it|them))\b(?!.*\b(?:but|except|without|apart|other than|to|for|from (?!the|this|that))\b)[^.]{0,90}$/.test(plain)) return { kind: 'decline' };
  if ([CLEAR_SEND, CLEAR_ADD, CLEAR_CHANGE].some(other => other !== pattern && other.test(plain)) && !pattern.test(plain)) return { kind: 'again', why: { send: 'This list is for sending.', calendar: 'This list is for your calendar.', settings: 'This list is for your settings.' }[what] };
  // Nothing leaves your PC when a setting changes, so a plain yes to the list you see is enough.
  if (what === 'settings' && last && BARE_YES.test(plain) && !/\b(?:send|add)\b/.test(plain)) return { kind: 'confirm' };
  const yes = plain.match(pattern);
  if (yes) {
    const counted = yes[1] ? numberOf(yes[1]) : /\bboth\b/.test(plain) ? 2 : items.length, single = /(?: |^)(?:it|this|that|this one|that one)(?: |$)/.test(plain.replace(/^.*\b(?:send|add|put|change|save|apply|set|update|make)\b/, ''));
    // Only the list InboxPilot showed last can be confirmed, whole, by words that say so.
    if (!last) return { kind: 'again', why: 'Here is the list once more.' };
    if (counted !== items.length || (single && items.length > 1)) return { kind: 'again', why: `The list has ${items.length} ${items.length === 1 ? 'item' : 'items'}.` };
    return { kind: 'confirm' };
  }
  if (BARE_YES.test(plain)) return { kind: 'again', why: '' };
  // More follows the yes ("Send all of them. Or wait, how many?"): read again, then say it once, clearly.
  const [first, ...more] = plain.split(/[.?!;]+\s+|,\s+(?:and|just|then)\s+/); if (more.length && (pattern.test(first) || BARE_YES.test(first))) return { kind: 'again', why: '' };
  // Another verb is another command: the list keeps waiting.
  const edits = /^(?:(?:yes|yeah|ok|okay|no|sure)[, ]+)*(?:but |and |then )*(?:only|just|keep|not|don't (?:send|include|add)|do not|leave|take|remove|drop|skip|without|exclude|except|minus|all but|everything but|all except|send (?:only|just|all (?:but|except)|everything (?:but|except)|the (?:first|last|top|second|third|fourth|fifth|best)|number|\d)|send (?!(?:my|a|an|the applications|the drafts)\b)|the (?:first|last|second|third|top|best)|number|numbers|\d)\b/;
  if (!edits.test(plain) || /\b(?:resume|cv|shorter|longer|formal|mention|calendar)\b/.test(plain) && what === 'send') return null;
  // "Just leave the first three" keeps them; "leave out the first three" does not.
  const words = plain.replace(/^(?:(?:yes|yeah|ok|okay|no|sure)[, ]+)*(?:but |and |then )*/, '').replace(/\b(?:just|only) leave (?!out\b)/.test(plainWords(original)) ? /^leave\b/ : /^leave (?:only|just)\b|^leave\b(?=.* (?:on|in) (?:it|there|the list)$)/, 'keep').replace(/\b(?:out|away|off) of (?:it|the list)\b|\b(?:from|off|in|on) (?:the|this|that|my) (?:list|applications)\b(?: (?:of|that|which|to)\b.*$)?/g, ' ');
  const out = words.match(/^(?:not|don't (?:send|include|add)|do not (?:send|include)|leave out|leave|take out|take|remove|drop|skip|without|exclude|except|minus)\b(.*)$/), tail = out ? out[1].replace(/\bout\b/g, ' ') : '';
  // "Remove all but the first two" keeps the first two.
  const taken = out ? reading(tail, ctx) : null, rest = taken?.except && taken.all && !saysWhich(taken) ? { companies: [], about: [], unsure: [], unknown: [], ...taken.except, except: null } : null;
  const sel = rest || (out ? { companies: [], about: [], unsure: [], unknown: [], except: taken } : reading(words.replace(/^(?:send|keep|only|just)\b(?: (?:only|just))?/, ' '), ctx));
  const unsure = [...sel.unsure, ...(sel.except?.unsure || [])], unknown = [...sel.unknown, ...(sel.except?.unknown || [])], names = items.map(item => item.company || item.role);
  if (unsure.length) return whichName(unsure[0], '', original);
  if (unknown.length) return asks(`The list does not have “${unknown.join(' ')}”. It has ${listed(names, 'and')}.`, [], { about: 'which', list: true });
  // All of them, and nothing left out: that is the yes, so it has to be said clearly.
  if (sel.all && !out && !sel.vague && !sel.except && !saysWhich(sel)) return { kind: 'again', why: '' };
  if (sel.vague || sel.except?.vague || !(saysWhich(sel) || (sel.except && saysWhich(sel.except)))) return asks(`Which ones do you mean? The list has ${listed(names, 'and')}.`, [], { about: 'which', list: true });
  const picked = pickFrom(items, sel);
  if (picked.missing.length) return asks(`The list does not have ${listed(picked.missing, 'and')}. It has ${listed(names, 'and')}.`, [], { about: 'which', list: true });
  if (!picked.items.length) return { kind: 'decline' };
  if (picked.items.length === items.length) return { kind: 'again', why: '' };
  return { kind: 'narrow', keep: picked.items.map(item => item.id) };
}

// ---------- The whole command ----------
// Returns one of: { kind: 'steps', steps }, 'question' (text, options), 'refused' (text, page), 'say' (text), 'confirm',
// 'narrow' (keep), 'decline', 'again', 'undo', or { kind: 'unknown' } for the model to read.
export function understand(said, ctx) {
  let original = String(said || '').trim(); const one = BLOCK_ONE.map(words => original.match(words)?.[1]).find(Boolean); if (one) original = `Never apply to ${one}`;
  const { text } = tidy(original); let bare = text.replace(/[?.!]+$/, '').trim();
  if (!bare) return asks('What should InboxPilot do?', [], { about: 'empty' });
  // A setting is changed whatever list waits; stopping and pausing come first, always.
  const aside = STOP.test(bare) && !NEVER_THERE.test(bare) || PAUSE.test(bare) && !NOT_TO_ONE.test(bare) && !/\bnotifications?\b/.test(bare) || ctx.nested ? null : settingsIn(bare, original, ctx);
  if (aside?.kind) return aside;
  if (aside) {
    const next = understand(aside.rest, { ...ctx, nested: true, pending: null }), change = aside.changes.length ? [step('change_setting', { changes: aside.changes })] : [];
    if (next.kind === 'steps') return steps([...change, ...next.steps]);
    if (next.kind === 'unknown' || !change.length) return next;
    return { ...next, text: `${next.text} The setting was not changed yet.` };
  }
  if (ctx.pending) {
    const reply = replyToList(bare, ctx, original); if (reply) return reply;
    // "Just Contoso and Tailspin": names of the list and nothing else.
    const names = VERB_FIRST.test(bare) || ASKING.test(bare) ? null : reading(bare, ctx);
    if (names?.companies.length && !names.unknown.length && !names.unsure.length && !names.about.length && /^(?:[\w&.'-]+[, ]*){1,8}$/.test(bare) && !/\b(?:interview|test|email|mail|letter|deadline|job|jobs|role)s?\b/.test(bare)) {
      const chosen = pickFrom(ctx.pending.items, { ...names, except: null });
      if (!chosen.missing.length && chosen.items.length) return /\b(?:only|just)\b/i.test(original) ? { kind: 'narrow', keep: chosen.items.map(item => item.id) } : asks(`Shall only ${listed(names.companies, 'and')} stay on the list?`, [{ label: 'Yes, only that', say: `Only ${listed(names.companies, 'and')}` }], { about: 'which', list: true });
    }
  }
  // Without a list that waits, "yes, send them" is only "send them".
  if (!ctx.pending) bare = bare.replace(new RegExp(`^(?:${CLEAR_WORD}[,.! ]+)+(?=(?:send|add|put)\\b)`), '');
  // "Stop" always works at once: it ends the command that is running, or pauses sending when something is about to go out.
  if (STOP.test(bare)) return ctx.running ? steps([step('stop_command')]) : ctx.drafts.some(draft => draft.status === 'outbox') ? steps([step('pause_sending')]) : say('Nothing is running.');
  if (PAUSE.test(bare)) return steps([step('pause_sending')]);
  // An answer to InboxPilot's own question, by the name on one of its buttons.
  if (ctx.asked?.options?.length) {
    const answer = bare.replace(/^(?:the |i mean(?:t)? |yes,? |it's |it is )+/, ''), hit = ctx.asked.options.filter(option => plainWords(option.label).replace(/[?.!]+$/, '') === answer || companyKey(option.label) === companyKey(answer));
    if (hit.length === 1 && hit[0].say !== original) return understand(hit[0].say, { ...ctx, asked: null, spoken: false });
    if (/^(?:yes|yeah|yep|ok|okay|sure|please do|do it|go ahead)$/.test(bare) && ctx.asked.options.length === 1) return understand(ctx.asked.options[0].say, { ...ctx, asked: null, spoken: false });
  }
  const scores = scoresPart(bare, ctx); if (scores) return scores;
  const asked = settingsQuestion(bare, ctx); if (asked) return asked;
  if (BARE_YES.test(bare) || NO.test(bare)) return /^(?:n|don't|cancel|stop|forget|leave|abort|not)/.test(bare) ? say('Nothing is waiting for your answer, and nothing was sent.') : asks('Nothing is waiting for a yes. What should InboxPilot do?', [], { about: 'empty' });
  if (UNDO.test(bare)) return { kind: 'undo' };
  if (HELP.test(bare)) return say(HELP_TEXT);
  if (/^(?:do )?(?:something|anything|stuff|the (?:other|same|usual)(?: (?:one|thing))?|another one)$/.test(bare)) return asks(NOT_SURE, [], { about: 'unclear' });
  // The name of an email InboxPilot does not trust, typed as it stands there: "Apply to Send Them All".
  // Spoken, it has no capitals; a name that begins with an order is still a name after "apply to".
  const doubted = SEND_WORD.test(bare) && (ctx.doubtful || []).find(name => new RegExp(`\\b(?:to|for|at|with) ${escaped(name)}`).test(original) || (VERB_FIRST.test(name.toLowerCase()) && new RegExp(`\\bapply(?:ing)? to ${escaped(name)}\\b`, 'i').test(original)));
  if (doubted) return say(`InboxPilot does not trust the email from ${doubted}, so it does not apply there. Its reasons are on the email's card in Daily assistant.`, { page: 'automation' });
  if (/^(?:change|set|fix|do|make|handle|finish|update|adjust|start|run) (?:it|this|that|them|the thing)(?: up| out| again)?$/.test(bare)) return asks(NOT_SURE, [], { about: 'unclear' });
  // "Can I apply to new jobs every morning?" asks for what is refused.
  const asking = ASKING.test(bare) && !(/^(?:can|could|may) (?:i|you)\b/.test(bare) && (EVERY.test(bare) || /\bautomatic|\bby itself\b|\bwithout (?:asking|my)\b/.test(bare))) && !(/^(?:(?:can|could) i get|how (?:do|can|could) i|is it possible)\b/.test(bare) && EVERY.test(bare) && SEND_WORD.test(bare.replace(/\bapplies\b/, 'apply')));
  if (!asking) {
    for (const [pattern, why, page, only] of REFUSALS) if (pattern.test(bare) && (!only || only.test(bare)) && !/^(?:show|find|list|read|open|go)\b/.test(bare.replace(/^(?:open|go)\b.*\b(?:delete|clear)\b/, ''))) return { kind: 'refused', text: why, page };
    if (EVERY.test(bare)) return { kind: 'refused', text: 'You set up a routine on the screen, not with a command. Run the command once; when it is done, choose Save as routine on it.', page: '', routine: true };
  }
  // "... and let me read them before you send them": they are written, and nothing is sent.
  const review = !asking && REVIEW_FIRST.exec(bare), looked = review?.index > 0;
  if (looked) bare = bare.slice(0, review.index).trim();
  const noSend = !asking && (NO_SEND.exec(` ${bare}`) || looked), whole = noSend ? ` ${bare}`.replace(NO_SEND, ' ').replace(/\s+/g, ' ').replace(/[ ,]+$/, '').trim() : bare;
  if (noSend && !whole) return cancelPart('', ctx, original);
  // "Don't send the Contoso one": it stands alone and speaks of one that waits to go out.
  const alone = noSend && /^(?:the|to|number|#|\w+$)/.test(whole) && !VERB_FIRST.test(whole) && !ASKING.test(whole);
  if (alone) return cancelPart(whole, ctx, original);
  const parts = [], memory = {}, plan = [];
  // "Rewrite the Contoso letter and add my project" is one change.
  for (const item of whole.split(SPLIT).map(words => stripPolite(words || '')).filter(Boolean)) {
    if (parts.length && LETTER_CHANGE.test(parts.at(-1)) && /^(?:add|mention|include|make it|keep it|remove|drop|focus|use|put)\b/.test(item) && !/\b(?:resume|cv|calendar)\b/.test(item)) parts[parts.length - 1] += ` and ${item}`; else parts.push(item);
  }
  for (const words of parts) {
    // "Go through my mail and find jobs": the first half says nothing the second does not.
    if (parts.length > 1 && /^(?:go|look|search|browse|dig|read)(?: through| in| into)? (?:my |the |all |all my )*(?:e?mails?|inbox|messages)$/.test(words) && !/\bnew\b/.test(words)) continue;
    if (/^don't\b/.test(words) && plan.length) continue;
    const found = part(words, ctx, memory, parts.length === 1 ? original : words);
    if (!found) return { kind: 'unknown', noSend: !!noSend };
    if (found.kind !== 'steps') return parts.length > 1 && found.kind === 'say' && plan.length ? steps(plan) : found;
    if (found.joins) memory.wrote ||= found.wrote;
    const search = found.steps.find(item => item.action === 'find_jobs');
    if (search) { memory.found = search; memory.wrote = found.steps.some(item => item.action === 'write_drafts'); }
    plan.push(...found.steps);
  }
  // "Send all the applications on the list, now": meant for the list that waits, but not said clearly enough to count as the yes.
  const drafts = ctx.pending?.what === 'send' && plan.length === 1 && plan[0].action === 'send_applications' ? plan[0].args.drafts : null;
  if (drafts && ctx.pending.items.every(item => drafts.includes(item.id))) return { kind: 'again', why: '' };
  return finish(plan, { noSend: !!noSend, text: bare, ctx });
}
// The last look at a plan, whoever made it.
function finish(plan, { noSend, text, ctx }) {
  let out = noSend ? plan.filter(item => item.action !== 'send_applications') : plan;
  // "Show the drafts and send them": looking first changes nothing.
  out = out.filter((item, index) => !(item.action === 'find_jobs' && index > 0 && out.slice(0, index).some(other => other.action === 'find_jobs' && JSON.stringify(other.args) === JSON.stringify(item.args))));
  if (!out.length) return say('Nothing is sent.');
  if (out.some(item => item.action === 'send_applications') && !SEND_WORD.test(text)) return whatToSend(ctx);
  return steps(out);
}

// ---------- The model, for what the patterns cannot read ----------
const LOOKS = Object.entries(ACTIONS).filter(([, action]) => action.kind === 'look').map(([name]) => name);
export const PLAN_PROMPT = `You turn one command or question of a job seeker into actions for their email assistant. The words may be spoken, so ignore filler words and small mistakes. Choose only from these actions, in the order they should happen:
${Object.entries(ACTIONS).map(([name, { about }]) => `- ${name}: ${about}`).join('\n')}
- not_possible: anything else: connecting accounts, passwords or keys, deleting, messages to other people, filling forms, things outside email and job applications
- unclear: the words do not say what to do
Rules:
- A question or a wish to see something is one look action, never an action that changes or sends.
- Applying or sending an application for jobs is find_jobs, write_drafts, send_applications.
- Preparing or drafting applications without sending is find_jobs, write_drafts.
- Use send_applications only when the person says to send, apply or submit. When they say not to send, leave it out.
Examples:
"fire off my resume to whoever is a good match" -> find_jobs, write_drafts, send_applications
"get letters ready for the ones that suit me" -> find_jobs, write_drafts
"anything interesting for me lately" -> openings
"has anybody answered me" -> replies
"grab whatever landed in my inbox" -> scan
"look further back in my mail when you start, three weeks" -> change_setting
"play some music" -> not_possible
"do the thing" -> unclear
Return JSON with actions.`;
const PLAN_SCHEMA = { type: 'object', properties: { actions: { type: 'array', items: { type: 'string', enum: [...Object.keys(ACTIONS), 'not_possible', 'unclear'] }, minItems: 1, maxItems: 4 } }, required: ['actions'], additionalProperties: false };
// Which setting your words mean, when they do not name it. The new value is read by code; you see the change before it is made.
export const SETTING_PROMPT = `One sentence asks an app to change a setting. Choose the setting it means, or none. The settings:
${SETTINGS.map(({ key, label }) => `- ${key}: ${label}`).join('\n')}
- none: no setting of this list
Return JSON with setting.`;
const SETTING_SCHEMA = { type: 'object', properties: { setting: { type: 'string', enum: [...SETTINGS.map(({ key }) => key), 'none'] } }, required: ['setting'], additionalProperties: false };
async function pickSetting(provider, model, text) {
  const result = await provider.generate({ model, schema: SETTING_SCHEMA, numCtx: 8192, numPredict: 40, timeoutMs: 30_000, messages: [{ role: 'system', content: SETTING_PROMPT }, { role: 'user', content: JSON.stringify({ command: String(text).slice(0, 500) }) }] });
  try { const { setting } = JSON.parse(result.text); return SETTINGS.some(({ key }) => key === setting) ? setting : ''; } catch { return ''; }
}
export async function pickActions(provider, model, text) {
  const picked = await pickPlan(provider, model, text);
  if (!picked.includes('change_setting')) return picked;
  const key = await pickSetting(provider, model, text); return picked.map(name => name === 'change_setting' && key ? `change_setting:${key}` : name);
}
async function pickPlan(provider, model, text) {
  const result = await provider.generate({ model, schema: PLAN_SCHEMA, numCtx: 8192, numPredict: 80, timeoutMs: 30_000, messages: [{ role: 'system', content: PLAN_PROMPT }, { role: 'user', content: JSON.stringify({ command: String(text).slice(0, 500) }) }] });
  try { const { actions } = JSON.parse(result.text); return Array.isArray(actions) ? [...new Set(actions)].filter(name => Object.hasOwn(ACTIONS, name) || ['not_possible', 'unclear'].includes(name)).slice(0, 4) : []; } catch { return []; }
}

// What the model picked, as steps: code reads the targets again from your words, with the same questions as above.
export function fromModel(picked, said, ctx) {
  const actions = picked.map(name => name.split(':')[0]), wanted = picked.map(name => name.split(':')[1]).find(Boolean);
  const original = String(said || '').trim(), { text } = tidy(original), bare = text.replace(/[?.!]+$/, '').trim(), asking = ASKING.test(bare);
  const lookup = (names = LOOKS) => { const action = actions.find(name => names.includes(name)); return action ? steps([step(action, ['applications', 'profile', 'settings', 'fit_score', 'ats_score'].includes(action) ? action === 'settings' ? { keys: settingsAsked(bare, ctx) } : {} : { question: original.slice(0, 500) })]) : null; };
  const plainWordsOnly = !VERB_FIRST.test(bare), known = plainWordsOnly && reading(bare, ctx).companies.length > 0;
  // A few words without a verb ("Contoso interview") are searched for, as Ask always did.
  if (!actions.length) return asking || plainWordsOnly ? steps([step('email', { question: original.slice(0, 500) })]) : asks(NOT_SURE, [], { about: 'unclear' });
  // A question is only ever looked up.
  if (asking) return lookup() || steps([step('email', { question: original.slice(0, 500) })]);
  if (known && (actions[0] === 'unclear' || (actions[0] === 'not_possible' && bare.split(' ').length <= 3))) return steps([step('email', { question: original.slice(0, 500) })]);
  if (actions[0] === 'not_possible') return SEND_WORD.test(bare) && !/\b(?:to|with) (?:my|a|the) \w+$/.test(bare) ? asks(NOT_SURE, [], { about: 'unclear' }) : { kind: 'refused', text: 'InboxPilot cannot do that. It reads your mail, finds jobs, writes applications and sends the ones you confirm.', page: '' };
  if (actions[0] === 'unclear') return asks(NOT_SURE, [], { about: 'unclear' });
  const noSend = NO_SEND.test(` ${bare}`), plan = [], memory = {};
  for (const action of actions) {
    let found = null;
    // "Write it, but hold off sending" is about these letters, not about all sending.
    if (noSend && action === 'pause_sending' && plan.length) continue;
    if (kindOf(action) === 'look') { if (!plan.length || actions.length === 1 || ['scan', 'choose_account'].includes(plan.at(-1)?.action)) found = lookup([action]); else continue; }
    // New mail is fetched only when the words are about mail or news.
    else if (action === 'scan') found = /\b(?:e?mails?|gmails?|inbox(?:es)?|messages?|scan\w*|check\w*|refresh\w*|fetch\w*|sync\w*|updat\w*|load|reload|new|latest|news|anything|arriv\w*|come in|came in)\b/.test(bare) ? steps([step('scan')]) : asks(NOT_SURE, [], { about: 'unclear' });
    else if (action === 'choose_account') { if (plan.length && !/\b(?:accounts?|inbox(?:es)?|gmails?|mailbox(?:es)?)\b/.test(bare)) continue; found = accountPart(bare, ctx); }
    else if (action === 'find_jobs') { if (actions.includes('send_applications') || actions.includes('write_drafts')) continue; const args = jobArgs(reading(bare, ctx), ctx, original); found = args.kind ? args : steps([step('find_jobs', args.args)]); }
    else if (action === 'write_drafts') { if (actions.includes('send_applications') && !noSend) continue; found = writePart(bare, ctx, memory, original); }
    else if (action === 'send_applications') { if (noSend) continue; found = SEND_WORD.test(bare) ? sendPart(bare, ctx, memory, original) : asks(`Shall InboxPilot prepare applications? You see the list before anything is sent.`, [{ label: 'Prepare them', say: 'Apply to the jobs that fit my profile' }], { about: 'target' }); }
    else if (action === 'change_letter') found = letterPart(bare, ctx, original);
    else if (action === 'choose_resume') found = resumePart(bare, ctx, original);
    // The model names the setting, your words give the value, and you see the change before it is made.
    else if (action === 'change_setting') {
      // What Ask shows is not what may be sent, whichever of the two the model named.
      const meant = wanted === 'minFit' && SHOWING.test(bare) && !/\b(?:auto\w*|send\w*)\b/.test(bare) ? 'askMinFit' : wanted, setting = meant && ctx.state ? readSettings(bare, original, ctx, { only: [meant] }) : null;
      found = setting?.changes ? steps([step('change_setting', { changes: setting.changes, check: true })]) : setting?.ask ? asks(setting.ask.text, setting.ask.options, { about: 'setting' }) : setting?.say ? say(setting.say) : asks('Which setting should InboxPilot change, and to what? For example “set the initial lookback to 20 days”.', [], { about: 'setting' });
    }
    else if (action === 'mark_reviewed') found = readPart(bare, ctx, original);
    else if (action === 'open_page') found = pagePart(bare) || asks('Which page should InboxPilot open?', [], { about: 'which' });
    else if (action === 'add_calendar') found = calendarPart(bare, ctx, original);
    // Stopping is harmless, but a sentence without a word for it is not an order to stop.
    else if (kindOf(action) === 'stop') found = !/\b(?:stop|pause|cancel|halt|hold|don't|no more|withdraw|abort|end|quit|suspend|freeze|kill|block|call off|pull)\b/.test(bare) ? asks(NOT_SURE, [], { about: 'unclear' }) : action === 'pause_sending' ? steps([step('pause_sending')]) : action === 'cancel_application' ? cancelPart(bare, ctx, original) : ctx.running ? steps([step('stop_command')]) : say('Nothing is running.');
    if (!found) continue;
    if (found.kind !== 'steps') return found;
    plan.push(...found.steps);
  }
  return plan.length ? finish(plan, { noSend, text: bare, ctx }) : asks(NOT_SURE, [], { about: 'unclear' });
}

// Reads a command: code first, then the model. `ask(text)` calls the model and is left out when none is chosen.
// What the speech engine writes when words sound alike. "Pause sending" matters most: heard as "pa sending", it must
// still pause. Nothing here ever turns unclear words into a yes: "Sandall" for "send all" stays a question.
const ALIKE = [
  [/(^|[.?!] )([^.?!]+[.?!])(?: \2)+/gi, '$1$2'],
  [/\brol(?:l|ls)\b(?! (?:call|no|num|number|list|sheet)\b)/gi, word => /s$/i.test(word) ? 'roles' : 'role'],
  [/\buni[\s-]?e-?mail\b/gi, 'uni email'], [/\bfi[dt][\s-]?(\d{2,3})\b/gi, 'fit $1'], [/\blet its end\b/gi, 'let it send'],
  [/\bjobsuits?\b/gi, 'jobs suit'], [/\bsued (?=(?:me|my)\b)/gi, 'suit '], [/\b(all|the|my|new|these|those) males\b/gi, '$1 mails'], [/^((?:please )?mark\b.*\bas) red\b/i, '$1 read'], [/\b(best|top|first|last) too\b/gi, '$1 two'],
  [/^((?:(?:please|now|okay|ok|and|just)[,.]?|let me|(?:can|could|would) you|i (?:want|need) (?:you )?to) )*(?:pah?|paws?|pores?|pours?|pose|posh)[,.]? (?=(?:(?:on|all|any|the|my) )*(?:sending|applications?|e?mails?)\b)/i, '$1pause '],
  [/^((?:please|now|okay|ok|and|just)[,.]? )*right (?=(?:back|to|an?|the|me|my) )/i, '$1write '],
  // An address read aloud: "to someone at example.net", "to HR at somewhere else.example".
  [/\bto (?!(?:jobs?|roles?|openings?|positions?|internships?|recruiters?|companies|work|apply)\b)([\w.-]+) at ((?:[\w-]+ ){0,2})([\w-]+\.[a-z]{2,})\b/gi, (_, name, before, end) => `to ${name}@${before.trim().replace(/ /g, '-')}${before ? '-' : ''}${end}`],
  // A short pause is written as a full stop: "Write a letter to Contoso. With care."
  [/^(quick|quickly|well|so|right|now|alright)[.!] (?=\w)/i, '$1, '],
  [/[.!] (?=(?:please|okay|ok|but|not|nothing|nobody|none|with|without|before|after|making sure|except|only|and|then|if|because|so that)\b)/gi, ', '],
];
export function heardAs(text, companies = []) {
  const said = ALIKE.reduce((out, [pattern, meant]) => out.replace(pattern, meant), String(text));
  return said.replace(/^((?:yes|yeah|ok|okay|just|only|please)[,.]? )*send an? (?=(.+?) ones?\b)/i, (found, before, name) => companies.some(company => companyKey(company) === companyKey(name)) ? found.replace(/an? $/i, 'the ') : found);
}
export async function readCommand(words, ctx, ask = null) {
  const said = ctx.spoken ? heardAs(words, ctx.companies) : words;
  const found = understand(said, ctx);
  if (found.kind !== 'unknown') return { ...found, by: 'code' };
  let actions = [];
  if (ask) try { actions = await ask(tidy(said).text || String(said)); } catch { /* Without the model, a question is searched for and a command is asked about. */ }
  return { ...fromModel(actions, said, ctx), by: actions.length ? 'model' : 'code' };
}
export { minFitIn };
