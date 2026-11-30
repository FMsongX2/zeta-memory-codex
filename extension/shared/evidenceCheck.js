// Checks every candidate (memory fragment, relation, thread, thread payoff) against the
// original reply text before it may enter the graph.
// Why: a model can write plausible memories the character never said. Requiring a quote
// that is literally in the reply, and checking it in code, keeps the codex a record of
// what the character actually told the player.
// Loaded as a classic script (service worker, content scripts, side panel) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');
  const zetaApi = (root.ZetaCodex && root.ZetaCodex.zetaApi) || require('./zetaApi.js');

  const MAX_FACT_LENGTH = 80;
  const MIN_QUOTE_LENGTH = 4;
  const MAX_RELATION_LABEL_LENGTH = 20;
  const MAX_THREAD_TITLE_LENGTH = 40;
  const MAX_THREAD_TRIGGER_LENGTH = 60;

  const trimText = (value) => String(value == null ? '' : value).trim();

  // Roleplay markup (*action*, quotes) and spacing differ between the reply and a quote the
  // model copied, so both sides are compared without them.
  function normalizeForComparison(text) {
    return String(text || '')
      .replace(/[*"“”‘’'`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // The reply line containing the quote, said by one of `speakers` or by the narrator.
  function findLineContainingQuote(reply, speakers, quote) {
    const normalizedQuote = normalizeForComparison(quote);
    if (normalizedQuote.length < MIN_QUOTE_LENGTH) return null;
    const isAllowedSpeaker = (content) => speakers.includes(content.speaker) || zetaApi.isNarratorLine(content);
    return reply.contents.find((content) => isAllowedSpeaker(content) && normalizeForComparison(content.text).includes(normalizedQuote)) || null;
  }

  // candidate: { character, speaker?, category, fact, evidence }. `character` is who the
  // memory is about and `speaker` who said it. A line about someone else must name them
  // ("쿠레아는 피 냄새도 좋아해"), so a memory cannot drift to whoever happened to speak.
  function checkFragment(candidate, reply, characterNames) {
    if (!candidate || typeof candidate !== 'object') return { isValid: false, reason: 'not an object' };
    const character = trimText(candidate.character);
    let speaker = trimText(candidate.speaker || character);
    const category = trimText(candidate.category);
    const fact = trimText(candidate.fact);
    const evidence = normalizeForComparison(candidate.evidence);
    if (!characterNames.includes(character)) return { isValid: false, reason: `unknown character: ${character}` };
    if (!characterNames.includes(speaker)) return { isValid: false, reason: `unknown speaker: ${speaker}` };
    if (!codexRules.CATEGORY_IDS.includes(category)) return { isValid: false, reason: `unknown category: ${category}` };
    if (!fact || fact.length > MAX_FACT_LENGTH) return { isValid: false, reason: 'fact empty or too long' };
    if (evidence.length < MIN_QUOTE_LENGTH) return { isValid: false, reason: 'evidence too short' };
    let sourceLine = findLineContainingQuote(reply, [speaker], evidence);
    // Models sometimes name the wrong speaker for a line the character said herself.
    if (!sourceLine && speaker !== character) {
      sourceLine = findLineContainingQuote(reply, [character], evidence);
      if (sourceLine) speaker = character;
    }
    if (!sourceLine) return { isValid: false, reason: 'evidence not found in the reply' };
    if (speaker !== character && !sourceLine.text.includes(character)) return { isValid: false, reason: `the line does not mention ${character}` };
    const fragment = { character, category, fact, evidence };
    if (speaker !== character) fragment.speaker = speaker;
    return { isValid: true, fragment };
  }

  // A relation joins two different people (at least one a character) and is quoted from
  // a line by one of them or by the narrator.
  function checkRelation(candidate, reply, characterNames, userName) {
    if (!candidate || typeof candidate !== 'object') return { isValid: false, reason: 'not an object' };
    const from = trimText(candidate.from);
    const to = trimText(candidate.to);
    const label = trimText(candidate.label);
    const people = userName ? [...characterNames, userName] : characterNames;
    if (!people.includes(from) || !people.includes(to)) return { isValid: false, reason: `unknown person: ${from} / ${to}` };
    if (from === to) return { isValid: false, reason: 'relation to oneself' };
    if (!characterNames.includes(from) && !characterNames.includes(to)) return { isValid: false, reason: 'no character in the relation' };
    if (!label || label.length > MAX_RELATION_LABEL_LENGTH) return { isValid: false, reason: 'label empty or too long' };
    if (!findLineContainingQuote(reply, [from, to], candidate.evidence)) return { isValid: false, reason: 'evidence not found in the reply' };
    return { isValid: true, relation: { from, to, label, evidence: normalizeForComparison(candidate.evidence) } };
  }

  // The foreshadow is a quote and is checked. The trigger is the model's guess at what would
  // make the character tell the story, so it is only kept short and shown as a guess.
  function checkThread(candidate, reply, characterNames) {
    if (!candidate || typeof candidate !== 'object') return { isValid: false, reason: 'not an object' };
    const character = trimText(candidate.character);
    const title = trimText(candidate.title);
    const trigger = trimText(candidate.trigger);
    if (!characterNames.includes(character)) return { isValid: false, reason: `unknown character: ${character}` };
    if (!title || title.length > MAX_THREAD_TITLE_LENGTH) return { isValid: false, reason: 'title empty or too long' };
    if (trigger.length > MAX_THREAD_TRIGGER_LENGTH) return { isValid: false, reason: 'trigger too long' };
    if (!findLineContainingQuote(reply, [character], candidate.foreshadow)) return { isValid: false, reason: 'foreshadow not found in the reply' };
    return { isValid: true, thread: { character, title, foreshadow: normalizeForComparison(candidate.foreshadow), trigger } };
  }

  // A payoff names an open thread and carries the memory that resolves it. The memory keeps
  // its own subject: "I walked to the park and 유즈 came" pays off 유즈's thread but is
  // 쿠레아's past.
  function checkThreadPayoff(candidate, reply, characterNames, threads) {
    if (!candidate || typeof candidate !== 'object') return { isValid: false, reason: 'not an object' };
    const threadId = trimText(candidate.thread);
    const thread = threads.find((item) => item.id === threadId && item.status === 'open');
    if (!thread) return { isValid: false, reason: `no open thread: ${threadId}` };
    const check = checkFragment({ ...candidate, character: candidate.character || thread.character }, reply, characterNames);
    if (!check.isValid) return check;
    return { isValid: true, thread, fragment: check.fragment };
  }

  const api = { normalizeForComparison, findLineContainingQuote, checkFragment, checkRelation, checkThread, checkThreadPayoff };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.evidenceCheck = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
