// Loads the recorded Zeta responses in test/fixtures/ in the shape the extension uses.
// Not a test file itself (index.js only loads *.test.js).
const fs = require('node:fs');
const path = require('node:path');
const zetaApi = require('../extension/shared/zetaApi.js');

// The two women in the test room and the player's persona.
const CHARACTER_NAMES = ['유즈', '쿠레아'];
const PLAYER_NAME = '하정';

function readFixture(fileName) {
  return fs.readFileSync(path.join(__dirname, 'fixtures', fileName), 'utf8');
}

// A finished reply from a recorded SSE stream: 유즈 speaks, 쿠레아 only acts, the narrator adds a line.
const streamedReply = zetaApi.convertMessageToReply(zetaApi.findCompletedReplyMessage(readFixture('stream.sse')));

// The four bot replies of the real test room, each with the player line before it.
function loadRealRoomTurns() {
  const { messages } = JSON.parse(readFixture('history-real.json'));
  return zetaApi.pairRepliesWithPlayerLines(messages);
}

// A reply with one line by one speaker.
function replyWithOneLine(speaker, text) {
  return { id: 'M', roomId: 'R', contents: [{ speaker, position: 'LEFT', text }] };
}

module.exports = { CHARACTER_NAMES, PLAYER_NAME, readFixture, streamedReply, loadRealRoomTurns, replyWithOneLine };
