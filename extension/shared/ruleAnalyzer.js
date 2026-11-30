// Analyses one reply without a model: keyword rules find memory fragments and
// holding-back sentences ("나중에 말해줄게") that become threads. Needs no key and sends
// nothing out of the browser. Returns the same shape as llmAnalyzer, so the service worker
// can use either one.
// Loaded as a classic script (service worker) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');
  const knowledgeGraph = (root.ZetaCodex && root.ZetaCodex.knowledgeGraph) || require('./knowledgeGraph.js');

  const MAX_FRAGMENTS_PER_REPLY = 2;
  const MAX_THREADS_PER_REPLY = 1;
  const MIN_SENTENCE_LENGTH = 6;

  // Checked in this order; a sentence gets the first category whose keyword it contains.
  const CATEGORY_KEYWORDS = [
    ['secret', ['비밀', '사실은', '사실 나', '아무한테도', '솔직히', '털어놓', '말 못', '숨기']],
    ['dream', ['꿈', '언젠가', '나중에', '하고 싶', '되고 싶', '가보고 싶', '소원', '바라는']],
    ['dislikes', ['싫어', '싫은', '질색', '무서워', '무서운', '못 참', '짜증', '안 좋아']],
    ['likes', ['좋아해', '좋아하', '제일 좋', '최고야', '즐겨', '맛있', '빠져 있']],
    ['past', ['어릴 때', '어렸을', '초등학교', '중학교', '고등학교', '예전에', '옛날', '시절', '처음 만났', '했었', '였었', '기억나']],
    ['bond', ['우리 사이', '가족', '소중', '고마워', '믿어', '함께', '곁에', '지켜줄', '약속']],
  ];

  // A character holding something back: the story exists but is not told yet, so such a
  // sentence opens a thread instead of a page ("그건 비밀이야" reveals no secret).
  const HOLDING_BACK_PATTERNS = [
    /(나중에|언젠가|다음에|때가 되면)\s*(다\s*)?(말해|얘기해|이야기해|알려)\s*줄게/,
    /비밀이야|비밀이거든|비밀인데/,
    /아직은?\s*(말\s*못|말할\s*수\s*없|못\s*말)/,
    /말\s*못\s*해|말하기\s*싫어|묻지\s*마/,
    /(언젠가|곧)\s*알게\s*될/,
    /모르는\s*게\s*나아/,
  ];

  const isQuestion = (sentence) => /[?？]$/.test(sentence);
  const shortenText = (text, maxLength) => (text.length > maxLength ? text.slice(0, maxLength - 1) + '…' : text);

  // Spoken sentences without *action* parts. Each is a contiguous piece of the original
  // text, so it can serve as its own evidence quote.
  function splitSpokenSentences(text) {
    const sentences = [];
    for (const spokenPart of String(text || '').split(/\*[^*]*\*/)) {
      for (const piece of spokenPart.split(/(?<=[.!?…~])\s+|\n+/)) {
        const sentence = piece.replace(/^["“”'‘’\s-]+|["“”'‘’\s]+$/g, '').trim();
        if (sentence.length >= MIN_SENTENCE_LENGTH) sentences.push(sentence);
      }
    }
    return sentences;
  }

  // "들켰잖아", "했잖아": a past-tense syllable (final ㅆ) before 잖아 recalls a memory both sides share.
  function recallsSharedPast(sentence) {
    for (let index = sentence.indexOf('잖아'); index > 0; index = sentence.indexOf('잖아', index + 1)) {
      const syllable = sentence.charCodeAt(index - 1) - 0xac00;
      if (syllable >= 0 && syllable <= 11171 && syllable % 28 === 20) return true;
    }
    return false;
  }

  function isHoldingBackSentence(sentence) {
    return HOLDING_BACK_PATTERNS.some((pattern) => pattern.test(sentence));
  }

  function categorizeSentence(sentence) {
    for (const [category, keywords] of CATEGORY_KEYWORDS) {
      if (keywords.some((keyword) => sentence.includes(keyword))) return category;
    }
    return recallsSharedPast(sentence) ? 'past' : null;
  }

  // Questions ask instead of reveal, and a sentence naming another character is usually
  // about that character (except for "관계", which is about both).
  function isAboutSpeaker(sentence, category, otherNames) {
    if (isQuestion(sentence)) return false;
    return category === 'bond' || !otherNames.some((name) => sentence.includes(name));
  }

  // The sentence the character said is both the fact and the evidence. Pages that are still
  // locked come first so every reply moves the codex forward.
  function findFragmentsByKeywords(reply, characterNames, graph) {
    const candidates = [];
    for (const content of reply.contents) {
      if (!characterNames.includes(content.speaker)) continue;
      const known = (graph && graph.characters[content.speaker]) || { fragments: [] };
      const openCategories = new Set(codexRules.listOpenCategories(known));
      const otherNames = characterNames.filter((name) => name !== content.speaker);
      for (const sentence of splitSpokenSentences(content.text)) {
        if (isHoldingBackSentence(sentence)) continue;
        const category = categorizeSentence(sentence);
        if (!category || !isAboutSpeaker(sentence, category, otherNames)) continue;
        const fragment = { character: content.speaker, category, fact: shortenText(sentence, 80), evidence: sentence };
        if (knowledgeGraph.isKnownFragment(fragment, known.fragments)) continue;
        candidates.push({ fragment, opensNewPage: !openCategories.has(category) });
      }
    }
    candidates.sort((a, b) => Number(b.opensNewPage) - Number(a.opensNewPage));
    const picked = [];
    const usedPages = new Set();
    for (const { fragment } of candidates) {
      const pageKey = `${fragment.character}:${fragment.category}`;
      if (usedPages.has(pageKey)) continue;
      usedPages.add(pageKey);
      picked.push(fragment);
      if (picked.length === MAX_FRAGMENTS_PER_REPLY) break;
    }
    return picked;
  }

  // The holding-back sentence is the thread's title and its foreshadow. Rules see that
  // something is held back, not what would unlock it, so there is no trigger.
  function findThreadsByKeywords(reply, characterNames) {
    const threads = [];
    for (const content of reply.contents) {
      if (!characterNames.includes(content.speaker)) continue;
      for (const sentence of splitSpokenSentences(content.text)) {
        if (!isHoldingBackSentence(sentence) || isQuestion(sentence)) continue;
        threads.push({ character: content.speaker, title: shortenText(sentence, 40), foreshadow: sentence, trigger: '' });
        if (threads.length === MAX_THREADS_PER_REPLY) return threads;
      }
    }
    return threads;
  }

  // input: { reply, characterNames, graph }. Rules cannot tell relations or when a thread is
  // resolved, and leave the questions to the templates.
  async function analyzeReply({ reply, characterNames, graph }) {
    return {
      facts: findFragmentsByKeywords(reply, characterNames, graph),
      relations: [],
      threads: findThreadsByKeywords(reply, characterNames),
      resolved: [],
      suggestions: [],
    };
  }

  const api = { splitSpokenSentences, isHoldingBackSentence, categorizeSentence, findFragmentsByKeywords, findThreadsByKeywords, analyzeReply };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.ruleAnalyzer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
