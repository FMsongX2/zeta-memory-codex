// The knowledge graph built on top of the codex pages:
//   nodes  character, fact (grouped into the six pages), player, thread
//   edges  character-fact, character-character / character-player relation (labelled),
//          thread-character, fact -> thread (the payoff that resolved it)
// A thread is stored as foreshadow / trigger / payoff (after CFPG, Yun et al.): the line
// that raised it, what would likely make the character tell it, and the fact that did.
// This file verifies and merges what an extractor found in one turn, picks the next
// questions to suggest, and lays the graph out for the panel.
// Loaded as a classic script (service worker, content script) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codex = root.ZMC && root.ZMC.verifyFragment ? root.ZMC : require('./codex.js');

  const MAX_LABEL_LENGTH = 20;
  const MAX_TITLE_LENGTH = 40;
  const MAX_TRIGGER_LENGTH = 60;
  const MAX_SUGGESTION_LENGTH = 80;
  const SUGGESTION_LIMIT = 3;

  const clean = (value) => String(value == null ? '' : value).trim();

  // ---------- verification ----------

  // A relation joins two different people (at least one a character) and is quoted from
  // a line by one of them or by the narrator.
  function verifyRelation(relation, reply, characterNames, userName) {
    if (!relation || typeof relation !== 'object') return { ok: false, reason: 'not an object' };
    const from = clean(relation.from);
    const to = clean(relation.to);
    const label = clean(relation.label);
    const people = userName ? [...characterNames, userName] : characterNames;
    if (!people.includes(from) || !people.includes(to)) return { ok: false, reason: `unknown person: ${from} / ${to}` };
    if (from === to) return { ok: false, reason: 'relation to oneself' };
    if (!characterNames.includes(from) && !characterNames.includes(to)) return { ok: false, reason: 'no character in the relation' };
    if (!label || label.length > MAX_LABEL_LENGTH) return { ok: false, reason: 'label empty or too long' };
    if (!codex.findEvidence(reply, [from, to], relation.evidence)) return { ok: false, reason: 'evidence not found in the reply' };
    return { ok: true, relation: { from, to, label, evidence: codex.normalize(relation.evidence) } };
  }

  // A thread is a story hook the character (or the narrator about them) raised in this reply.
  // The foreshadow is a quote and is checked; the trigger is the model's guess at what would
  // make the character tell it, so it is only kept short and shown as a guess.
  function verifyThread(thread, reply, characterNames) {
    if (!thread || typeof thread !== 'object') return { ok: false, reason: 'not an object' };
    const character = clean(thread.character);
    const title = clean(thread.title);
    const trigger = clean(thread.trigger);
    if (!characterNames.includes(character)) return { ok: false, reason: `unknown character: ${character}` };
    if (!title || title.length > MAX_TITLE_LENGTH) return { ok: false, reason: 'title empty or too long' };
    if (trigger.length > MAX_TRIGGER_LENGTH) return { ok: false, reason: 'trigger too long' };
    if (!codex.findEvidence(reply, [character], thread.foreshadow)) return { ok: false, reason: 'foreshadow not found in the reply' };
    return { ok: true, thread: { character, title, foreshadow: codex.normalize(thread.foreshadow), trigger } };
  }

  // A resolution names an open thread and the verified fact that pays it off.
  function verifyResolution(item, reply, characterNames, entry) {
    if (!item || typeof item !== 'object') return { ok: false, reason: 'not an object' };
    const thread = entry.threads.find((t) => t.id === clean(item.thread) && t.status === 'open');
    if (!thread) return { ok: false, reason: `no open thread: ${clean(item.thread)}` };
    // The payoff may be about someone else ("I walked to the park and 유즈 came" pays off
    // 유즈's thread but is 쿠레아's past), so it keeps its own subject.
    const check = codex.verifyFragment({ ...item, character: item.character || thread.character }, reply, characterNames);
    if (!check.ok) return check;
    return { ok: true, thread, fragment: check.fragment };
  }

  // ---------- merging one turn ----------

  function pagesByCharacter(entry) {
    const pages = {};
    for (const [name, character] of Object.entries(entry.characters)) {
      pages[name] = new Set(codex.unlockedCategories(character, entry.relations));
    }
    return pages;
  }

  function sameRelation(a, b) {
    const pair = (r) => [r.from, r.to].sort().join('\u0000');
    return pair(a) === pair(b) && (a.label === b.label || codex.normalize(a.evidence) === codex.normalize(b.evidence));
  }

  function sameThread(a, b) {
    return a.character === b.character && (a.title === b.title || a.foreshadow === b.foreshadow);
  }

  // Verifies and stores everything an extractor found in one reply.
  // found: { facts, relations, threads, resolved } (any may be missing)
  // ctx:   { names, userName, meta: { roomId, messageId, at } }
  // Returns what changed, for the panel's toasts, and every rejected candidate with its reason.
  function applyTurn(entry, reply, found, ctx) {
    codex.upgradeEntry(entry);
    const { names, userName, meta } = ctx;
    const result = { added: [], unlocked: [], relations: [], threads: [], resolved: [], rejected: [] };
    const before = pagesByCharacter(entry);
    const reject = (kind, candidate, reason) => result.rejected.push({ kind, candidate, reason });

    const facts = [];
    for (const candidate of found.facts || []) {
      const check = codex.verifyFragment(candidate, reply, names);
      if (check.ok) facts.push(check.fragment);
      else reject('fact', candidate, check.reason);
    }

    // Resolutions refer to threads opened in earlier turns, so they run before new threads.
    for (const candidate of found.resolved || []) {
      const check = verifyResolution(candidate, reply, names, entry);
      if (!check.ok) {
        reject('resolved', candidate, check.reason);
        continue;
      }
      const { thread, fragment } = check;
      facts.push(fragment);
      thread.status = 'resolved';
      thread.payoff = { ...fragment, messageId: meta.messageId, at: meta.at };
      result.resolved.push(thread);
    }
    result.added = codex.mergeFragments(entry, facts, meta).added;

    for (const candidate of found.relations || []) {
      const check = verifyRelation(candidate, reply, names, userName);
      if (!check.ok) {
        reject('relation', candidate, check.reason);
        continue;
      }
      if (entry.relations.some((r) => sameRelation(r, check.relation))) continue;
      const stored = { ...check.relation, messageId: meta.messageId, at: meta.at };
      entry.relations.push(stored);
      result.relations.push(stored);
    }

    for (const candidate of found.threads || []) {
      const check = verifyThread(candidate, reply, names);
      if (!check.ok) {
        reject('thread', candidate, check.reason);
        continue;
      }
      if (entry.threads.some((t) => sameThread(t, check.thread))) continue;
      const stored = { id: `t${entry.threads.length + 1}`, ...check.thread, status: 'open', messageId: meta.messageId, at: meta.at };
      entry.threads.push(stored);
      result.threads.push(stored);
    }

    for (const name of names) {
      const character = entry.characters[name];
      if (!character) continue;
      for (const category of codex.unlockedCategories(character, entry.relations)) {
        if (!(before[name] && before[name].has(category))) result.unlocked.push({ character: name, category });
      }
    }
    return result;
  }

  // ---------- suggested questions ----------
  // Three follow-up types after Hu et al. (CSCW 2024), one card each:
  //   concept  dig into what just came up: an open thread (aimed at its trigger) or a new fact
  //   related  a neighbour in the graph: another character or the player
  //   general  a broad question for a page that is still locked

  const KINDS = ['concept', 'related', 'general'];
  const KIND_LABELS = { concept: '방금 나온 이야기', related: '관련 인물', general: '잠긴 칸' };
  const KIND_OF = { thread: 'concept', fact: 'concept', relation: 'related', category: 'general' };
  // When a type has no candidate, the free card goes to the next best target.
  const FALLBACK = { thread: 0, category: 1, relation: 2, fact: 3 };

  const short = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

  function targetKey(target) {
    if (target.type === 'thread') return `thread:${target.thread}`;
    if (target.type === 'fact') return `fact:${target.character}`;
    if (target.type === 'category') return `category:${target.character}:${target.category}`;
    return `relation:${[target.character, target.other].sort().join(':')}`;
  }

  function relationBetween(entry, a, b) {
    return entry.relations.find((r) => (r.from === a && r.to === b) || (r.from === b && r.to === a)) || null;
  }

  function latestFact(entry, names) {
    let latest = null;
    for (const name of names) {
      for (const f of (entry.characters[name] || { fragments: [] }).fragments) if (!latest || (f.at || 0) >= (latest.at || 0)) latest = f;
    }
    return latest;
  }

  // One line telling the player which node a question aims at.
  function reasonFor(target, entry) {
    if (target.type === 'thread') {
      const thread = entry.threads.find((t) => t.id === target.thread);
      return thread.trigger ? `떡밥 · ${thread.title} → ${thread.trigger}` : `떡밥 · ${thread.title}`;
    }
    if (target.type === 'fact') return `${target.character} · ${short(target.fact, 40)}`;
    if (target.type === 'category') {
      const label = codex.CATEGORIES.find((c) => c.id === target.category).label;
      return `${target.character} · ${label} 칸이 아직 잠김`;
    }
    const relation = relationBetween(entry, target.character, target.other);
    return relation ? `${target.character}–${target.other} · ${relation.label}` : `${target.character}–${target.other} 관계를 아직 모름`;
  }

  function lockedPages(entry, name) {
    const character = entry.characters[name] || { name, fragments: [] };
    const open = new Set(codex.unlockedCategories(character, entry.relations));
    return codex.CATEGORY_IDS.filter((id) => !open.has(id));
  }

  // Model suggestions are kept only when their target exists: the thread is open, the fact
  // is stored, the page is still locked, the other person is in the graph.
  function validSuggestion(item, entry, names, userName) {
    if (!item || typeof item !== 'object' || !item.target) return null;
    const text = clean(item.text);
    const t = item.target;
    const character = clean(t.character);
    if (text.length < 4 || text.length > MAX_SUGGESTION_LENGTH || !names.includes(character)) return null;
    let target;
    if (t.type === 'thread') {
      // A thread opened in this same reply has no id the model could know: it may send the
      // title, or a placeholder when the character has only one open thread.
      const open = entry.threads.filter((x) => x.status === 'open');
      const own = open.filter((x) => x.character === character);
      const thread = open.find((x) => x.id === clean(t.thread) || x.title === clean(t.thread)) || (own.length === 1 ? own[0] : null);
      if (!thread) return null;
      target = { type: 'thread', character: thread.character, thread: thread.id };
    } else if (t.type === 'fact') {
      // The named fact if it is stored, otherwise the character's newest fact.
      const facts = (entry.characters[character] || { fragments: [] }).fragments;
      const wanted = codex.normalize(t.fact);
      const named = wanted && facts.find((f) => codex.normalize(f.fact).includes(wanted) || wanted.includes(codex.normalize(f.fact)));
      const fact = named || latestFact(entry, [character]);
      if (!fact) return null;
      target = { type: 'fact', character, fact: fact.fact };
    } else if (t.type === 'category') {
      if (!lockedPages(entry, character).includes(clean(t.category))) return null;
      target = { type: 'category', character, category: clean(t.category) };
    } else if (t.type === 'relation') {
      const other = clean(t.other);
      if (other === character || !(names.includes(other) || (userName && other === userName))) return null;
      target = { type: 'relation', character, other };
    } else {
      return null;
    }
    return { text, target };
  }

  // Quoting the line that raised the thread tells the character which story is meant;
  // in the test room a bare "아까 그 얘기" was taken as the latest topic instead.
  function threadQuestion(thread) {
    return `${thread.character}, 아까 "${short(thread.foreshadow, 24)}"라고 했잖아. 그 얘기 조금만 더 들려줄 수 있어?`;
  }

  // Questions that work without a model, for every type.
  function templateSuggestions(entry, names, userName) {
    const list = [];
    // concept: open threads, newest first, then the newest fact
    for (const thread of [...entry.threads].reverse()) {
      if (thread.status !== 'open' || !names.includes(thread.character)) continue;
      list.push({ text: threadQuestion(thread), target: { type: 'thread', character: thread.character, thread: thread.id } });
    }
    const fact = latestFact(entry, names);
    if (fact) list.push({ text: `${fact.character}, 방금 한 얘기 조금 더 자세히 들려줄래?`, target: { type: 'fact', character: fact.character, fact: fact.fact } });
    // related: unknown links first (between characters, then with the player), then known ones
    const pairs = [];
    for (const a of names) for (const b of names) if (a < b) pairs.push([a, b]);
    if (userName) for (const a of names) pairs.push([a, userName]);
    const unknown = pairs.filter(([a, b]) => !relationBetween(entry, a, b));
    const known = pairs.filter(([a, b]) => relationBetween(entry, a, b));
    for (const [a, b] of unknown) {
      const text = b === userName ? `${a}, 나는 너한테 어떤 사람이야?` : `${codex.josa(a, '는', '은')} ${codex.josa(b, '랑', '이랑')} 어떤 사이야?`;
      list.push({ text, target: { type: 'relation', character: a, other: b } });
    }
    for (const [a, b] of known) {
      const text = b === userName ? `${a}, 요즘 나랑 지내는 거 어때?` : `${a}, 요즘 ${codex.josa(b, '랑', '이랑')} 지내는 거 어때?`;
      list.push({ text, target: { type: 'relation', character: a, other: b } });
    }
    // general: each character's first locked page, characters with fewer pages first, taking turns
    const locked = names.map((name) => ({ name, pages: lockedPages(entry, name) })).sort((x, y) => y.pages.length - x.pages.length);
    for (let round = 0; round < codex.CATEGORY_IDS.length; round++) {
      for (const { name, pages } of locked) {
        if (!pages[round]) continue;
        const category = codex.CATEGORIES.find((c) => c.id === pages[round]);
        list.push({ text: category.ask(name), target: { type: 'category', character: name, category: category.id } });
      }
    }
    return list;
  }

  // "쿠레아는 요즘 뭘 제일 좋아해?" and "쿠레아는 요즘 뭘 좋아해" ask the same thing.
  const squash = (text) => codex.normalize(text).replace(/[\s.,!?~…]/g, '');
  function alreadyAsked(text, asked) {
    const q = squash(text);
    return (asked || []).some((a) => {
      const prev = squash(a);
      return prev && (prev.includes(q) || q.includes(prev));
    });
  }

  // Up to three cards, one per type (model suggestions before templates of the same target type).
  // A type without any candidate gives its card to the next best target.
  // asked: what the player just said; a suggestion that repeats it is dropped.
  function pickSuggestions(entry, names, userName, fromModel, asked) {
    codex.upgradeEntry(entry);
    const model = (fromModel || [])
      .map((s) => validSuggestion(s, entry, names, userName))
      .filter((s) => s && !alreadyAsked(s.text, asked))
      .map((s) => ({ ...s, source: 'llm' }));
    const templates = templateSuggestions(entry, names, userName).map((s) => ({ ...s, source: 'template' }));
    const candidates = [...model, ...templates];
    const picked = [];
    const used = new Set();
    const take = (s) => {
      const key = targetKey(s.target);
      if (used.has(key) || used.has(s.text)) return false;
      used.add(key);
      used.add(s.text);
      const kind = KIND_OF[s.target.type];
      picked.push({ ...s, key, kind, kindLabel: KIND_LABELS[kind], reason: reasonFor(s.target, entry) });
      return true;
    };
    // Open threads come before new facts inside "just said", so the card aims at a trigger.
    const ranked = candidates
      .map((s, order) => ({ s, order }))
      .sort((x, y) => FALLBACK[x.s.target.type] - FALLBACK[y.s.target.type] || x.order - y.order)
      .map(({ s }) => s);
    for (const kind of KINDS) ranked.find((s) => KIND_OF[s.target.type] === kind && take(s));
    for (const s of ranked) {
      if (picked.length >= SUGGESTION_LIMIT) break;
      take(s);
    }
    picked.sort((x, y) => KINDS.indexOf(x.kind) - KINDS.indexOf(y.kind));
    return picked.slice(0, SUGGESTION_LIMIT);
  }

  // ---------- layout for the panel ----------

  const VIEW = { width: 360, height: 300, cx: 180, cy: 150, inner: 70, outer: 112 };
  // Outer nodes sit between the page nodes first, then on the same angles further out.
  const OUTER_ANGLES = [-60, 0, 60, 120, 180, 240, -90, -30, 30, 90, 150, 210];

  function point(angle, radius) {
    const rad = (angle * Math.PI) / 180;
    return { x: Math.round(VIEW.cx + radius * Math.cos(rad)), y: Math.round(VIEW.cy + radius * Math.sin(rad)) };
  }

  // A radial graph centred on one character: the six pages on the inner ring, the other
  // characters, the player and this character's threads on the outer ring.
  function buildGraph(entry, center, userName) {
    codex.upgradeEntry(entry);
    const character = entry.characters[center] || { name: center, fragments: [] };
    const nodes = [{ id: `char:${center}`, kind: 'center', label: center, ...point(0, 0) }];
    const edges = [];

    codex.CATEGORIES.forEach((category, i) => {
      const facts = character.fragments.filter((f) => f.category === category.id);
      const bond = category.id === 'bond' && entry.relations.some((r) => r.from === center || r.to === center);
      const open = facts.length > 0 || bond;
      nodes.push({ id: `cat:${category.id}`, kind: 'category', label: category.label, count: facts.length, open, ...point(-90 + i * 60, VIEW.inner) });
      edges.push({ from: `char:${center}`, to: `cat:${category.id}`, kind: open ? 'fact' : 'locked' });
    });

    const people = Object.keys(entry.characters).filter((n) => n !== center && n !== userName);
    if (userName) people.push(userName);
    const threads = entry.threads
      .filter((t) => t.character === center)
      .sort((a, b) => (a.status === b.status ? b.at - a.at : a.status === 'open' ? -1 : 1));
    const outer = [
      ...people.map((name) => ({ id: `person:${name}`, kind: name === userName ? 'player' : 'person', label: name === userName ? `나 (${name})` : name, name })),
      ...threads.map((t) => ({ id: `thread:${t.id}`, kind: 'thread', label: t.title, status: t.status, thread: t.id })),
    ].slice(0, OUTER_ANGLES.length);
    outer.forEach((node, i) => nodes.push({ ...node, ...point(OUTER_ANGLES[i], VIEW.outer) }));

    const shown = new Set(nodes.map((n) => n.id));
    const personId = (name) => (name === center ? `char:${center}` : `person:${name}`);
    for (const r of entry.relations) {
      const from = personId(r.from);
      const to = personId(r.to);
      if (shown.has(from) && shown.has(to)) edges.push({ from, to, kind: 'relation', label: r.label });
    }
    for (const t of threads) {
      if (!shown.has(`thread:${t.id}`)) continue;
      edges.push({ from: `char:${center}`, to: `thread:${t.id}`, kind: t.status === 'open' ? 'thread' : 'thread-resolved' });
      if (t.payoff) edges.push({ from: `cat:${t.payoff.category}`, to: `thread:${t.id}`, kind: 'resolves' });
    }
    return { view: VIEW, nodes, edges };
  }

  const api = { verifyRelation, verifyThread, verifyResolution, applyTurn, validSuggestion, threadQuestion, templateSuggestions, pickSuggestions, buildGraph };
  root.ZMC = Object.assign(root.ZMC || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
