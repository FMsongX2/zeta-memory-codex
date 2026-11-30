// Reads and writes chrome.storage.local for the service worker.
//   codex:{plotId}  the plot's knowledge graph (one graph per plot, shared by all its rooms)
//   room:{roomId}   plotId, so the badge can show progress right after a reload
//   settings        { mode: 'rules' | 'llm', provider, apiKey, model, baseUrl,
//                     suggestionNoticeEnabled, suggestionDelaySeconds }
(function (root) {
  'use strict';

  const { knowledgeGraph } = root.ZetaCodex;

  const DEFAULT_SETTINGS = { mode: 'rules', provider: 'hive', apiKey: '', model: '', baseUrl: '' };

  async function readSettings() {
    const { settings } = await chrome.storage.local.get('settings');
    return { ...DEFAULT_SETTINGS, ...settings };
  }

  // plot: { id, name, characters: [{ name, imageUrl }] } from the room API. Characters the
  // graph has not met yet get an empty entry so the side panel can show their locked pages.
  async function loadPlotGraph(plot) {
    const key = `codex:${plot.id}`;
    const stored = (await chrome.storage.local.get(key))[key];
    const graph = knowledgeGraph.fillMissingGraphFields(stored || knowledgeGraph.createEmptyGraph(plot.id, plot.name));
    graph.plotName = plot.name || graph.plotName;
    for (const plotCharacter of plot.characters || []) {
      const character = graph.characters[plotCharacter.name] || (graph.characters[plotCharacter.name] = { name: plotCharacter.name, fragments: [] });
      if (plotCharacter.imageUrl) character.imageUrl = plotCharacter.imageUrl;
    }
    return graph;
  }

  async function savePlotGraph(graph, roomId) {
    const items = { [`codex:${graph.plotId}`]: graph };
    if (roomId) items[`room:${roomId}`] = graph.plotId;
    await chrome.storage.local.set(items);
  }

  root.ZetaCodex.graphStorage = { readSettings, loadPlotGraph, savePlotGraph };
})(globalThis);
