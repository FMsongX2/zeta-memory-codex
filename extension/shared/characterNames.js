// Matches the names a reply or a model uses to the characters of the plot, so one character
// does not split into several ("미시마 히카리", "히카리 언니", "히카리") and a fact about her is
// not dropped as an unknown character. The plot's names are the canonical ones.
// Loaded as a classic script (service worker, content scripts, side panel) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');

  // Titles Korean speakers put after a name, with or without a space. Only stripped when what
  // is left is a known name, so a character really called "지양" stays "지양".
  const TITLE_SUFFIXES = ['언니', '오빠', '누나', '선배', '씨', '님', '형', '쨩', '짱', '양', '군'];
  // How a model may refer to the player instead of the persona name.
  const PLAYER_ALIASES = ['플레이어', '유저', '사용자', 'user', 'User', 'Guest', 'guest', '{{user}}', '나'];

  function trimName(name) {
    return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  }

  // "히카리 언니" -> "히카리", "하은아" -> "하은", "유리야" -> "유리". A vocative only counts when it
  // fits the name's last syllable (아 after a final consonant, 야 after a vowel), so a
  // different character "유리아" is not read as "유리" called by name.
  function listNameWithoutSuffix(name) {
    const candidates = [];
    for (const suffix of TITLE_SUFFIXES) {
      if (name.length > suffix.length && name.endsWith(suffix)) candidates.push(name.slice(0, -suffix.length).trim());
    }
    const base = name.slice(0, -1);
    if (base && codexRules.nameWithParticle(base, '야', '아') === name) candidates.push(base);
    if (base && codexRules.nameWithParticle(base, '', '이') === name) candidates.push(base);
    return candidates;
  }

  // name: as written by the reply or the model. knownNames: the plot's characters (and any
  // met before). userName: the player's persona in this room, '' if unknown.
  // Returns the matching known name, the persona name for the player, or the trimmed name
  // itself when nothing matches (a new character, or someone outside the codex).
  function resolveCharacterName(name, knownNames, userName) {
    const trimmed = trimName(name);
    if (!trimmed) return '';
    const known = (knownNames || []).filter(Boolean);
    const isKnown = (candidate) => known.includes(candidate);
    const isPlayer = (candidate) => Boolean(userName) && candidate === userName;
    if (isKnown(trimmed) || isPlayer(trimmed)) return trimmed;
    if (userName && PLAYER_ALIASES.includes(trimmed)) return userName;

    const withoutSuffix = listNameWithoutSuffix(trimmed);
    const knownWithoutSuffix = withoutSuffix.find((candidate) => isKnown(candidate) || isPlayer(candidate));
    if (knownWithoutSuffix) return knownWithoutSuffix;

    // Family name + given name ("미시마 히카리"): the known name among its words.
    const words = [trimmed, ...withoutSuffix].flatMap((candidate) => candidate.split(' '));
    return words.find(isKnown) || words.find(isPlayer) || trimmed;
  }

  // A reply whose speaker labels use the plot's names, for when Zeta labels a line with a
  // variant of a character's name. Narrator lines are left as they are.
  function alignReplySpeakers(reply, knownNames) {
    return {
      ...reply,
      contents: reply.contents.map((content) =>
        content.position === 'NARRATOR' || !content.speaker ? content : { ...content, speaker: resolveCharacterName(content.speaker, knownNames, '') },
      ),
    };
  }

  const api = { resolveCharacterName, alignReplySpeakers };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.characterNames = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
