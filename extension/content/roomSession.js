// What the content script knows about the open room: the plot and its characters, the
// player's persona, past messages Zeta loaded, the stored graph and the settings. It is fed
// by intercepted API responses and chrome.storage changes and calls onChange after each update.
(function (root) {
  'use strict';

  const { zetaApi, knowledgeGraph } = root.ZetaCodex;

  // Zeta is a single-page app; the room id in the URL is the source of truth.
  function readRoomIdFromUrl() {
    const match = location.pathname.match(/\/rooms\/([^/]+)/);
    return match ? match[1] : null;
  }

  function parseJsonOrNull(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  // onChange(): the badge and side panel should update.
  // onReplyFinished(turn): a new reply was streamed and should be analysed.
  // onPlotLoaded(plot, roomId): the room API answered; the service worker links room and plot.
  function createRoomSession({ onChange, onReplyFinished, onPlotLoaded }) {
    const state = {
      roomId: readRoomIdFromUrl(),
      plot: null, // { id, name, imageUrl, characters: [{ name, imageUrl }] }
      userName: '',
      graph: null, // stored knowledge graph of the plot, null until loaded
      messagesById: new Map(), // past messages from the messages API, plus streamed replies
      settings: { mode: 'rules', provider: 'hive' },
    };

    async function loadGraphOfCurrentPlot() {
      const key = `codex:${state.plot.id}`;
      const stored = (await chrome.storage.local.get(key))[key];
      state.graph = stored ? knowledgeGraph.fillMissingGraphFields(stored) : null;
      onChange();
    }

    function setPlot(plot, roomId) {
      const isNewPlot = !state.plot || state.plot.id !== plot.id;
      state.plot = plot;
      state.roomId = roomId;
      if (isNewPlot) loadGraphOfCurrentPlot();
      onChange({ isNewPlot });
    }

    // After a reload the badge can show the stored graph before the room API answers.
    async function restoreFromStorage(roomId) {
      const roomKey = `room:${roomId}`;
      const plotId = (await chrome.storage.local.get(roomKey))[roomKey];
      if (!plotId || state.plot || roomId !== readRoomIdFromUrl()) return;
      const graphKey = `codex:${plotId}`;
      const stored = (await chrome.storage.local.get(graphKey))[graphKey];
      if (!stored || state.plot) return;
      const characters = Object.values(stored.characters).map((character) => ({ name: character.name, imageUrl: character.imageUrl || '' }));
      state.plot = { id: plotId, name: stored.plotName, imageUrl: '', characters };
      state.roomId = roomId;
      state.graph = knowledgeGraph.fillMissingGraphFields(stored);
      onChange();
    }

    function handleStreamedReply(record) {
      const message = zetaApi.findCompletedReplyMessage(record.body);
      if (!message) return;
      state.messagesById.set(message.id, message);
      const request = parseJsonOrNull(record.requestBody) || {};
      onReplyFinished({ reply: zetaApi.convertMessageToReply(message), userText: request.text || '' });
    }

    // record: { url, method, requestBody, body } forwarded by fetchInterceptor.js.
    // Responses for a room other than the one in the URL arrive while navigating (a reply
    // still streaming when the player switched rooms) and are ignored, so one room's reply
    // never lands in another room's plot. The new room's first responses usually arrive
    // before main.js notices the URL change, so they start the new room themselves.
    function handleApiRecord(record) {
      const call = record && zetaApi.classifyApiCall(record.method, record.url);
      if (!call || call.roomId !== readRoomIdFromUrl()) return;
      resetForRoom(call.roomId);
      if (call.type === 'stream') return handleStreamedReply(record);
      const data = parseJsonOrNull(record.body);
      if (!data) return;
      if (call.type === 'room') {
        const plot = zetaApi.readPlotFromRoom(data);
        if (!plot.id) return;
        setPlot(plot, call.roomId);
        onPlotLoaded(plot, call.roomId);
      } else if (call.type === 'persona') {
        state.userName = data.name || '';
        onChange();
      } else if (call.type === 'messages') {
        for (const message of data.messages || []) state.messagesById.set(message.id, message);
        onChange();
      }
    }

    // Past replies Zeta loaded that the graph has not analysed yet.
    function listUnanalyzedTurns() {
      const turns = zetaApi.pairRepliesWithPlayerLines([...state.messagesById.values()]);
      return turns.filter((turn) => !(state.graph && knowledgeGraph.hasProcessedReply(state.graph, turn.reply.id)));
    }

    // Each room has its own plot, persona and messages; nothing of the previous room is kept.
    // Called on every response and URL check, so it does nothing while the room stays the same.
    function resetForRoom(roomId) {
      if (roomId === state.roomId) return;
      state.plot = null;
      state.userName = '';
      state.graph = null;
      state.roomId = roomId;
      state.messagesById.clear();
      if (roomId) restoreFromStorage(roomId);
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      const graphKey = state.plot && `codex:${state.plot.id}`;
      const hasGraphChange = Boolean(graphKey && changes[graphKey]);
      if (changes.settings) state.settings = { ...state.settings, ...changes.settings.newValue };
      if (hasGraphChange) state.graph = changes[graphKey].newValue ? knowledgeGraph.fillMissingGraphFields(changes[graphKey].newValue) : null;
      if (changes.settings || hasGraphChange) onChange();
    });
    chrome.storage.local.get('settings').then(({ settings }) => {
      state.settings = { ...state.settings, ...settings };
      onChange();
    });
    if (state.roomId) restoreFromStorage(state.roomId);

    return { state, readRoomIdFromUrl, handleApiRecord, restoreFromStorage, resetForRoom, listUnanalyzedTurns };
  }

  root.ZetaCodex.createRoomSession = createRoomSession;
})(globalThis);
