// Places the nodes of one character's knowledge graph on two rings for the panel's SVG:
// the six pages on the inner ring, other characters, the player and the character's
// threads on the outer ring. Pure geometry, so it is tested without a browser.
// Loaded as a classic script (content scripts) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');
  const knowledgeGraph = (root.ZetaCodex && root.ZetaCodex.knowledgeGraph) || require('./knowledgeGraph.js');

  const VIEW = { width: 360, height: 300, centerX: 180, centerY: 150, innerRadius: 70, outerRadius: 112 };
  // Outer nodes sit between the page nodes first so their edges do not cross page nodes,
  // then on the page angles once those six slots are used.
  const OUTER_ANGLES = [-60, 0, 60, 120, 180, 240, -90, -30, 30, 90, 150, 210];

  function pointOnRing(angleDegrees, radius) {
    const radians = (angleDegrees * Math.PI) / 180;
    return { x: Math.round(VIEW.centerX + radius * Math.cos(radians)), y: Math.round(VIEW.centerY + radius * Math.sin(radians)) };
  }

  // Returns { view, nodes, edges }. Node ids: char:, cat:, person:, thread:.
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

    const people = Object.keys(graph.characters).filter((name) => name !== centerName && name !== userName);
    if (userName) people.push(userName);
    const openThreadsFirst = (a, b) => (a.status === b.status ? b.at - a.at : a.status === 'open' ? -1 : 1);
    const threads = graph.threads.filter((thread) => thread.character === centerName).sort(openThreadsFirst);
    const outerNodes = [
      ...people.map((name) => ({ id: `person:${name}`, kind: name === userName ? 'player' : 'person', label: name === userName ? `나 (${name})` : name, name })),
      ...threads.map((thread) => ({ id: `thread:${thread.id}`, kind: 'thread', label: thread.title, status: thread.status, thread: thread.id })),
    ].slice(0, OUTER_ANGLES.length);
    outerNodes.forEach((node, index) => nodes.push({ ...node, ...pointOnRing(OUTER_ANGLES[index], VIEW.outerRadius) }));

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
    return { view: VIEW, nodes, edges };
  }

  const api = { layoutRadialGraph };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.graphLayout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
