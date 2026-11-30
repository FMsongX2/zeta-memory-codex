// Codex rules: the six pages every character has and the relationship stages they unlock.
// Loaded as a classic script (service worker, content scripts, side panel, options page) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  // Korean particles depend on whether the name ends in a final consonant: 유즈는, 하은은.
  function nameWithParticle(name, particleAfterVowel, particleAfterConsonant) {
    const lastSyllable = String(name).charCodeAt(String(name).length - 1) - 0xac00;
    const hasFinalConsonant = lastSyllable >= 0 && lastSyllable <= 11171 && lastSyllable % 28 !== 0;
    return name + (hasFinalConsonant ? particleAfterConsonant : particleAfterVowel);
  }

  // A page opens when the character reveals at least one verified memory of that kind.
  // buildQuestion is the template question used when there is no model suggestion.
  const CATEGORIES = [
    { id: 'past', label: '과거', hint: '어린 시절이나 예전에 있었던 일', buildQuestion: (name) => `${name}, 어릴 때 기억나는 일 있어?` },
    { id: 'likes', label: '좋아하는 것', hint: '취향, 즐겨 하는 것', buildQuestion: (name) => `${nameWithParticle(name, '는', '은')} 요즘 뭘 제일 좋아해?` },
    { id: 'dislikes', label: '싫어하는 것', hint: '싫어하거나 무서워하는 것', buildQuestion: (name) => `${nameWithParticle(name, '가', '이')} 제일 싫어하는 건 뭐야?` },
    { id: 'secret', label: '속마음', hint: '쉽게 꺼내지 않는 생각이나 비밀', buildQuestion: (name) => `${name}, 나한테만 말해줄 수 있는 비밀 있어?` },
    { id: 'bond', label: '관계', hint: '다른 인물이나 나와의 관계, 함께한 추억', buildQuestion: (name) => `${name}한테 나는 어떤 사람이야?` },
    { id: 'dream', label: '꿈', hint: '바라는 것, 앞으로 하고 싶은 것', buildQuestion: (name) => `${nameWithParticle(name, '는', '은')} 나중에 꼭 해보고 싶은 거 있어?` },
  ];
  const CATEGORY_IDS = CATEGORIES.map((category) => category.id);

  const RELATIONSHIP_STAGES = [
    { minOpenPages: 0, name: '첫 만남' },
    { minOpenPages: 2, name: '알아가는 중' },
    { minOpenPages: 4, name: '가까운 사이' },
    { minOpenPages: 6, name: '도감 완성' },
  ];

  function findCategory(categoryId) {
    return CATEGORIES.find((category) => category.id === categoryId);
  }

  function stageForOpenPageCount(openPageCount) {
    let reached = RELATIONSHIP_STAGES[0];
    for (const stage of RELATIONSHIP_STAGES) if (openPageCount >= stage.minOpenPages) reached = stage;
    return reached;
  }

  function nextStageAfter(openPageCount) {
    return RELATIONSHIP_STAGES.find((stage) => stage.minOpenPages > openPageCount) || null;
  }

  // character: { name, fragments }. A relation edge to anyone also opens "관계",
  // because knowing who someone is to you is exactly what that page is about.
  function listOpenCategories(character, relations) {
    const open = new Set((character.fragments || []).map((fragment) => fragment.category));
    const hasRelation = (relations || []).some((relation) => relation.from === character.name || relation.to === character.name);
    if (hasRelation) open.add('bond');
    return CATEGORY_IDS.filter((id) => open.has(id));
  }

  function listLockedCategories(character, relations) {
    const open = new Set(listOpenCategories(character, relations));
    return CATEGORY_IDS.filter((id) => !open.has(id));
  }

  const api = {
    CATEGORIES,
    CATEGORY_IDS,
    RELATIONSHIP_STAGES,
    nameWithParticle,
    findCategory,
    stageForOpenPageCount,
    nextStageAfter,
    listOpenCategories,
    listLockedCategories,
  };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.codexRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
