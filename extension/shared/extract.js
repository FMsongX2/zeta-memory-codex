// Turns one character reply into candidate memory fragments.
// Two extractors: keyword rules (default, offline) and an LLM prompt (optional, needs a key).
// Every candidate still goes through ZMC.verifyFragment before it is stored.
// Loaded as a classic script (service worker, options page) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codex = root.ZMC && root.ZMC.verifyFragment ? root.ZMC : require('./codex.js');

  const RULE_LIMIT = 2;
  const LLM_LIMIT = 3;
  const MIN_SENTENCE_LENGTH = 6;

  // Checked in this order; a sentence gets the first category whose keyword it contains.
  const KEYWORDS = [
    ['secret', ['비밀', '사실은', '사실 나', '아무한테도', '솔직히', '털어놓', '말 못', '숨기']],
    ['dream', ['꿈', '언젠가', '나중에', '하고 싶', '되고 싶', '가보고 싶', '소원', '바라는']],
    ['dislikes', ['싫어', '싫은', '질색', '무서워', '무서운', '못 참', '짜증', '안 좋아']],
    ['likes', ['좋아해', '좋아하', '제일 좋', '최고야', '즐겨', '맛있', '빠져 있']],
    ['past', ['어릴 때', '어렸을', '초등학교', '중학교', '고등학교', '예전에', '옛날', '시절', '처음 만났', '했었', '였었', '기억나']],
    ['bond', ['우리 사이', '가족', '소중', '고마워', '믿어', '함께', '곁에', '지켜줄', '약속']],
  ];

  // Dialogue sentences of a reply text, without *action* parts. Each sentence is a
  // contiguous piece of the original text so it can serve as its own evidence.
  function sentences(text) {
    const out = [];
    for (const chunk of String(text || '').split(/\*[^*]*\*/)) {
      for (const piece of chunk.split(/(?<=[.!?…~])\s+|\n+/)) {
        const sentence = piece.replace(/^["“”'‘’\s-]+|["“”'‘’\s]+$/g, '').trim();
        if (sentence.length >= MIN_SENTENCE_LENGTH) out.push(sentence);
      }
    }
    return out;
  }

  // "들켰잖아", "했잖아": a past-tense syllable (final ㅆ) before 잖아 recalls a memory both sides share.
  function recallsSharedPast(sentence) {
    for (let i = sentence.indexOf('잖아'); i > 0; i = sentence.indexOf('잖아', i + 1)) {
      const code = sentence.charCodeAt(i - 1) - 0xac00;
      if (code >= 0 && code <= 11171 && code % 28 === 20) return true;
    }
    return false;
  }

  function categoryOf(sentence) {
    for (const [category, words] of KEYWORDS) {
      if (words.some((w) => sentence.includes(w))) return category;
    }
    return recallsSharedPast(sentence) ? 'past' : null;
  }

  // Sentences that say something about the speaker: questions ask instead of reveal, and a
  // sentence naming another character is usually about that character (except for "관계").
  function aboutSpeaker(sentence, category, otherNames) {
    if (/[?？]$/.test(sentence)) return false;
    return category === 'bond' || !otherNames.some((n) => sentence.includes(n));
  }

  // Keyword extractor: the sentence the character said is both the fact and the evidence.
  // Pages that are still locked are preferred so a turn moves the codex forward.
  function ruleExtract(reply, characterNames, entry) {
    const candidates = [];
    for (const content of reply.contents) {
      if (!characterNames.includes(content.speaker)) continue;
      const known = (entry && entry.characters[content.speaker]) || { fragments: [] };
      const unlocked = new Set(codex.unlockedCategories(known));
      const otherNames = characterNames.filter((n) => n !== content.speaker);
      for (const sentence of sentences(content.text)) {
        const category = categoryOf(sentence);
        if (!category || !aboutSpeaker(sentence, category, otherNames)) continue;
        const fact = sentence.length > 80 ? sentence.slice(0, 79) + '…' : sentence;
        const fragment = { character: content.speaker, category, fact, evidence: sentence };
        if (codex.isDuplicate(fragment, known.fragments)) continue;
        candidates.push({ fragment, fresh: !unlocked.has(category) });
      }
    }
    candidates.sort((a, b) => Number(b.fresh) - Number(a.fresh));
    const picked = [];
    const used = new Set();
    for (const { fragment } of candidates) {
      const key = `${fragment.character}:${fragment.category}`;
      if (used.has(key)) continue;
      used.add(key);
      picked.push(fragment);
      if (picked.length === RULE_LIMIT) break;
    }
    return picked;
  }

  const PROVIDERS = {
    gemini: {
      label: 'Google Gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      model: 'gemini-2.5-flash',
    },
    openai: { label: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4.1-mini' },
    anthropic: { label: 'Anthropic', url: 'https://api.anthropic.com/v1/messages', model: 'claude-haiku-4-5' },
  };

  const SYSTEM_PROMPT = [
    '너는 롤플레이 채팅에서 캐릭터가 자기 자신에 대해 밝힌 "기억 조각"을 찾는 도우미다.',
    '규칙:',
    '- 캐릭터가 대사나 서술로 스스로 밝힌 사실만 고른다: 과거의 일, 취향, 싫어하는 것, 속마음, 다른 인물과의 관계, 꿈.',
    '- 지금 장면의 행동·표정 묘사(*...* 부분)나 순간적인 감정은 고르지 않는다.',
    '- evidence 에는 답변 원문에서 근거가 되는 구절을 한 글자도 바꾸지 말고 그대로 복사한다.',
    '- fact 는 캐릭터 이름을 주어로 한 한 문장 요약이며 80자 이내다.',
    `- 한 답변에서 최대 ${LLM_LIMIT}개까지 고르고, 이미 아는 사실과 같은 내용은 제외한다. 없으면 빈 배열.`,
    '- JSON 만 출력한다: {"fragments":[{"character":"","category":"","fact":"","evidence":""}]}',
  ].join('\n');

  function buildPrompt({ reply, characterNames, userText, known }) {
    const categories = codex.CATEGORIES.map((c) => `- ${c.id}: ${c.label} (${c.hint})`).join('\n');
    const knownLines = (known || []).map((f) => `- ${f.character} / ${f.category}: ${f.fact}`).join('\n') || '- 없음';
    const label = (c) => (c.position === 'NARRATOR' || !c.speaker ? '내레이션' : c.speaker);
    const transcript = reply.contents.map((c) => `[${label(c)}] ${c.text}`).join('\n\n');
    const user = [
      `캐릭터: ${characterNames.join(', ')}`,
      `category 값:\n${categories}`,
      `이미 아는 사실:\n${knownLines}`,
      `플레이어의 말:\n${userText || '(없음)'}`,
      `캐릭터의 답변:\n${transcript}`,
    ].join('\n\n');
    return { system: SYSTEM_PROMPT, user };
  }

  // Models sometimes wrap JSON in a code fence or add a sentence around it.
  function parseFragments(text) {
    const raw = String(text || '');
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end < start) throw new Error('응답에 JSON이 없습니다');
    const data = JSON.parse(raw.slice(start, end + 1));
    if (!Array.isArray(data.fragments)) throw new Error('응답 JSON에 fragments 배열이 없습니다');
    return data.fragments.slice(0, LLM_LIMIT);
  }

  // Request for the selected provider. Gemini and OpenAI share the chat-completions shape.
  function llmRequest(settings, prompt) {
    const provider = PROVIDERS[settings.provider];
    if (!provider) throw new Error(`알 수 없는 제공자: ${settings.provider}`);
    const model = settings.model || provider.model;
    if (settings.provider === 'anthropic') {
      return {
        url: provider.url,
        headers: {
          'content-type': 'application/json',
          'x-api-key': settings.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: { model, max_tokens: 1024, system: prompt.system, messages: [{ role: 'user', content: prompt.user }] },
      };
    }
    return {
      url: provider.url,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.apiKey}` },
      body: {
        model,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        response_format: { type: 'json_object' },
      },
    };
  }

  function llmResponseText(provider, data) {
    if (provider === 'anthropic') return (data.content || []).map((c) => c.text || '').join('');
    return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  }

  const api = { KEYWORDS, PROVIDERS, sentences, categoryOf, ruleExtract, buildPrompt, parseFragments, llmRequest, llmResponseText };
  root.ZMC = Object.assign(root.ZMC || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
