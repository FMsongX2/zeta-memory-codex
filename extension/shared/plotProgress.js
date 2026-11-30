// How far the player has got with a plot's characters: who the codex covers and how many of
// their six pages are open. Shared by the badge on Zeta's page and the side panel.
// Loaded as a classic script (content script, side panel) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');

  // plot: { characters: [{ name, imageUrl }] } from the room API. Characters of the plot plus
  // any the graph met, minus the player's persona.
  function listPlotCharacters(plot, graph, userName) {
    const storedCharacters = (graph && graph.characters) || {};
    const names = [...plot.characters.map((character) => character.name), ...Object.keys(storedCharacters)];
    const uniqueNames = [...new Set(names)].filter((name) => name && name !== userName);
    return uniqueNames.map((name) => {
      const plotCharacter = plot.characters.find((character) => character.name === name) || {};
      const stored = storedCharacters[name] || { fragments: [] };
      return { name, imageUrl: plotCharacter.imageUrl || stored.imageUrl || '', fragments: stored.fragments || [] };
    });
  }

  function countOpenPages(character, graph) {
    return codexRules.listOpenCategories(character, (graph && graph.relations) || []).length;
  }

  // { openPages, totalPages } over all characters, e.g. 5 of 12 for two characters.
  function summarizeOpenPages(characters, graph) {
    const openPages = characters.reduce((sum, character) => sum + countOpenPages(character, graph), 0);
    return { openPages, totalPages: characters.length * codexRules.CATEGORIES.length };
  }

  // "name:category" for every open page, to tell which pages a new graph has just opened.
  function listOpenPageKeys(characters, graph) {
    return characters.flatMap((character) => codexRules.listOpenCategories(character, (graph && graph.relations) || []).map((category) => `${character.name}:${category}`));
  }

  const api = { listPlotCharacters, countOpenPages, summarizeOpenPages, listOpenPageKeys };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.plotProgress = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
