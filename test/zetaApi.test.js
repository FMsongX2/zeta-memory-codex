const test = require('node:test');
const assert = require('node:assert/strict');
const zetaApi = require('../extension/shared/zetaApi.js');
const { readFixture: fixture, streamedReply: reply } = require('./fixtureLoader.js');

const ROOM = '1f40692b-a45b-4583-81a5-3ac40c902004';

test('listCharactersInReply excludes the narrator and the player persona', () => {
  const withPlayer = { contents: [...reply.contents, { speaker: '하정', position: 'RIGHT', text: '...' }] };
  assert.deepEqual(zetaApi.listCharactersInReply(withPlayer, ['유즈'], '하정'), ['유즈', '쿠레아']);
});

test('classifyApiCall recognises the four calls the codex listens to', () => {
  const api = 'https://api.zeta-ai.io';
  assert.deepEqual(zetaApi.classifyApiCall('GET', `${api}/v1/rooms/${ROOM}`), { type: 'room', roomId: ROOM });
  assert.deepEqual(zetaApi.classifyApiCall('GET', `${api}/v1/rooms/${ROOM}/messages?limit=31`), { type: 'messages', roomId: ROOM });
  assert.deepEqual(zetaApi.classifyApiCall('post', `${api}/v1/rooms/${ROOM}/messages/stream`), { type: 'stream', roomId: ROOM });
  assert.deepEqual(zetaApi.classifyApiCall('GET', `${api}/v1/plots/P1/rooms/${ROOM}/user-personas/selected`), {
    type: 'persona',
    plotId: 'P1',
    roomId: ROOM,
  });
  assert.equal(zetaApi.classifyApiCall('POST', `${api}/v1/rooms/${ROOM}`), null);
  assert.equal(zetaApi.classifyApiCall('GET', `${api}/v1/plots/P1`), null);
  assert.equal(zetaApi.classifyApiCall('GET', 'not a url'), null);
});

test('findCompletedReplyMessage takes only the CHAT_COMPLETE event of the SSE stream', () => {
  const body = fixture('stream.sse');
  const events = zetaApi.parseServerSentEvents(body);
  assert.equal(events.length, 4);
  assert.deepEqual(
    events.map((item) => item.event),
    ['IN_PROGRESS', 'IN_PROGRESS', 'IN_PROGRESS', 'CHAT_COMPLETE'],
  );
  const message = zetaApi.findCompletedReplyMessage(body);
  assert.equal(message.id, 'MESSAGE-7d1c2f0a-0b55-4f7e-9a51-3c2b1e0f9a10');
  assert.equal(message.contents.length, 3);
});

test('findCompletedReplyMessage returns null while the stream is unfinished or cut off', () => {
  const body = fixture('stream.sse');
  const cut = body.slice(0, body.lastIndexOf('data:') + 40);
  assert.equal(zetaApi.findCompletedReplyMessage(cut), null);
  assert.equal(zetaApi.findCompletedReplyMessage(''), null);
});

test('convertMessageToReply keeps speaker, position and text of every text content', () => {
  const reply = zetaApi.convertMessageToReply(zetaApi.findCompletedReplyMessage(fixture('stream.sse')));
  assert.equal(reply.roomId, ROOM);
  assert.deepEqual(
    reply.contents.map((content) => [content.speaker, content.position]),
    [
      ['유즈', 'LEFT'],
      ['쿠레아', 'LEFT'],
      ['내레이터', 'NARRATOR'],
    ],
  );
});

test('pairRepliesWithPlayerLines pairs bot replies with the player line before them and skips the intro', () => {
  const { messages } = JSON.parse(fixture('messages.json'));
  const turns = zetaApi.pairRepliesWithPlayerLines(messages);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].reply.id, 'MESSAGE-7d1c2f0a-0b55-4f7e-9a51-3c2b1e0f9a10');
  assert.match(turns[0].userText, /어릴 때/);
});

test('readPlotFromRoom reads plot name and characters from the room response', () => {
  const plot = zetaApi.readPlotFromRoom({
    id: ROOM,
    plot: { id: 'P1', name: '여동생이 흡혈귀를 주워왔다', characters: [{ id: 'c1', name: '유즈', imageUrl: 'u.png' }, { id: 'c2', name: '쿠레아' }] },
  });
  assert.deepEqual(plot, {
    id: 'P1',
    name: '여동생이 흡혈귀를 주워왔다',
    imageUrl: '',
    characters: [
      { name: '유즈', imageUrl: 'u.png' },
      { name: '쿠레아', imageUrl: '' },
    ],
  });
});
