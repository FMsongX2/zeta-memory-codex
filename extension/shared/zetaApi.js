// Reads Zeta's web API (api.zeta-ai.io) as the page's own fetch calls see it: which call a
// request is, the finished reply inside a stream, and the plot, persona and history shapes.
// Loaded as a classic script (content scripts, service worker, side panel) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  // Unknown calls return null and are ignored.
  function classifyApiCall(method, url) {
    let path;
    try {
      path = new URL(url).pathname;
    } catch {
      return null;
    }
    const verb = String(method || 'GET').toUpperCase();
    let match;
    if (verb === 'GET' && (match = path.match(/^\/v1\/rooms\/([^/]+)$/))) return { type: 'room', roomId: match[1] };
    if (verb === 'GET' && (match = path.match(/^\/v1\/rooms\/([^/]+)\/messages$/))) return { type: 'messages', roomId: match[1] };
    if (verb === 'POST' && (match = path.match(/^\/v1\/rooms\/([^/]+)\/messages\/stream$/))) return { type: 'stream', roomId: match[1] };
    if (verb === 'GET' && (match = path.match(/^\/v1\/plots\/([^/]+)\/rooms\/([^/]+)\/user-personas\/selected$/))) {
      return { type: 'persona', plotId: match[1], roomId: match[2] };
    }
    return null;
  }

  function parseServerSentEvents(body) {
    const events = [];
    for (const block of String(body || '').split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue;
      try {
        events.push(JSON.parse(data));
      } catch {
        // keep-alive comments or a cut-off last chunk
      }
    }
    return events;
  }

  // The reply arrives as text/event-stream and every IN_PROGRESS event repeats the text so
  // far. Only the final CHAT_COMPLETE event carries the finished message (with its id), so
  // analysing earlier events would process the same sentences again and again.
  function findCompletedReplyMessage(body) {
    const completed = parseServerSentEvents(body).filter((event) => event && event.event === 'CHAT_COMPLETE' && event.replyMessage);
    return completed.length ? completed[completed.length - 1].replyMessage : null;
  }

  // One Zeta reply holds several speaker-tagged contents (characters and the narrator).
  function convertMessageToReply(message) {
    return {
      id: message.id,
      roomId: message.roomId,
      contents: (message.contents || [])
        .filter((content) => content && content.type === 'TEXT' && content.text)
        .map((content) => ({ speaker: content.speakerName || '', position: content.position || '', text: content.text })),
    };
  }

  // The narrator is recognised by position, not by name: its speakerName is "내레이터"
  // in one plot and could be anything in another.
  function isNarratorLine(content) {
    return content.position === 'NARRATOR';
  }

  // The narrator and the player's own persona are not characters of the codex.
  function listCharactersInReply(reply, knownNames, userName) {
    const names = new Set(knownNames || []);
    for (const content of reply.contents) {
      if (!content.speaker || isNarratorLine(content) || content.speaker === userName) continue;
      names.add(content.speaker);
    }
    names.delete(userName);
    return [...names];
  }

  function readPlotFromRoom(room) {
    const plot = (room && room.plot) || {};
    return {
      id: plot.id,
      name: plot.name || '',
      imageUrl: plot.imageUrl || '',
      characters: (plot.characters || []).map((character) => ({ name: character.name, imageUrl: character.imageUrl || '' })),
    };
  }

  function joinMessageText(message) {
    return (message.contents || []).map((content) => content.text || '').join('\n');
  }

  // Past messages -> turns: each bot reply with the player line that prompted it, oldest first.
  function pairRepliesWithPlayerLines(messages) {
    const timeOf = (message) => (typeof message.messageTime === 'number' ? message.messageTime : Date.parse(message.messageTime) || 0);
    const sorted = [...messages].sort((a, b) => timeOf(a) - timeOf(b));
    const turns = [];
    let playerLine = '';
    for (const message of sorted) {
      const senderType = message.sender && message.sender.type;
      if (senderType === 'USER') playerLine = joinMessageText(message);
      if (senderType !== 'BOT' || message.isIntro) continue;
      turns.push({ reply: convertMessageToReply(message), userText: playerLine });
      playerLine = '';
    }
    return turns;
  }

  const api = {
    classifyApiCall,
    parseServerSentEvents,
    findCompletedReplyMessage,
    convertMessageToReply,
    isNarratorLine,
    listCharactersInReply,
    readPlotFromRoom,
    pairRepliesWithPlayerLines,
  };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.zetaApi = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
