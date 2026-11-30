// The stored knowledge graph of one plot and how one analysed reply is added to it.
//   characters  { name: { name, imageUrl, fragments: [memory fragment] } }  facts, grouped into pages
//   relations   [{ from, to, label, evidence }]                              labelled edges between people
//   threads     [{ id, character, title, foreshadow, trigger, payoff?, status }]  story hooks
//   suggestions the questions chosen after the last analysis
//   seen        ids of replies already analysed
//   playerName  the persona name relations with the player were last written with
// Loaded as a classic script (service worker, content scripts, side panel) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');
  const evidenceCheck = (root.ZetaCodex && root.ZetaCodex.evidenceCheck) || require('./evidenceCheck.js');
  const { resolveCharacterName } = (root.ZetaCodex && root.ZetaCodex.characterNames) || require('./characterNames.js');

  // Enough to skip every reply Zeta shows on screen; older ids are dropped.
  const MAX_REMEMBERED_REPLY_IDS = 500;
  const normalize = evidenceCheck.normalizeForComparison;

  function createEmptyGraph(plotId, plotName) {
    return { plotId, plotName: plotName || '', characters: {}, relations: [], threads: [], suggestions: [], seen: [], playerName: '' };
  }

  // Graphs saved by version 0.1 had only characters and seen.
  function fillMissingGraphFields(graph) {
    return Object.assign(graph, {
      relations: graph.relations || [],
      threads: graph.threads || [],
      suggestions: graph.suggestions || [],
      seen: graph.seen || [],
      playerName: graph.playerName || '',
    });
  }

  // The graph belongs to the plot, and the player may use another persona in another room
  // of it. Relations with the player follow the persona of the room being analysed or shown.
  function adoptPlayerName(graph, userName) {
    fillMissingGraphFields(graph);
    const previous = graph.playerName;
    if (!userName || previous === userName) return graph;
    if (previous) {
      for (const relation of graph.relations) {
        if (relation.from === previous) relation.from = userName;
        if (relation.to === previous) relation.to = userName;
      }
      for (const suggestion of graph.suggestions) {
        if (suggestion.target && suggestion.target.other === previous) suggestion.target.other = userName;
      }
    }
    graph.playerName = userName;
    return graph;
  }

  function hasProcessedReply(graph, replyId) {
    return Boolean(replyId) && graph.seen.includes(replyId);
  }

  function rememberProcessedReply(graph, replyId) {
    if (!replyId || graph.seen.includes(replyId)) return;
    graph.seen.push(replyId);
    if (graph.seen.length > MAX_REMEMBERED_REPLY_IDS) graph.seen.splice(0, graph.seen.length - MAX_REMEMBERED_REPLY_IDS);
  }

  // Same quote, same summary, or one summary containing the other count as the same memory.
  function isKnownFragment(fragment, knownFragments) {
    const fact = normalize(fragment.fact);
    const evidence = normalize(fragment.evidence);
    return knownFragments.some((known) => {
      const knownFact = normalize(known.fact);
      return normalize(known.evidence) === evidence || knownFact === fact || knownFact.includes(fact) || fact.includes(knownFact);
    });
  }

  // Adds verified fragments (skipping known ones) and returns the ones actually added.
  function addFragments(graph, fragments, source) {
    const added = [];
    for (const fragment of fragments) {
      const character = graph.characters[fragment.character] || (graph.characters[fragment.character] = { name: fragment.character, fragments: [] });
      if (isKnownFragment(fragment, character.fragments)) continue;
      const stored = { ...fragment, roomId: source.roomId, messageId: source.messageId, at: source.at };
      character.fragments.push(stored);
      added.push(stored);
    }
    return added;
  }

  // Relations between `name` and anyone, or between `name` and `otherName` in either direction.
  function listRelationsOf(graph, name, otherName) {
    const connects = (a, b) => a === name && (!otherName || b === otherName);
    return graph.relations.filter((relation) => connects(relation.from, relation.to) || connects(relation.to, relation.from));
  }

  function isSameRelation(a, b) {
    const pairKey = (relation) => [relation.from, relation.to].sort().join('\u0000');
    return pairKey(a) === pairKey(b) && (a.label === b.label || normalize(a.evidence) === normalize(b.evidence));
  }

  function isSameThread(a, b) {
    return a.character === b.character && (a.title === b.title || a.foreshadow === b.foreshadow);
  }

  function openCategoriesByCharacter(graph) {
    const openByName = {};
    for (const [name, character] of Object.entries(graph.characters)) {
      openByName[name] = new Set(codexRules.listOpenCategories(character, graph.relations));
    }
    return openByName;
  }

  // findings: what an analyzer found in one reply, { facts, relations, threads, resolved }.
  // context:  { characterNames, userName, source: { roomId, messageId, at } }
  // Every candidate is checked against the reply first. Returns what changed (for the
  // notices over the chat) and every rejected candidate with its reason.
  function applyReplyFindings(graph, reply, findings, context) {
    fillMissingGraphFields(graph);
    const { characterNames, userName, source } = context;
    const changes = { added: [], unlocked: [], relations: [], threads: [], resolved: [], rejected: [] };
    // Models write a character as "미시마 히카리" or "히카리 언니" as often as "히카리".
    const withPlotNames = (candidate, keys) => {
      if (!candidate || typeof candidate !== 'object') return candidate;
      const copy = { ...candidate };
      for (const key of keys) if (copy[key]) copy[key] = resolveCharacterName(copy[key], characterNames, userName);
      return copy;
    };
    const openBefore = openCategoriesByCharacter(graph);
    const reject = (kind, candidate, reason) => changes.rejected.push({ kind, candidate, reason });

    const verifiedFragments = [];
    for (const rawCandidate of findings.facts || []) {
      const candidate = withPlotNames(rawCandidate, ['character', 'speaker']);
      const check = evidenceCheck.checkFragment(candidate, reply, characterNames);
      if (check.isValid) verifiedFragments.push(check.fragment);
      else reject('fact', rawCandidate, check.reason);
    }

    // Payoffs refer to threads opened in earlier replies, so they run before new threads.
    for (const rawCandidate of findings.resolved || []) {
      const candidate = withPlotNames(rawCandidate, ['character', 'speaker']);
      const check = evidenceCheck.checkThreadPayoff(candidate, reply, characterNames, graph.threads);
      if (!check.isValid) {
        reject('resolved', rawCandidate, check.reason);
        continue;
      }
      verifiedFragments.push(check.fragment);
      check.thread.status = 'resolved';
      check.thread.payoff = { ...check.fragment, messageId: source.messageId, at: source.at };
      changes.resolved.push(check.thread);
    }
    changes.added = addFragments(graph, verifiedFragments, source);

    for (const rawCandidate of findings.relations || []) {
      const candidate = withPlotNames(rawCandidate, ['from', 'to']);
      const check = evidenceCheck.checkRelation(candidate, reply, characterNames, userName);
      if (!check.isValid) {
        reject('relation', rawCandidate, check.reason);
        continue;
      }
      if (graph.relations.some((known) => isSameRelation(known, check.relation))) continue;
      const stored = { ...check.relation, messageId: source.messageId, at: source.at };
      graph.relations.push(stored);
      changes.relations.push(stored);
    }

    for (const rawCandidate of findings.threads || []) {
      const candidate = withPlotNames(rawCandidate, ['character']);
      const check = evidenceCheck.checkThread(candidate, reply, characterNames);
      if (!check.isValid) {
        reject('thread', rawCandidate, check.reason);
        continue;
      }
      if (graph.threads.some((known) => isSameThread(known, check.thread))) continue;
      const stored = { id: `t${graph.threads.length + 1}`, ...check.thread, status: 'open', messageId: source.messageId, at: source.at };
      graph.threads.push(stored);
      changes.threads.push(stored);
    }

    for (const name of characterNames) {
      const character = graph.characters[name];
      if (!character) continue;
      for (const category of codexRules.listOpenCategories(character, graph.relations)) {
        const wasOpen = openBefore[name] && openBefore[name].has(category);
        if (!wasOpen) changes.unlocked.push({ character: name, category });
      }
    }
    return changes;
  }

  const api = {
    createEmptyGraph,
    fillMissingGraphFields,
    adoptPlayerName,
    hasProcessedReply,
    rememberProcessedReply,
    isKnownFragment,
    addFragments,
    listRelationsOf,
    applyReplyFindings,
  };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.knowledgeGraph = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
