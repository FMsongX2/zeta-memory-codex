// Codex rules shared by the service worker, the page UI and the Node tests.
// Loaded as a classic script (content scripts, importScripts) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  // Picks the Korean particle that fits the last syllable of a name: 유즈는, 하은은.
  function josa(name, withoutFinal, withFinal) {
    const code = String(name).charCodeAt(String(name).length - 1) - 0xac00;
    const hasFinal = code >= 0 && code <= 11171 && code % 28 !== 0;
    return name + (hasFinal ? withFinal : withoutFinal);
  }

  // The six pages every character has in the codex. A page unlocks when the
  // character reveals at least one verified memory of that kind.
  const CATEGORIES = [
    { id: 'past', label: '과거', hint: '어린 시절이나 예전에 있었던 일', ask: (n) => `${n}, 어릴 때 기억나는 일 있어?` },
    { id: 'likes', label: '좋아하는 것', hint: '취향, 즐겨 하는 것', ask: (n) => `${josa(n, '는', '은')} 요즘 뭘 제일 좋아해?` },
    { id: 'dislikes', label: '싫어하는 것', hint: '싫어하거나 무서워하는 것', ask: (n) => `${josa(n, '가', '이')} 제일 싫어하는 건 뭐야?` },
    { id: 'secret', label: '속마음', hint: '쉽게 꺼내지 않는 생각이나 비밀', ask: (n) => `${n}, 나한테만 말해줄 수 있는 비밀 있어?` },
    { id: 'bond', label: '관계', hint: '다른 인물이나 나와의 관계, 함께한 추억', ask: (n) => `${n}한테 나는 어떤 사람이야?` },
    { id: 'dream', label: '꿈', hint: '바라는 것, 앞으로 하고 싶은 것', ask: (n) => `${josa(n, '는', '은')} 나중에 꼭 해보고 싶은 거 있어?` },
  ];
  const CATEGORY_IDS = CATEGORIES.map((c) => c.id);

  // Relationship roadmap: a stage is reached by the number of unlocked pages.
  const STAGES = [
    { min: 0, name: '첫 만남' },
    { min: 2, name: '알아가는 중' },
    { min: 4, name: '가까운 사이' },
    { min: 6, name: '도감 완성' },
  ];

  const NARRATOR_POSITIONS = new Set(['NARRATOR']);
  const MAX_FACT_LENGTH = 80;
  const MIN_EVIDENCE_LENGTH = 4;
  const MAX_SEEN_IDS = 500;

  // Strips roleplay markup so model-quoted evidence can be compared with the reply.
  function normalize(text) {
    return String(text || '')
      .replace(/[*"“”‘’'`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stageOf(unlockedCount) {
    let stage = STAGES[0];
    for (const s of STAGES) if (unlockedCount >= s.min) stage = s;
    return stage;
  }

  function nextStage(unlockedCount) {
    return STAGES.find((s) => s.min > unlockedCount) || null;
  }

  // Pages a character has opened. A relation edge to anyone also opens "관계".
  function unlockedCategories(character, relations) {
    const set = new Set((character.fragments || []).map((f) => f.category));
    if ((relations || []).some((r) => r.from === character.name || r.to === character.name)) set.add('bond');
    return CATEGORY_IDS.filter((id) => set.has(id));
  }

  // The reply line that contains the quote, said by one of `speakers` or by the narrator.
  // Facts, relations and threads all go through this, so nothing is stored unless the
  // reply really says it.
  function findEvidence(reply, speakers, evidence) {
    const quote = normalize(evidence);
    if (quote.length < MIN_EVIDENCE_LENGTH) return null;
    return (
      reply.contents.find((c) => (speakers.includes(c.speaker) || NARRATOR_POSITIONS.has(c.position)) && normalize(c.text).includes(quote)) || null
    );
  }

  // A fragment is kept only if the reply really says it: the quoted evidence must
  // appear in what the speaker (or the narrator) said in this reply. This stops the
  // model from filling the codex with plausible but invented memories.
  // `character` is who the fact is about, `speaker` who said it (defaults to the same).
  // When someone talks about another character ("쿠레아는 피 냄새도 좋아해"), that
  // line must name the character, so a fact cannot drift to whoever happened to speak.
  function verifyFragment(fragment, reply, characterNames) {
    if (!fragment || typeof fragment !== 'object') return { ok: false, reason: 'not an object' };
    const character = String(fragment.character || '').trim();
    let speaker = String(fragment.speaker || character).trim();
    const category = String(fragment.category || '').trim();
    const fact = String(fragment.fact || '').trim();
    const evidence = normalize(fragment.evidence);
    if (!characterNames.includes(character)) return { ok: false, reason: `unknown character: ${character}` };
    if (!characterNames.includes(speaker)) return { ok: false, reason: `unknown speaker: ${speaker}` };
    if (!CATEGORY_IDS.includes(category)) return { ok: false, reason: `unknown category: ${category}` };
    if (!fact || fact.length > MAX_FACT_LENGTH) return { ok: false, reason: 'fact empty or too long' };
    if (evidence.length < MIN_EVIDENCE_LENGTH) return { ok: false, reason: 'evidence too short' };
    let source = findEvidence(reply, [speaker], evidence);
    // A model sometimes names the wrong speaker for a line the character said herself.
    if (!source && speaker !== character && (source = findEvidence(reply, [character], evidence))) speaker = character;
    if (!source) return { ok: false, reason: 'evidence not found in the reply' };
    if (speaker !== character && !source.text.includes(character)) return { ok: false, reason: `the line does not mention ${character}` };
    const verified = { character, category, fact, evidence };
    if (speaker !== character) verified.speaker = speaker;
    return { ok: true, fragment: verified };
  }

  function isDuplicate(fragment, existing) {
    const fact = normalize(fragment.fact);
    const evidence = normalize(fragment.evidence);
    return existing.some((f) => {
      const other = normalize(f.fact);
      return normalize(f.evidence) === evidence || other === fact || other.includes(fact) || fact.includes(other);
    });
  }

  // Adds verified fragments to a codex entry and reports which pages they unlocked.
  // The entry is mutated and returned so the caller can store it as is.
  function mergeFragments(entry, fragments, meta) {
    const added = [];
    const unlocked = [];
    for (const frag of fragments) {
      const character = entry.characters[frag.character] || (entry.characters[frag.character] = { name: frag.character, fragments: [] });
      if (isDuplicate(frag, character.fragments)) continue;
      const wasUnlocked = character.fragments.some((f) => f.category === frag.category);
      const stored = { ...frag, roomId: meta.roomId, messageId: meta.messageId, at: meta.at };
      character.fragments.push(stored);
      added.push(stored);
      if (!wasUnlocked) unlocked.push({ character: frag.character, category: frag.category });
    }
    return { entry, added, unlocked };
  }

  // The stored knowledge graph of one plot. Facts live under characters (one node per
  // fact, grouped into the six pages), relations are labelled character/player edges,
  // threads are hints a character dropped but has not explained yet.
  function emptyEntry(plotId, plotName) {
    return { plotId, plotName: plotName || '', characters: {}, relations: [], threads: [], suggestions: [], seen: [] };
  }

  // Codices saved by version 0.1 have no graph fields yet.
  function upgradeEntry(entry) {
    return Object.assign(entry, {
      relations: entry.relations || [],
      threads: entry.threads || [],
      suggestions: entry.suggestions || [],
      seen: entry.seen || [],
    });
  }

  function markSeen(entry, messageId) {
    if (!messageId) return false;
    if (entry.seen.includes(messageId)) return true;
    entry.seen.push(messageId);
    if (entry.seen.length > MAX_SEEN_IDS) entry.seen.splice(0, entry.seen.length - MAX_SEEN_IDS);
    return false;
  }

  // Zeta returns one reply as several speaker-tagged contents; the narrator and the
  // player's own persona are not codex characters.
  function replyCharacters(reply, knownNames, userName) {
    const names = new Set(knownNames || []);
    for (const c of reply.contents) {
      if (!c.speaker || NARRATOR_POSITIONS.has(c.position) || c.speaker === userName) continue;
      names.add(c.speaker);
    }
    names.delete(userName);
    return [...names];
  }

  const api = {
    josa,
    CATEGORIES,
    CATEGORY_IDS,
    STAGES,
    normalize,
    stageOf,
    nextStage,
    unlockedCategories,
    findEvidence,
    verifyFragment,
    isDuplicate,
    mergeFragments,
    emptyEntry,
    upgradeEntry,
    markSeen,
    replyCharacters,
  };
  root.ZMC = Object.assign(root.ZMC || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
