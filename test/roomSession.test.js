// Moving between rooms without a page load (Zeta is a single-page app): what one room loaded
// must not show up in the next.
const test = require('node:test');
const assert = require('node:assert/strict');
require('../extension/shared/zetaApi.js');
require('../extension/shared/knowledgeGraph.js');

const API = 'https://api.zeta-ai.io/v1';

// A session in a page whose URL the test controls, with empty chrome.storage.
function createSessionAt(roomId) {
  const page = { pathname: `/ko/rooms/${roomId}` };
  globalThis.location = page;
  globalThis.chrome = {
    storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } },
  };
  require('../extension/content/roomSession.js');
  const finished = [];
  const session = globalThis.ZetaCodex.createRoomSession({ onChange() {}, onReplyFinished: (turn) => finished.push(turn), onPlotLoaded() {} });
  return { session, page, finished };
}

const roomResponse = (plotId, names) => JSON.stringify({ plot: { id: plotId, name: plotId, characters: names.map((name) => ({ name })) } });
const botReply = (id, roomId, speakerName) => ({ id, roomId, sender: { type: 'BOT' }, contents: [{ type: 'TEXT', speakerName, position: 'LEFT', text: '안녕' }], messageTime: 1 });
const completedStream = (message) => `data: ${JSON.stringify({ event: 'CHAT_COMPLETE', replyMessage: message })}\n\n`;

test('moving to another room clears the plot, persona and messages of the previous one', () => {
  const { session, page } = createSessionAt('A');
  session.handleApiRecord({ method: 'GET', url: `${API}/rooms/A`, body: roomResponse('PLOT-A', ['유즈', '쿠레아']) });
  session.handleApiRecord({ method: 'GET', url: `${API}/plots/PLOT-A/rooms/A/user-personas/selected`, body: JSON.stringify({ name: '하정' }) });
  session.handleApiRecord({ method: 'GET', url: `${API}/rooms/A/messages`, body: JSON.stringify({ messages: [botReply('M1', 'A', '유즈')] }) });
  assert.equal(session.state.userName, '하정');
  assert.equal(session.listUnanalyzedTurns().length, 1);

  page.pathname = '/ko/rooms/B';
  session.resetForRoom('B');
  assert.equal(session.state.plot, null);
  assert.equal(session.state.userName, '');
  assert.equal(session.listUnanalyzedTurns().length, 0);

  session.handleApiRecord({ method: 'GET', url: `${API}/rooms/B`, body: roomResponse('PLOT-B', ['유리', '히카리', '카나']) });
  assert.deepEqual(session.state.plot.characters.map((character) => character.name), ['유리', '히카리', '카나']);
});

test('responses for the room the player just left are ignored', () => {
  const { session, page, finished } = createSessionAt('A');
  page.pathname = '/ko/rooms/B';
  session.resetForRoom('B');
  session.handleApiRecord({ method: 'GET', url: `${API}/rooms/A`, body: roomResponse('PLOT-A', ['유즈']) });
  session.handleApiRecord({ method: 'GET', url: `${API}/plots/PLOT-A/rooms/A/user-personas/selected`, body: JSON.stringify({ name: '하정' }) });
  session.handleApiRecord({ method: 'GET', url: `${API}/rooms/A/messages`, body: JSON.stringify({ messages: [botReply('M1', 'A', '유즈')] }) });
  session.handleApiRecord({ method: 'POST', url: `${API}/rooms/A/messages/stream`, requestBody: '{"text":"안녕"}', body: completedStream(botReply('M2', 'A', '유즈')) });
  assert.equal(session.state.plot, null);
  assert.equal(session.state.userName, '');
  assert.equal(session.listUnanalyzedTurns().length, 0);
  assert.equal(finished.length, 0, 'a reply still streaming from room A is not analysed for room B');

  session.handleApiRecord({ method: 'POST', url: `${API}/rooms/B/messages/stream`, requestBody: '{"text":"안녕"}', body: completedStream(botReply('M3', 'B', '유리')) });
  assert.equal(finished.length, 1);
});

test('the new room’s first responses, before the URL check notices the move, are kept', () => {
  const { session, page } = createSessionAt('A');
  session.handleApiRecord({ method: 'GET', url: `${API}/plots/PLOT-A/rooms/A/user-personas/selected`, body: JSON.stringify({ name: '하정' }) });
  page.pathname = '/ko/rooms/B';
  // Zeta asks for the persona of room B as soon as the route changes.
  session.handleApiRecord({ method: 'GET', url: `${API}/plots/PLOT-B/rooms/B/user-personas/selected`, body: JSON.stringify({ name: '민준' }) });
  session.handleApiRecord({ method: 'GET', url: `${API}/rooms/B/messages`, body: JSON.stringify({ messages: [botReply('M9', 'B', '유리')] }) });
  // main.js's URL check comes a moment later.
  session.resetForRoom('B');
  assert.equal(session.state.userName, '민준');
  assert.equal(session.listUnanalyzedTurns().length, 1);
});
