# 제타 캐릭터 기억 도감

제타(zeta-ai.io) 웹에서 동작하는 크롬 익스텐션이다. 캐릭터와 대화하면서 캐릭터가 스스로 밝힌 과거, 취향, 속마음 같은 "기억"을 끌어내면 캐릭터별 도감 칸이 하나씩 열린다. 열린 칸 수에 따라 관계 로드맵(첫 만남 → 알아가는 중 → 가까운 사이 → 도감 완성)이 진행된다.

![대화 후 칸이 열린 모습](docs/screenshots/03-unlock-after-message.png)

## 기획 의도

캐릭터의 외형, 성격, 배경에 끌려 대화를 시작하는 사람이 많다. 하지만 관계를 오래 이어가려면 캐릭터가 나를 알아가는 것만큼 나도 캐릭터를 하루하루 알아가야 한다. 모니터 너머의 대화만으로는 지금까지 무엇을 알게 됐고 무엇을 아직 모르는지가 잘 보이지 않는다. 그래서 캐릭터의 이야기를 도감과 로드맵으로 만들고, 대화로 빈칸을 채우며 성취감을 느끼도록 게이미피케이션했다. 대략적인 배경만 알던 캐릭터와 대화해 숨은 이야기를 끄집어내면 그 기억이 도감에 남는다.

## 기능

- **도감 패널**: 대화방 오른쪽 빈 공간에 고정된다. 플롯 이름, 캐릭터 탭(아바타, 열린 칸 수), 관계 로드맵 진행 막대, 6개 칸(과거, 좋아하는 것, 싫어하는 것, 속마음, 관계, 꿈)을 보여 준다. 화면이 좁으면 접힌 상태로 시작한다.
- **자동 해금**: 캐릭터가 답할 때마다 답변에서 기억 조각을 찾아 해당 칸을 연다. 새 칸이 열리면 알림이 뜬다.
- **원문 대조 검증**: 기억 조각에는 근거 원문(evidence)이 붙는다. 근거 원문이 그 캐릭터(또는 내레이터)의 실제 답변에 그대로 없으면 저장하지 않는다.
- **물어보기**: 잠긴 칸의 "물어보기"를 누르면 그 칸에 맞는 질문이 채팅 입력창에 채워진다. 자동 전송은 하지 않는다.
- **지난 대화에서 찾기**: 익스텐션을 설치하기 전에 나눈 대화(제타가 불러온 최근 메시지)에서도 기억을 찾는다.
- **저장 유지**: 도감은 플롯 단위로 `chrome.storage.local`에 저장되어 새로고침이나 브라우저 재시작 후에도 남는다.
- **추출 방식 선택**: 기본은 API 키가 필요 없는 규칙 기반 추출이다. 설정에서 LLM(Gemini, OpenAI, Anthropic) 추출로 바꿀 수 있다.

| 첫 방문 | 물어보기 | 새로고침 후 유지 | 지난 대화에서 찾기 |
| --- | --- | --- | --- |
| ![](docs/screenshots/01-panel-first-visit.png) | ![](docs/screenshots/02-ask-fills-input.png) | ![](docs/screenshots/04-kept-after-reload.png) | ![](docs/screenshots/05-backfill-history.png) |

## 설치

빌드 단계가 없다. 저장소의 `extension/` 폴더를 그대로 불러온다.

1. 이 저장소를 내려받는다.
   ```bash
   git clone <저장소 URL>
   ```
2. Chrome에서 `chrome://extensions`를 연다.
3. 오른쪽 위 **개발자 모드**를 켠다. 개발자 모드가 꺼져 있으면 압축 해제된 익스텐션이 비활성화된다.
4. **압축해제된 확장 프로그램을 로드합니다**를 누르고 저장소 안의 `extension/` 폴더를 선택한다.
5. 제타(https://zeta-ai.io)에 로그인한 뒤 대화방(`/ko/rooms/...`)을 연다. 이미 열어 둔 탭이 있으면 새로고침한다.

## 사용법

1. 대화방을 열면 오른쪽에 "기억 도감" 패널이 나타난다. 캐릭터 탭을 눌러 캐릭터를 바꾼다.
2. 평소처럼 대화한다. 캐릭터가 자기 이야기를 하면 해당 칸이 열리고 알림이 뜬다.
3. 어떤 이야기를 꺼내야 할지 모르겠으면 잠긴 칸의 **물어보기**를 누른다. 입력창에 질문이 채워지면 다듬어서 보낸다.
4. 설치 전에 나눈 대화가 있으면 **지난 대화에서 찾기**를 누른다.
5. 패널의 **접기**로 패널을 작은 버튼으로 줄일 수 있다.

## 설정 (선택)

패널의 **설정** 또는 툴바의 익스텐션 아이콘을 누르면 설정 페이지가 열린다.

![설정 페이지](docs/screenshots/06-options.png)

| 항목 | 설명 |
| --- | --- |
| 기억 추출 방식 | 규칙 기반(기본) 또는 LLM |
| 제공자 | Google Gemini(OpenAI 호환 엔드포인트), OpenAI, Anthropic |
| API 키 | 이 브라우저의 `chrome.storage.local`에만 저장되고 선택한 제공자 API로만 전송된다 |
| 모델 | 비워 두면 기본값을 쓴다 (`gemini-2.5-flash`, `gpt-4.1-mini`, `claude-haiku-4-5`) |

LLM 방식은 답변 하나당 최대 3개의 기억 조각을 JSON으로 받고, 근거 원문 대조를 통과한 조각만 저장한다. LLM 호출이 실패하면 그 답변은 규칙 기반으로 처리하고 패널에 오류를 표시한다.

## 동작 구조

제타의 채팅 화면은 `frame.pingpong.ai`의 cross-origin iframe 안에 그려지므로 최상위 페이지에서 메시지 DOM을 읽을 수 없다. 대신 최상위 페이지가 `api.zeta-ai.io`를 `window.fetch`로 호출한다는 점을 이용해, 페이지의 MAIN world에서 fetch를 감싸 응답 사본을 읽는다.

```mermaid
flowchart LR
  subgraph page["zeta-ai.io (최상위 페이지)"]
    hook["content/hook.js<br/>MAIN world<br/>fetch 응답 clone"]
    content["content/content.js<br/>isolated world<br/>도감 패널(Shadow DOM)"]
  end
  subgraph frame["frame.pingpong.ai (채팅 iframe)"]
    framejs["content/frame.js<br/>입력창 채우기"]
  end
  bg["background.js<br/>추출 → 검증 → 저장"]
  store[("chrome.storage.local<br/>codex:{plotId}")]
  llm["LLM API (선택)"]

  hook -- "window.postMessage<br/>방 정보·지난 메시지·SSE 답변" --> content
  content -- "extract 요청" --> bg
  bg -- "ruleExtract 또는 LLM" --> llm
  bg -- "verifyFragment 통과분만" --> store
  store -- "storage.onChanged" --> content
  content -- "ask" --> bg
  bg -- "tabs.sendMessage" --> framejs
```

| 파일 | 역할 |
| --- | --- |
| `extension/manifest.json` | MV3 설정. 콘텐츠 스크립트 3종, 서비스 워커, 설정 페이지 |
| `extension/content/hook.js` | `document_start`에 MAIN world에서 `window.fetch`를 감싼다. 방 정보(`GET /v1/rooms/{id}`), 지난 메시지(`GET /v1/rooms/{id}/messages`), 플레이어 페르소나(`GET .../user-personas/selected`), 답변 스트림(`POST /v1/rooms/{id}/messages/stream`) 응답을 `clone()`해서 콘텐츠 스크립트로 넘긴다. 원래 응답은 건드리지 않는다 |
| `extension/content/content.js`, `panel.css` | hook 메시지를 해석하고 서비스 워커에 추출을 요청한다. Shadow DOM 패널을 그린다 |
| `extension/content/frame.js` | 채팅 iframe 안에서 React가 관리하는 `textarea[name="message"]`에 질문을 채운다 |
| `extension/background.js` | 추출기 실행, 검증, 저장을 한 곳에서 순서대로 처리한다 |
| `extension/shared/codex.js` | 카테고리, 관계 단계, `verifyFragment`, `isDuplicate`, `mergeFragments`, `markSeen`, `replyCharacters` |
| `extension/shared/zeta.js` | 제타 API 경로 판별, SSE 파싱(`CHAT_COMPLETE`만 사용), 메시지 형식 변환 |
| `extension/shared/extract.js` | 규칙 기반 추출기, LLM 프롬프트와 제공자별 요청 형식 |
| `extension/options/` | 설정 페이지 |
| `test/` | `node --test` 단위 테스트와 실제 응답 형식의 fixture |

`shared/` 파일은 콘텐츠 스크립트, 서비스 워커(`importScripts`), Node 테스트(`require`)에서 같은 코드를 그대로 쓴다.

### 저장 형식

```js
// chrome.storage.local
{
  "codex:{plotId}": {
    plotId, plotName,
    characters: { "유즈": { name, imageUrl, fragments: [{ character, category, fact, evidence, roomId, messageId, at }] } },
    seen: ["MESSAGE-..."]          // 이미 처리한 답변 id (중복 추출 방지, 최근 500개)
  },
  "room:{roomId}": "{plotId}",     // 새로고침 직후 API 응답 전에도 도감을 그리기 위한 연결
  "settings": { mode, provider, apiKey, model }
}
```

### 규칙 기반 추출

캐릭터 본인 대사에서 `*행동 묘사*`를 뺀 문장을 카테고리 키워드로 분류하고, 그 문장 자체를 fact와 근거 원문으로 쓴다. 질문으로 끝나는 문장과 다른 캐릭터 이름이 들어간 문장(관계 칸 제외)은 건너뛰고, "~했잖아"처럼 함께 겪은 일을 떠올리는 말투는 과거로 본다. 답변 하나당 최대 2개이며 아직 잠긴 칸을 먼저 고른다.

## 테스트

Node.js 20 이상이 필요하다. 외부 패키지는 쓰지 않는다.

```bash
node --test test/
# 또는
npm test
```

테스트는 `verifyFragment`(실제 답변에 없는 근거 거부, 다른 캐릭터 대사 거부, 내레이터 근거 허용), 규칙 기반 추출, `mergeFragments`와 중복 판정, SSE 파싱, 지난 메시지 정리를 다룬다. fixture(`test/fixtures/`)는 실제 제타 응답 형식을 따른다.

## 한계

- 규칙 기반 추출은 키워드에 의존하므로 주어가 생략된 문장을 잘못 분류할 수 있다. 예를 들어 유즈가 쿠레아에 대해 "피 냄새도 좋고, 불고기 먹을 때도 좋아하고..."라고 말하면 유즈의 "좋아하는 것"으로 저장된다. LLM 방식은 화자와 대상을 구분하도록 지시한다.
- 근거 원문 대조는 지어낸 기억을 막지만, 분류가 맞는지까지 보장하지는 않는다.
- 제타 웹의 API 경로나 응답 형식이 바뀌면 `shared/zeta.js`를 고쳐야 한다.
- 실제 제타 방에서는 규칙 기반 방식으로 확인했다. LLM 방식은 요청 형식과 응답 파싱을 단위 테스트로만 확인했다.
