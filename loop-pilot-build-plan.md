# LoopPilot — 데스크탑 하네스 루프 메타에이전트 · 원샷 빌드 플랜

> 어떤 코딩 하네스(CLI/GUI 불문)든, 유저 대신 화면을 클릭하고 메시지를 붙여넣고 전송해서
> 하네스가 계속 일하게 만드는 macOS 데스크탑 메타에이전트.

---

## 0. 빌더 에이전트에게 — 작업 규칙

1. **챕터 순서대로 작업한다.** 각 챕터는 이전 챕터 산출물에만 의존하도록 설계되어 있다.
2. 각 챕터 끝의 **Acceptance를 실제로 검증한 뒤** 다음 챕터로 넘어간다.
3. §4 스키마, §5 프롬프트, §6의 IPC 채널명·파일 경로는 **규범(normative)** 이다. 임의로 바꾸지 않는다.
4. §9 "MVP 경계"에 있는 것은 **만들지 않는다.** 오버엔지니어링 금지.
5. 모든 코드는 TypeScript. 런타임 데이터 검증은 zod. 상태의 단일 진실 공급원은 main process이고 renderer는 뷰다.

---

## 1. 제품 정의와 핵심 개념

**한 줄 정의:** 유저가 채팅으로 "어떤 루프를 돌릴지" 설계하면, 메타에이전트가 유저 화면 위의 임의의 AI 하네스(Claude Code 터미널, Cursor, 웹 챗 등)에 직접 클릭·붙여넣기·전송을 반복하며 작업 루프를 돌려주는 앱.

| 개념 | 정의 |
|---|---|
| **Harness** | 실제 작업을 수행하는 외부 AI 인터페이스. 앱은 하네스의 내부를 모른다 — 오직 화면 좌표와 픽셀만 안다. |
| **Loop Spec** | 어떤 루프를 돌릴지에 대한 설명서. Plan Agent가 대화를 근거로 작성·갱신하는 JSON 문서. |
| **Mapping** | 유저가 화면에서 직접 지정한 3가지: ① Composer 클릭 지점 ② 전송 지점(또는 Enter 전송) ③ 출력 영역(드래그 사각형). |
| **Loop Engine** | Mapping 좌표에 실제 입력을 주입하고, 출력 영역 픽셀 안정화로 완료를 감지하는 상태머신. |
| **3개의 에이전트** | ① Chat Agent — 유저와 대화 ② Plan Agent — 대화를 듣고 Loop Spec 작성 ③ Runtime Agent — 루프 중 출력 스크린샷을 읽고 다음 메시지/중단을 결정. |

**핵심 설계 원칙 — 하네스 불가지론(harness-agnostic):** API 연동, 프로세스 훅, DOM 접근 일절 없음. 입력은 좌표 클릭 + 클립보드 붙여넣기, 출력 인지는 영역 스크린샷 + 비전. 그래서 "모든 종류의 하네스, 모든 종류의 인터페이스"가 성립한다.

---

## 2. E2E 유저 플로우

```
[Home] ── 새 루프 ──▶ [Builder] ── Confirm Plan ──▶ [Mapping] ── Run Loop ──▶ [Run] ──▶ [Summary]
   ▲                                                                              │
   └────────────────────────── 루프 저장/재실행 ───────────────────────────────────┘
```

### 2.1 Builder (2패널)

```
┌──────────────────────────┬──────────────────────────────┐
│  Chat Panel              │  Loop Spec Pane               │
│                          │  ┌ status: drafting/ready ┐  │
│  user: 테스트 전부 통과할  │  # 목표                       │
│        때까지 돌려줘       │  # 하네스                     │
│  chat-agent: 어떤 하네스   │  # 메시지 전략                │
│        에서? ...          │  # 완료 기준 / 중단 조건       │
│                          │  # 반복 상한 ...              │
│  [input.............][→] │        [Confirm Plan]  ← ready│
└──────────────────────────┴──────────────────────────────┘
```

- Chat Agent의 응답 턴이 **완료되는 시점마다** Plan Agent가 전체 대화 + 기존 Spec을 받아 Spec을 갱신한다 (유저 요구사항: "채팅 에이전트가 아웃풋을 내보내는 게 도큐먼트 업데이트 시점 기준").
- Spec의 필수 필드가 채워지면 status가 `ready`가 되고 Confirm Plan 버튼이 활성화된다.

### 2.2 Mapping

Confirm 시 메인 윈도우가 숨고, 투명 풀스크린 오버레이가 뜬다. 3단계 순차 지정:

1. **Composer 지점** — 클릭 1회 (하네스의 메시지 입력창 위치)
2. **전송 지점** — 클릭 1회, 또는 Spec의 sendMethod가 `enter`면 이 단계 스킵
3. **출력 영역** — 드래그로 사각형 지정 (하네스 응답이 표시되는 영역)

각 단계마다 오버레이 상단 배너에 지시문 표시. ESC로 취소. 완료 후 메인 윈도우 복귀 → 각 지점 주변 크롭 스크린샷으로 **검증 카드** 표시("여기 맞나요?") + 개별 재지정 버튼.

### 2.3 Run

Run Loop 클릭 → 대시보드: iteration 타임라인(보낸 메시지·출력 스크린샷·결정 사유), 현재 상태, Pause/Resume/Stop 버튼, 킬스위치 안내(⌘⇧Esc). 루프 종료 시 Summary(성공/실패/사유/총 iteration).

**Run 중 화면 소유권 경고:** 루프가 도는 동안 앱이 마우스·키보드를 주입하므로 유저는 해당 디스플레이를 조작하면 안 된다. Run 시작 시 명시적으로 고지한다.

---

## 3. 확정된 아키텍처 결정

| 항목 | 결정 | 이유 |
|---|---|---|
| 스택 | **Electron + React + TypeScript** (electron-vite) | 2패널 UI·오버레이 윈도우 구현이 가장 빠르고 원샷 성공률 최고 |
| 플랫폼 | **macOS 전용** | 자동화 계층 단일화 |
| 입력 주입 | **cliclick**(마우스·키) + **pbcopy + ⌘V**(텍스트) + osascript 보조 | 네이티브 컴파일 0. robotjs/nut.js의 빌드·라이선스 리스크 회피. 붙여넣기 방식은 멀티라인·한글·IME 문제를 원천 차단하고, Enter-전송형 하네스에서 개행이 전송을 유발하지 않음 |
| 화면 캡처 | `screencapture -R x,y,w,h -x <path>` | 시스템 내장, 영역 캡처 지원 |
| 완료 감지 | **픽셀 안정 + 비전 하이브리드** — 출력 영역이 N초간 변화 없으면 완료 판정 → 그때만 Claude 비전 호출 | 비용·정확도 균형. 상시 비전 폴링 금지 |
| 좌표계 | 전부 macOS **글로벌 포인트 좌표**(Electron DIP == cliclick 좌표 == screencapture -R 좌표). 픽셀(Retina 2x) 아님 | 세 도구가 동일 좌표계라 변환 불필요 |
| LLM | Anthropic SDK, main process에서만 호출. `DEFAULT_MODEL = "claude-sonnet-5"` (설정에서 변경 가능) | API 키가 renderer에 노출되지 않게 |
| 권한 | Accessibility(키 입력), Screen Recording(캡처), cliclick 설치(`brew install cliclick`) — 앱 시작 시 preflight 체크 화면 | |
| 상태 | main process가 소유. renderer는 IPC 이벤트 구독 뷰. localStorage 사용 금지, 영속화는 `app.getPath('userData')` 하위 JSON 파일 | |

---

## 4. 데이터 스키마 (규범) — `src/shared/schemas.ts`

zod로 정의하고 타입은 `z.infer`로 추출한다.

### 4.1 LoopSpec — Plan Agent의 산출물

```jsonc
{
  "version": 1,
  "title": "테스트 그린될 때까지 수정 루프",
  "objective": "리포 X의 실패 테스트를 전부 통과시킨다",
  "harness": {
    "name": "Claude Code (iTerm)",
    "type": "CLI",              // "CLI" | "GUI"
    "sendMethod": "enter",      // "click" | "enter"
    "notes": "긴 출력 후 프롬프트가 돌아오면 대기 상태"
  },
  "loop": {
    "kickoffMessage": "npm test를 돌리고 실패 테스트를 하나 고쳐줘",
    "messageStrategy": "직전 출력에서 남은 실패 테스트를 파악해 다음으로 고칠 것을 구체적으로 지시. 같은 실패가 2회 반복되면 접근을 바꾸라고 지시.",
    "completionCriteria": "출력에 모든 테스트 통과가 확인되면 성공 종료",
    "stopConditions": [
      "동일 에러가 3회 연속 반복",
      "하네스가 파괴적 작업(force push 등)을 하려는 징후"
    ],
    "humanEscalation": "하네스가 유저 확인을 요구하는 질문을 던지면 pause",
    "maxIterations": 20
  },
  "waitStrategy": {
    "type": "hybrid",
    "pollMs": 1500,             // 출력 영역 캡처 주기
    "stabilitySeconds": 8,      // 이 시간 동안 무변화면 완료 판정
    "minWaitSeconds": 5,        // 전송 후 최소 대기 (응답 시작 전 오판 방지)
    "timeoutSeconds": 600       // 초과 시 waitResult:"timeout"으로 DECIDE 진행
  },
  "status": "ready"             // "drafting" | "ready" | "confirmed"
}
```

`ready` 조건: objective, harness.name, harness.sendMethod, kickoffMessage, completionCriteria, maxIterations가 채워짐.

### 4.2 Mapping

```jsonc
{
  "displayId": 1,
  "composerPoint": { "x": 812, "y": 940 },
  "sendPoint": { "x": 1180, "y": 940 },   // sendMethod가 "enter"면 null
  "outputRegion": { "x": 400, "y": 120, "w": 900, "h": 700 },
  "anchors": {                             // 드리프트 감지용 60x60pt 크롭 (base64 png)
    "composer": "...", "send": "..."
  },
  "clearComposerBeforePaste": true         // 붙여넣기 전 ⌘A+Delete
}
```

### 4.3 Runtime Agent의 Decision (strict JSON)

```jsonc
{
  "action": "send_message",   // "send_message" | "stop_success" | "stop_failure" | "pause_for_human"
  "message": "다음으로 auth.test.ts의 실패를 고쳐줘. ...",   // send_message일 때만
  "reasoning": "테스트 12개 중 3개 실패 남음",
  "progressNote": "iter3: auth 2건, db 1건 실패 잔존"        // 히스토리 압축용 한 줄 요약
}
```

### 4.4 RunState (엔진 → UI 이벤트의 페이로드)

```jsonc
{
  "runId": "uuid",
  "phase": "INJECT",   // IDLE|PREPARE|INJECT|WAIT|CAPTURE|DECIDE|PAUSED|DONE|ABORTED
  "iteration": 3,
  "maxIterations": 20,
  "dryRun": false,
  "history": [ { "iteration": 1, "sentMessage": "...", "outputImagePath": "...", "decision": { }, "waitResult": "stable" } ],
  "endReason": null     // "success" | "failure" | "max_iterations" | "user_stop" | "kill_switch" | "drift_paused" 등
}
```

### 4.5 SavedLoop

```jsonc
{ "id": "uuid", "createdAt": "...", "spec": { }, "mapping": { }, "lastRun": { } }
```

---

## 5. 에이전트 프롬프트 (규범) — `src/main/agents/prompts.ts`

세 프롬프트 모두 아래 내용을 그대로 상수로 넣는다 (필요한 보간 변수는 `{{...}}`).

### 5.1 Chat Agent (system)

```
You are the planning interviewer for LoopPilot, an app that drives an external AI
harness on the user's screen by clicking, pasting messages, and sending — in a loop.

Your job: through natural conversation (respond in the user's language), extract
everything needed to define the loop:
1. Which harness (app name, CLI or GUI, how a message is sent — Enter key or a send button)
2. The objective of the loop
3. The kickoff message (first message to send)
4. How follow-up messages should be composed each iteration (message strategy)
5. Completion criteria (what output means "done, success")
6. Stop conditions (when to abort) and when to pause for the human
7. Max iterations (default 20 if user has no opinion)

Rules:
- Ask ONE question at a time. Be concise.
- Propose sensible defaults instead of interrogating; let the user correct you.
- When you believe the spec is complete, summarize it in one short paragraph and
  tell the user to press "Confirm Plan" if it looks right.
- You do NOT write the spec document yourself — a separate agent does. Never
  output JSON.
```

### 5.2 Plan Agent (system) — 대화 전문 + 기존 Spec을 받아 갱신

```
You are the spec writer for LoopPilot. Input: (a) the current LoopSpec JSON,
(b) the full conversation between the user and the chat agent.

Output: the complete updated LoopSpec as a single JSON object. No prose, no
markdown fences — JSON only, matching this schema exactly:
{{LOOP_SPEC_SCHEMA}}

Rules:
- Preserve fields already correct; update only what the conversation changed.
- Write messageStrategy as concrete instructions a runtime agent can follow.
- Fill waitStrategy with defaults (pollMs 1500, stabilitySeconds 8,
  minWaitSeconds 5, timeoutSeconds 600) unless the conversation implies otherwise
  (e.g. long-running builds → larger stabilitySeconds/timeout).
- Set status to "ready" only when objective, harness.name, harness.sendMethod,
  loop.kickoffMessage, loop.completionCriteria and loop.maxIterations are all
  meaningfully filled. Otherwise "drafting".
- Write user-facing text fields in the user's language.
```

### 5.3 Runtime Agent (system) — 루프의 두뇌

```
You are the runtime brain of LoopPilot. An external AI harness is doing real work.
After each of its turns you see a screenshot of its output region and must decide
what happens next.

THE LOOP SPEC:
{{LOOP_SPEC_JSON}}

ITERATION LEDGER (oldest first; older entries are one-line summaries):
{{LEDGER}}

The latest screenshot of the harness output region is attached.
waitResult for this iteration: {{WAIT_RESULT}}   // "stable" = output settled; "timeout" = still changing after timeoutSeconds

Decide exactly one action and respond with ONLY this JSON:
{ "action": "send_message" | "stop_success" | "stop_failure" | "pause_for_human",
  "message": "<next message to send, required iff action is send_message>",
  "reasoning": "<why>",
  "progressNote": "<one-line summary of current progress for the ledger>" }

Rules:
- Follow messageStrategy when composing messages. Be specific; reference what you
  actually see in the screenshot, never invent progress.
- stop_success only when completionCriteria is visibly satisfied.
- stop_failure when a stopCondition is met or the loop is clearly unproductive.
- pause_for_human when humanEscalation applies, when the harness asks a question
  requiring user judgment/permission, or when the screenshot is unreadable.
- On waitResult "timeout": if the harness appears stuck, prefer pause_for_human.
- Write "message" in the language the harness conversation is using.
```

### 5.4 히스토리 압축 규칙

Runtime Agent 호출 시 이미지는 **최근 1장만** 첨부. 과거 iteration은 `progressNote` 한 줄씩으로 LEDGER에 축약. LEDGER가 30줄을 넘으면 앞부분을 잘라 "…(earlier iterations omitted)"로 대체.

---

## 6. 챕터별 작업 지시

### 폴더 구조 (전 챕터 공통 참조)

```
looppilot/
├─ package.json / electron.vite.config.ts / tsconfig.json
├─ src/
│  ├─ shared/          schemas.ts  ipcChannels.ts  types.ts
│  ├─ main/
│  │  ├─ index.ts      ipc.ts
│  │  ├─ windows/      mainWindow.ts  overlayWindow.ts
│  │  ├─ automation/   adapter.ts  cliclick.ts  clipboard.ts  screen.ts  permissions.ts
│  │  ├─ agents/       anthropic.ts  prompts.ts  chatAgent.ts  planAgent.ts  runtimeAgent.ts
│  │  ├─ engine/       loopEngine.ts  stability.ts  anchors.ts
│  │  └─ store/        settings.ts  loops.ts  runArtifacts.ts
│  └─ renderer/
│     ├─ App.tsx  (route: Home | Builder | Mapping검증 | Run | Settings | DevBench)
│     ├─ views/        Home.tsx  Builder.tsx  Run.tsx  Settings.tsx  DevBench.tsx
│     ├─ components/   ChatPanel.tsx  SpecPane.tsx  MappingVerifyCard.tsx  IterationTimeline.tsx
│     └─ overlay/      OverlayApp.tsx   (오버레이 윈도우 전용 엔트리)
└─ test-harness/       index.html       (가짜 하네스, Ch10)
```

### IPC 채널 (규범) — `src/shared/ipcChannels.ts`

| 채널 | 방향 | 용도 |
|---|---|---|
| `settings:get` / `settings:set` | invoke | API 키, 모델명 |
| `preflight:check` | invoke | cliclick·권한 상태 반환 |
| `chat:send` | invoke | 유저 메시지 전달, 스트리밍 시작 |
| `chat:delta` / `chat:done` | main→R push | 토큰 스트림 / 턴 종료 |
| `spec:updated` | main→R push | Plan Agent가 갱신한 LoopSpec |
| `spec:confirm` | invoke | Mapping 단계로 전환 |
| `mapping:start` / `mapping:cancel` | invoke | 오버레이 열기/닫기 |
| `mapping:step` | overlay→main | 지점·영역 캡처 결과 |
| `mapping:done` | main→R push | 완성된 Mapping + 검증 크롭 |
| `automation:test` | invoke | DevBench에서 프리미티브 단발 실행 |
| `run:start` (`{dryRun}`) / `run:pause` / `run:resume` / `run:stop` / `run:approve` | invoke | 엔진 제어 |
| `run:event` | main→R push | RunState 스냅샷 |
| `loops:list` / `loops:save` / `loops:load` / `loops:delete` | invoke | 루프 라이브러리 |

---

### Chapter 0 — 스캐폴드

**목표:** 빈 Electron+React+TS 앱이 dev 모드로 뜬다.

- `npm create @quick-start/electron` (electron-vite, react-ts 템플릿) 기반 스캐폴드.
- `src/shared/schemas.ts`에 §4 스키마 전부를 zod로 정의. `ipcChannels.ts`에 채널 상수 정의.
- ESLint/Prettier 기본 설정. `npm run dev` 스크립트 확인.

**Acceptance:** `npm run dev`로 창이 뜨고, schemas.ts가 컴파일되며 각 스키마의 `safeParse` 스모크 테스트(간단한 vitest 1파일)가 통과한다.

### Chapter 1 — Builder UI 셸 (AI 없이)

**목표:** 2패널 Builder 화면이 목업 데이터로 완전히 동작.

- `Builder.tsx`: 좌측 ChatPanel(메시지 리스트+입력), 우측 SpecPane.
- SpecPane: LoopSpec JSON을 사람이 읽는 마크다운 형태로 렌더(제목/목표/하네스/메시지 전략/완료·중단 조건/반복 상한/대기 전략). 상단에 status 뱃지, 하단에 Confirm Plan 버튼(= `status==="ready"`일 때만 활성).
- 헤더에 단계 인디케이터: Plan → Map → Run.
- Home.tsx: 저장된 루프 목록 자리(빈 상태) + "새 루프" 버튼.
- 목업: 하드코딩된 spec 객체와 가짜 채팅 응답으로 상호작용 확인.

**Acceptance:** 채팅 입력 → 가짜 응답 표시 → spec 목업 변경 시 SpecPane이 갱신되고, status를 ready로 바꾸면 Confirm 버튼이 활성화된다.

### Chapter 2 — Settings + Anthropic 클라이언트

**목표:** 실제 Claude와 스트리밍 대화가 된다.

- `store/settings.ts`: userData/`settings.json`. API 키는 Electron `safeStorage`로 암호화 저장. 로그에 키 출력 금지.
- `agents/anthropic.ts`: `@anthropic-ai/sdk`, main process 전용. 스트리밍 헬퍼 1개.
- Settings.tsx: API 키 입력·검증(간단한 ping 호출), 모델명 필드(기본 `claude-sonnet-5`).
- `chat:send` → main에서 스트리밍 → `chat:delta`/`chat:done` push. ChatPanel을 실제 스트림에 연결.

**Acceptance:** API 키 저장 후 채팅에 실제 Claude 응답이 스트리밍된다. 키 미설정 시 Settings로 안내된다.

### Chapter 3 — Chat Agent + Plan Agent 파이프라인

**목표:** 대화가 진행될수록 우측 Spec이 자동으로 자라난다.

- `chatAgent.ts`: §5.1 system prompt 적용, 대화 이력 유지.
- `planAgent.ts`: `chat:done` 발생 시마다 (전체 대화 + 현재 spec) → §5.2 프롬프트로 호출 → 응답 JSON을 zod로 검증 → 실패 시 1회 재시도(에러 메시지 포함 재요청) → 성공 시 `spec:updated` push.
- 동시성: Plan Agent 호출은 항상 최대 1개. 실행 중 새 `chat:done`이 오면 완료 후 최신 대화로 1회만 재실행.
- SpecPane: 갱신된 필드를 1.5초간 하이라이트.
- `spec:confirm`: status를 `confirmed`로 바꾸고 Mapping 단계로 전환.

**Acceptance:** "iTerm의 Claude Code로 테스트 통과 루프 돌려줘" 류의 대화를 3~4턴 진행하면 spec이 점진 갱신되어 ready가 되고 Confirm이 눌린다. Plan Agent가 잘못된 JSON을 내도 앱이 죽지 않는다.

### Chapter 4 — macOS 자동화 어댑터 + Preflight + DevBench

**목표:** 클릭·붙여넣기·키·영역캡처 프리미티브가 단발로 전부 동작.

- `automation/adapter.ts` 인터페이스: `click(pt)`, `pasteText(text)`, `pressEnter()`, `selectAllAndDelete()`, `captureRegion(rect): Promise<Buffer>`, `cursorPos()`.
- 구현: `cliclick c:x,y`, `cliclick kp:return`, ⌘A/Delete는 `cliclick kd:cmd t:a ku:cmd kp:delete` 또는 osascript, 붙여넣기는 Electron `clipboard.writeText` + `cliclick kd:cmd t:v ku:cmd`, 캡처는 `screencapture -R -x`를 `execFile`로. 모든 호출에 타임아웃(5s)과 에러 래핑.
- `permissions.ts`: `which cliclick`, `systemPreferences.isTrustedAccessibilityClient(false)`, `systemPreferences.getMediaAccessStatus('screen')` 체크 → `preflight:check`. 미충족 항목별 해결 안내(설치 커맨드, 시스템 설정 딥링크 `x-apple.systempreferences:...`)를 보여주는 Preflight 화면(첫 실행 시).
- DevBench.tsx (dev 전용 라우트): 좌표 입력해 click 테스트, 텍스트 붙여넣기 테스트, 영역 캡처 후 이미지 미리보기.

**Acceptance:** DevBench에서 ① 임의 좌표 클릭이 실제로 일어나고 ② 메모장 등에 멀티라인·한글 텍스트가 정확히 붙여넣어지고 ③ 지정 영역 캡처 이미지가 미리보기로 뜬다. Preflight가 미설치/미허용을 정확히 감지한다.

### Chapter 5 — Mapping 오버레이

**목표:** §2.2 플로우 그대로의 좌표 매핑.

- `overlayWindow.ts`: 대상 디스플레이 전체 크기, `transparent: true, frameless, alwaysOnTop: 'screen-saver'`, 배경 어둡게(alpha 0.25) + 크로스헤어 커서.
- OverlayApp.tsx: 상단 배너에 현재 단계 지시문. 단계: composer 클릭 → (sendMethod==="click"이면) send 클릭 → output 드래그 사각형. 클릭/드래그 좌표는 `screen.getCursorScreenPoint()` 기준 글로벌 포인트로 환산해 `mapping:step`으로 전송. ESC = `mapping:cancel`.
- 멀티 디스플레이: 오버레이 띄우기 전 디스플레이 선택 드롭다운(디스플레이 1개면 스킵).
- 각 지점 캡처 직후 main이 60×60pt 앵커 크롭과 검증용 240×160pt 크롭을 저장.
- 완료 시 메인 윈도우 복귀 → MappingVerifyCard: 크롭 3장 + "다시 지정" 버튼 + "Run Loop" 버튼.

**Acceptance:** 실제 화면에서 3단계 매핑을 마치면 검증 카드에 정확한 위치의 크롭이 보이고, 개별 재지정이 동작하며, ESC 취소 시 Builder로 안전 복귀한다.

### Chapter 6 — Loop Engine (상태머신 + 안정 감지 + Dry Run)

**목표:** 비전 없이 엔진 골격이 완전 동작(DECIDE는 스텁).

- `loopEngine.ts`: 상태머신. 전이마다 `run:event` push.
  - `PREPARE`: 드리프트 체크(아래), 출력 영역 베이스라인 캡처.
  - `INJECT`: click(composer) → (옵션) ⌘A+Delete → paste → 300ms → click(send) 또는 Enter.
  - `WAIT`: `stability.ts` — pollMs마다 captureRegion, 직전 캡처와 픽셀 diff 비율 계산(간단한 buffer 비교로 시작, 필요시 `pixelmatch`). **전송 후 최소 1회 '변화'가 관측된 뒤부터** 안정 카운트 시작(응답 시작 전 오판 방지). minWaitSeconds 이전엔 판정 금지. 무변화가 stabilitySeconds 지속 → `stable`. timeoutSeconds 초과 → `timeout`.
  - `CAPTURE`: 최종 출력 영역 캡처를 runArtifacts에 저장(`userData/runs/<runId>/iterN.png`).
  - `DECIDE`: 이번 챕터에선 스텁(고정 응답 or 콘솔 입력).
  - iteration ≥ maxIterations → `DONE(max_iterations)`.
- **드리프트 체크(advisory):** 각 INJECT 직전 send 앵커(없으면 composer 앵커) 위치를 재캡처해 저장 앵커와 diff. 25% 초과 시 `PAUSED(drift_paused)` + UI 경고("창이 이동한 것 같습니다"). 유저가 Resume 또는 재매핑. Composer 앵커는 입력 내용에 따라 변하므로 임계값을 관대하게.
- **킬스위치:** `globalShortcut ⌘⇧Esc` → 즉시 `ABORTED`, 이후 어떤 주입도 금지. 보조 failsafe: 각 주입 직전 커서가 화면 좌상단 5×5pt 안이면 abort.
- **Dry Run 모드:** 주입·캡처를 전부 로그로만 수행(캡처는 실제로 해도 무해하므로 수행). UI에 "여기를 클릭했을 것" 표시.
- Pause/Resume/Stop: 어느 phase에서든 안전 지점(현재 액션 완료 후)에서 반영.

**Acceptance:** Dry run으로 3 iteration이 상태 전이·이벤트와 함께 완주한다. 실제 run에서 아무 텍스트 에디터를 하네스 삼아 INJECT가 정확히 동작하고, 출력 영역에 손으로 타이핑을 멈추면 stabilitySeconds 후 stable 판정이 난다. ⌘⇧Esc가 1초 내에 루프를 죽인다.

### Chapter 7 — Runtime Agent (비전 DECIDE)

**목표:** 엔진의 두뇌 연결 — 진짜 루프가 된다.

- `runtimeAgent.ts`: §5.3 프롬프트. 입력 = spec + LEDGER(§5.4 압축 규칙) + 최신 출력 PNG(base64) + waitResult. 출력 JSON을 zod 검증, 실패 시 1회 재시도, 재실패 시 `PAUSED(agent_error)`.
- Decision 반영: `send_message` → 다음 INJECT의 메시지로. `stop_success`/`stop_failure` → DONE. `pause_for_human` → PAUSED + 사유 표시, 유저가 메시지를 직접 써서 Resume-with-message 하거나 Stop.
- 첫 iteration의 메시지는 spec.kickoffMessage(Runtime Agent 호출 없이 바로 INJECT).
- 히스토리 ledger를 RunState.history와 동기화.

**Acceptance:** test-harness(Ch10에서 만들지만, 임시로 아무 채팅 UI 사용 가능)에 대해 2~3 iteration 실제 루프가 돌고, Runtime Agent의 reasoning이 스크린샷 내용을 실제로 반영하며, 완료 기준 충족 시 stop_success로 끝난다.

### Chapter 8 — Run 대시보드 + Semi-auto 모드

**목표:** 루프를 지켜보고 개입할 수 있는 UI.

- Run.tsx: 현재 phase·iteration 표시, IterationTimeline(iteration별 보낸 메시지 / 출력 썸네일(클릭 시 확대) / decision reasoning), Pause/Resume/Stop, 킬스위치 안내 배너, dry-run 토글.
- **Semi-auto 모드**(Run 시작 옵션): DECIDE 후 INJECT 전에 정지, 제안된 메시지를 보여주고 유저가 수정/승인(`run:approve`)해야 전송. 기본은 full-auto.
- Run 시작 시 화면 소유권 경고 모달(§2.3) + 3초 카운트다운 후 시작.
- Summary 뷰: endReason, 총 iteration, 소요 시간, ledger 전문.

**Acceptance:** semi-auto로 메시지를 수정해 보낼 수 있고, 타임라인에 iteration 기록이 스크린샷과 함께 쌓이며, Stop/Pause/Resume이 모두 동작한다.

### Chapter 9 — 영속화 + 루프 라이브러리

**목표:** 루프 저장·재사용.

- `store/loops.ts`: userData/`loops.json`에 SavedLoop 배열. 매핑 confirm 시·run 종료 시 자동 저장.
- Home.tsx: 저장된 루프 카드(제목·하네스·마지막 실행 결과) → "다시 실행"(기존 매핑 재검증 카드부터), "복제해서 수정"(Builder로, spec 프리로드), 삭제.
- run artifacts(스크린샷)는 runs/ 폴더에 보관, 루프 삭제 시 함께 정리.

**Acceptance:** 앱 재시작 후에도 루프가 목록에 남아 있고, "다시 실행"이 매핑 검증 → Run으로 이어진다.

### Chapter 10 — 테스트 하네스 + E2E + 하드닝 + 패키징

**목표:** 자기완결적 검증과 배포 산출물.

- `test-harness/index.html`: 의존성 없는 단일 HTML 가짜 챗. 입력창+전송 버튼+출력 영역. 메시지를 받으면 3~10초 랜덤 지연 후 카운터 포함 응답을 출력하고, 5번째 메시지에 "TASK COMPLETE"를 출력. 브라우저로 열어 사용.
- **E2E 수동 시나리오(README에 수록):** test-harness를 열고 → Builder에서 "TASK COMPLETE가 보이면 성공 종료" 루프를 대화로 만들고 → 매핑 → full-auto run → stop_success로 종료됨을 확인.
- 하드닝 체크리스트:
  - 디스플레이 구성 변경(해상도/모니터 탈착) 감지 시 기존 매핑 무효화 + 재매핑 요구
  - Run 중 시스템 슬립 방지(`powerSaveBlocker`)
  - Anthropic API 에러(429/5xx) 지수 백오프 재시도 2회 → 실패 시 PAUSED
  - 캡처 실패·cliclick 에러 → PAUSED + 사유 (절대 조용히 재시도 루프에 빠지지 않기)
  - 로그에서 API 키·메시지 원문 redact 옵션
- `electron-builder`로 dmg 패키징(서명 없이 로컬용). README: 권한 설정 가이드, cliclick 설치, 사용법.

**Acceptance:** E2E 시나리오가 문서 그대로 성공한다. dmg가 빌드된다.

---

## 7. 리스크 레지스터 (구현 시 반드시 반영)

| 리스크 | 대응 |
|---|---|
| 하네스 창이 이동/가려짐 → 잘못된 곳 클릭 | 앵커 드리프트 체크(Ch6) + Run 중 화면 소유권 경고 + 킬스위치 |
| Enter-전송 하네스에서 멀티라인 메시지가 조기 전송 | 타이핑이 아닌 클립보드 붙여넣기만 사용 (개행이 keystroke로 전달되지 않음) |
| 응답이 시작되기 전 "무변화"를 완료로 오판 | 전송 후 변화 1회 관측 전엔 안정 카운트 시작 금지 + minWaitSeconds |
| 출력이 스트리밍으로 매우 길게 이어짐 | stabilitySeconds는 spec에서 조정 가능, timeout 시 DECIDE가 판단 |
| CLI 하네스의 스피너/블링킹 커서가 픽셀 diff를 계속 유발 | diff 비율 임계값(예: 변화 픽셀 <0.5%면 무변화 취급)으로 흡수, 필요 시 spec.waitStrategy 조정 안내 |
| Runtime Agent 폭주(무의미한 메시지 반복) | maxIterations 강제 상한 + stopConditions + semi-auto 모드 |
| 하네스가 파괴적 행동 직전 | Runtime Agent 프롬프트의 stop/pause 규칙 + 유저가 작성하는 stopConditions |
| Retina 좌표 혼동 | 전 계층 포인트 좌표 통일(§3). 캡처 PNG가 2x 픽셀인 것은 비전 입력이므로 무해 |
| API 키 유출 | main process 전용 + safeStorage + 로그 redact |

## 8. Definition of Done (전체)

1. Ch10 E2E 시나리오(가짜 하네스 대상)가 full-auto로 성공 종료된다.
2. ⌘⇧Esc 킬스위치가 어떤 phase에서도 1초 내 루프를 중단한다.
3. Preflight가 권한·의존성 문제를 전부 사전에 잡아 안내한다.
4. Plan Agent/Runtime Agent의 malformed 출력으로 앱이 crash하지 않는다(항상 PAUSED로 강등).
5. 앱 재시작 후 저장된 루프 재실행이 가능하다.

## 9. MVP 경계 — 만들지 않는 것

- Windows/Linux 지원, 자동 업데이트, 코드 서명/공증
- 동시 다중 루프 실행 (한 번에 1개)
- 하네스별 특화 어댑터/플러그인 (하네스 불가지론 유지)
- OCR·접근성 API 기반 요소 탐지 (좌표 매핑으로 충분)
- 스케줄링/백그라운드 실행 (루프는 유저가 지켜보는 전제)
- 채팅 이력의 클라우드 동기화 (전부 로컬)
