// Places the nodes of one character's knowledge graph on two rings for the side panel's SVG:
// the six pages on the inner ring, other characters, the player and the character's
// threads on the outer ring. Pure geometry, so it is tested without a browser.
// Loaded as a classic script (side panel) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');
  const knowledgeGraph = (root.ZetaCodex && root.ZetaCodex.knowledgeGraph) || require('./knowledgeGraph.js');

  const VIEW = { width: 360, height: 300, centerX: 180, centerY: 150, innerRadius: 70, outerRadius: 112 };
  // Up to six outer nodes sit between the page nodes so their edges do not cross page nodes.
  const BETWEEN_PAGE_ANGLES = [-60, 0, 60, 120, 180, 240];
  // More outer nodes are spread evenly over the ring except around the bottom page, whose
  // label hangs below it toward the outer ring where a node would cover it.
  const BOTTOM_GAP_DEGREES = 50;
  // More than this leaves too little room between outer nodes for their labels; the rest is
  // counted in hiddenCount and mentioned under the graph.
  const MAX_OUTER_NODES = 12;
  // With many outer nodes their labels get shorter so neighbours do not overlap.
  const CROWDED_OUTER_NODES = 8;

  function pointOnRing(angleDegrees, radius) {
    const radians = (angleDegrees * Math.PI) / 180;
    return { x: Math.round(VIEW.centerX + radius * Math.cos(radians)), y: Math.round(VIEW.centerY + radius * Math.sin(radians)) };
  }

  // Six or fewer nodes take the slots between the pages; more are spread evenly, clockwise
  // from just left of the bottom gap to just right of it.
  function outerAngles(count) {
    if (count <= BETWEEN_PAGE_ANGLES.length) return BETWEEN_PAGE_ANGLES.slice(0, count);
    const step = (360 - BOTTOM_GAP_DEGREES) / (count - 1);
    return Array.from({ length: count }, (_, index) => 90 + BOTTOM_GAP_DEGREES / 2 + index * step);
  }

  // Returns { view, nodes, edges, hiddenCount, isCrowded }. Node ids: char:, cat:, person:, thread:.
  // Outer nodes in order of interest: people related to the centre, the player, open threads,
  // other people, resolved threads.
  function layoutRadialGraph(graph, centerName, userName) {
    knowledgeGraph.fillMissingGraphFields(graph);
    const character = graph.characters[centerName] || { name: centerName, fragments: [] };
    const nodes = [{ id: `char:${centerName}`, kind: 'center', label: centerName, ...pointOnRing(0, 0) }];
    const edges = [];

    codexRules.CATEGORIES.forEach((category, index) => {
      const fragmentCount = character.fragments.filter((fragment) => fragment.category === category.id).length;
      const isOpenedByRelation = category.id === 'bond' && knowledgeGraph.listRelationsOf(graph, centerName).length > 0;
      const isOpen = fragmentCount > 0 || isOpenedByRelation;
      const position = pointOnRing(-90 + index * 60, VIEW.innerRadius);
      nodes.push({ id: `cat:${category.id}`, kind: 'category', label: category.label, count: fragmentCount, open: isOpen, ...position });
      edges.push({ from: `char:${centerName}`, to: `cat:${category.id}`, kind: isOpen ? 'fact' : 'locked' });
    });

    const otherPeople = Object.keys(graph.characters).filter((name) => name !== centerName && name !== userName);
    const isRelated = (name) => knowledgeGraph.listRelationsOf(graph, centerName, name).length > 0;
    const newestFirst = (a, b) => b.at - a.at;
    const threads = graph.threads.filter((thread) => thread.character === centerName);
    const personNode = (name) => ({ id: `person:${name}`, kind: name === userName ? 'player' : 'person', label: name === userName ? `나 (${name})` : name, name });
    const threadNode = (thread) => ({ id: `thread:${thread.id}`, kind: 'thread', label: thread.title, status: thread.status, thread: thread.id });
    const candidates = [
      ...otherPeople.filter(isRelated).map(personNode),
      ...(userName ? [personNode(userName)] : []),
      ...threads.filter((thread) => thread.status === 'open').sort(newestFirst).map(threadNode),
      ...otherPeople.filter((name) => !isRelated(name)).map(personNode),
      ...threads.filter((thread) => thread.status !== 'open').sort(newestFirst).map(threadNode),
    ];
    const outerNodes = candidates.slice(0, MAX_OUTER_NODES);
    const angles = outerAngles(outerNodes.length);
    outerNodes.forEach((node, index) => nodes.push({ ...node, ...pointOnRing(angles[index], VIEW.outerRadius) }));

    const shownIds = new Set(nodes.map((node) => node.id));
    const personNodeId = (name) => (name === centerName ? `char:${centerName}` : `person:${name}`);
    for (const relation of graph.relations) {
      const from = personNodeId(relation.from);
      const to = personNodeId(relation.to);
      if (shownIds.has(from) && shownIds.has(to)) edges.push({ from, to, kind: 'relation', label: relation.label });
    }
    for (const thread of threads) {
      if (!shownIds.has(`thread:${thread.id}`)) continue;
      edges.push({ from: `char:${centerName}`, to: `thread:${thread.id}`, kind: thread.status === 'open' ? 'thread' : 'thread-resolved' });
      if (thread.payoff) edges.push({ from: `cat:${thread.payoff.category}`, to: `thread:${thread.id}`, kind: 'resolves' });
    }
    return { view: VIEW, nodes, edges, hiddenCount: candidates.length - outerNodes.length, isCrowded: outerNodes.length > CROWDED_OUTER_NODES };
  }

  const api = { layoutRadialGraph };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.graphLayout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
