// Chooses the three suggested questions: the notice over the chat and the top of the side panel.
// One card per follow-up type, after Hu et al. (CSCW 2024):
//   concept  "방금 나온 이야기": an open thread (aimed at its trigger) or a fact just revealed
//   related  "관련 인물": a neighbour in the graph, another character or the player
//   general  "잠긴 칸": a broad question for a page that is still locked
// Loaded as a classic script (service worker, side panel) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');
  const evidenceCheck = (root.ZetaCodex && root.ZetaCodex.evidenceCheck) || require('./evidenceCheck.js');
  const knowledgeGraph = (root.ZetaCodex && root.ZetaCodex.knowledgeGraph) || require('./knowledgeGraph.js');
  const { resolveCharacterName } = (root.ZetaCodex && root.ZetaCodex.characterNames) || require('./characterNames.js');

  const CARD_COUNT = 3;
  const MAX_QUESTION_LENGTH = 80;
  const KINDS_IN_CARD_ORDER = ['concept', 'related', 'general'];
  const KIND_LABELS = { concept: '방금 나온 이야기', related: '관련 인물', general: '잠긴 칸' };
  const KIND_OF_TARGET = { thread: 'concept', fact: 'concept', relation: 'related', category: 'general' };
  // Inside a kind, and when a kind has no candidate and its card goes to another target,
  // open threads come first so the question aims at a trigger.
  const TARGET_PRIORITY = { thread: 0, category: 1, relation: 2, fact: 3 };

  const trimText = (value) => String(value == null ? '' : value).trim();
  const shortenText = (text, maxLength) => (text.length > maxLength ? text.slice(0, maxLength - 1) + '…' : text);

  function targetKey(target) {
    if (target.type === 'thread') return `thread:${target.thread}`;
    if (target.type === 'fact') return `fact:${target.character}`;
    if (target.type === 'category') return `category:${target.character}:${target.category}`;
    return `relation:${[target.character, target.other].sort().join(':')}`;
  }

  function findRelationBetween(graph, a, b) {
    return knowledgeGraph.listRelationsOf(graph, a, b)[0] || null;
  }

  function findNewestFragment(graph, characterNames) {
    let newest = null;
    for (const name of characterNames) {
      for (const fragment of (graph.characters[name] || { fragments: [] }).fragments) {
        if (!newest || (fragment.at || 0) >= (newest.at || 0)) newest = fragment;
      }
    }
    return newest;
  }

  function lockedCategoriesOf(graph, name) {
    return codexRules.listLockedCategories(graph.characters[name] || { name, fragments: [] }, graph.relations);
  }

  // The one line under each card telling the player which node the question aims at.
  function describeTarget(target, graph) {
    if (target.type === 'thread') {
      const thread = graph.threads.find((item) => item.id === target.thread);
      return thread.trigger ? `떡밥 · ${thread.title} → ${thread.trigger}` : `떡밥 · ${thread.title}`;
    }
    if (target.type === 'fact') return `${target.character} · ${shortenText(target.fact, 40)}`;
    if (target.type === 'category') return `${target.character} · ${codexRules.findCategory(target.category).label} 칸이 아직 잠김`;
    const relation = findRelationBetween(graph, target.character, target.other);
    return relation ? `${target.character}–${target.other} · ${relation.label}` : `${target.character}–${target.other} 관계를 아직 모름`;
  }

  // A model suggestion is kept only when its target exists: the thread is open, the fact is
  // stored, the page is still locked, the other person is in the graph. Returns null otherwise.
  function validateModelSuggestion(suggestion, graph, characterNames, userName) {
    if (!suggestion || typeof suggestion !== 'object' || !suggestion.target) return null;
    const target = suggestion.target;
    const character = resolveCharacterName(target.character, characterNames, userName);
    // With several characters in the room a question naming nobody could be for anyone, so it
    // calls its target by name the way the player would ("유리, 무슨 회의 중이었어?").
    const modelText = trimText(suggestion.text);
    const text = characterNames.length > 1 && modelText && !modelText.includes(character) ? `${character}, ${modelText}` : modelText;
    if (text.length < 4 || text.length > MAX_QUESTION_LENGTH || !characterNames.includes(character)) return null;

    if (target.type === 'thread') {
      // A thread opened in this same reply has no id the model could know: it may send the
      // title, or a placeholder when the character has only one open thread.
      const openThreads = graph.threads.filter((thread) => thread.status === 'open');
      const ownOpenThreads = openThreads.filter((thread) => thread.character === character);
      const named = openThreads.find((thread) => thread.id === trimText(target.thread) || thread.title === trimText(target.thread));
      const thread = named || (ownOpenThreads.length === 1 ? ownOpenThreads[0] : null);
      return thread ? { text, target: { type: 'thread', character: thread.character, thread: thread.id } } : null;
    }
    if (target.type === 'fact') {
      // The named fact if it is stored, otherwise the character's newest one.
      const fragments = (graph.characters[character] || { fragments: [] }).fragments;
      const wanted = evidenceCheck.normalizeForComparison(target.fact);
      const matchesWanted = (fragment) => {
        const known = evidenceCheck.normalizeForComparison(fragment.fact);
        return known.includes(wanted) || wanted.includes(known);
      };
      const fragment = (wanted && fragments.find(matchesWanted)) || findNewestFragment(graph, [character]);
      return fragment ? { text, target: { type: 'fact', character, fact: fragment.fact } } : null;
    }
    if (target.type === 'category') {
      const category = trimText(target.category);
      return lockedCategoriesOf(graph, character).includes(category) ? { text, target: { type: 'category', character, category } } : null;
    }
    if (target.type === 'relation') {
      const other = resolveCharacterName(target.other, characterNames, userName);
      const isKnownPerson = characterNames.includes(other) || (userName && other === userName);
      return other !== character && isKnownPerson ? { text, target: { type: 'relation', character, other } } : null;
    }
    return null;
  }

  // Quoting the line that raised the thread tells the character which story is meant;
  // in the test room a bare "아까 그 얘기" was taken as the latest topic instead.
  function buildThreadFollowUpQuestion(thread) {
    return `${thread.character}, 아까 "${shortenText(thread.foreshadow, 24)}"라고 했잖아. 그 얘기 조금만 더 들려줄 수 있어?`;
  }

  // Characters in the conversation right now first (focusNames, e.g. the speakers of the last
  // reply), the rest in name order. With many characters this keeps the related and locked
  // cards about the people on screen rather than whoever sorts first.
  function orderByFocus(characterNames, focusNames) {
    const focused = (focusNames || []).filter((name) => characterNames.includes(name));
    const others = characterNames.filter((name) => !focused.includes(name)).sort();
    return [...new Set([...focused, ...others])];
  }

  // Questions that work without a model, for every kind.
  function buildTemplateSuggestions(graph, characterNames, userName, focusNames) {
    const suggestions = [];
    const add = (text, target) => suggestions.push({ text, target });
    const withParticle = codexRules.nameWithParticle;

    // concept: open threads, newest first, then the newest fact
    for (const thread of [...graph.threads].reverse()) {
      if (thread.status !== 'open' || !characterNames.includes(thread.character)) continue;
      add(buildThreadFollowUpQuestion(thread), { type: 'thread', character: thread.character, thread: thread.id });
    }
    const newest = findNewestFragment(graph, characterNames);
    if (newest) add(`${newest.character}, 방금 한 얘기 조금 더 자세히 들려줄래?`, { type: 'fact', character: newest.character, fact: newest.fact });

    // related: unknown links first (between characters, then with the player), then known ones.
    // Each pair once, characters in focus order: [character, other character], then [character, player].
    const ordered = orderByFocus(characterNames, focusNames);
    const pairs = [];
    ordered.forEach((name, index) => ordered.slice(index + 1).forEach((otherName) => pairs.push([name, otherName])));
    if (userName) for (const name of ordered) pairs.push([name, userName]);
    const unknownPairs = pairs.filter(([name, otherName]) => !findRelationBetween(graph, name, otherName));
    const knownPairs = pairs.filter(([name, otherName]) => findRelationBetween(graph, name, otherName));
    for (const [name, otherName] of unknownPairs) {
      const question = otherName === userName ? `${name}, 나는 너한테 어떤 사람이야?` : `${withParticle(name, '는', '은')} ${withParticle(otherName, '랑', '이랑')} 어떤 사이야?`;
      add(question, { type: 'relation', character: name, other: otherName });
    }
    for (const [name, otherName] of knownPairs) {
      const question = otherName === userName ? `${name}, 요즘 나랑 지내는 거 어때?` : `${name}, 요즘 ${withParticle(otherName, '랑', '이랑')} 지내는 거 어때?`;
      add(question, { type: 'relation', character: name, other: otherName });
    }

    // general: each character's next locked page, taking turns: characters in focus first,
    // then those with fewer open pages.
    const focused = new Set((focusNames || []).filter((name) => characterNames.includes(name)));
    const lockedByCharacter = ordered
      .map((name) => ({ name, locked: lockedCategoriesOf(graph, name) }))
      .sort((a, b) => Number(focused.has(b.name)) - Number(focused.has(a.name)) || b.locked.length - a.locked.length);
    for (let round = 0; round < codexRules.CATEGORY_IDS.length; round++) {
      for (const { name, locked } of lockedByCharacter) {
        if (!locked[round]) continue;
        add(codexRules.findCategory(locked[round]).buildQuestion(name), { type: 'category', character: name, category: locked[round] });
      }
    }
    return suggestions;
  }

  // "쿠레아는 요즘 뭘 제일 좋아해?" and "쿠레아는 요즘 뭘 좋아해" ask the same thing.
  function isRepeatOfPlayerLine(question, playerLines) {
    const compact = (text) => evidenceCheck.normalizeForComparison(text).replace(/[\s.,!?~…]/g, '');
    const asked = compact(question);
    return (playerLines || []).some((line) => {
      const previous = compact(line);
      return previous && (previous.includes(asked) || asked.includes(previous));
    });
  }

  // modelSuggestions: what the LLM proposed (may be empty). playerLines: what the player just
  // said. focusNames: characters in the conversation right now (the last reply's speakers).
  // Returns up to three cards, one per kind where possible, in card order.
  function chooseSuggestions(graph, characterNames, userName, modelSuggestions, playerLines, focusNames) {
    knowledgeGraph.fillMissingGraphFields(graph);
    // The repeat check reads the model's own words, before the name is put in front.
    const fromModel = (modelSuggestions || [])
      .filter((suggestion) => !(suggestion && isRepeatOfPlayerLine(trimText(suggestion.text), playerLines)))
      .map((suggestion) => validateModelSuggestion(suggestion, graph, characterNames, userName))
      .filter(Boolean)
      .map((suggestion) => ({ ...suggestion, source: 'llm' }));
    const fromTemplates = buildTemplateSuggestions(graph, characterNames, userName, focusNames).map((suggestion) => ({ ...suggestion, source: 'template' }));
    const ranked = [...fromModel, ...fromTemplates]
      .map((suggestion, order) => ({ suggestion, order }))
      .sort((a, b) => TARGET_PRIORITY[a.suggestion.target.type] - TARGET_PRIORITY[b.suggestion.target.type] || a.order - b.order)
      .map(({ suggestion }) => suggestion);

    const cards = [];
    const usedKeys = new Set();
    const tryTake = (suggestion) => {
      const key = targetKey(suggestion.target);
      if (usedKeys.has(key) || usedKeys.has(suggestion.text)) return false;
      usedKeys.add(key);
      usedKeys.add(suggestion.text);
      const kind = KIND_OF_TARGET[suggestion.target.type];
      cards.push({ ...suggestion, key, kind, kindLabel: KIND_LABELS[kind], reason: describeTarget(suggestion.target, graph) });
      return true;
    };
    for (const kind of KINDS_IN_CARD_ORDER) ranked.find((suggestion) => KIND_OF_TARGET[suggestion.target.type] === kind && tryTake(suggestion));
    for (const suggestion of ranked) {
      if (cards.length >= CARD_COUNT) break;
      tryTake(suggestion);
    }
    cards.sort((a, b) => KINDS_IN_CARD_ORDER.indexOf(a.kind) - KINDS_IN_CARD_ORDER.indexOf(b.kind));
    return cards.slice(0, CARD_COUNT);
  }

  const api = { validateModelSuggestion, buildThreadFollowUpQuestion, buildTemplateSuggestions, chooseSuggestions };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.questionSuggestions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
