# LoopPilot

어떤 코딩 하네스(CLI/GUI 불문)든, 유저 대신 화면을 클릭하고 메시지를 붙여넣고 전송해서
하네스가 계속 일하게 만드는 **macOS 데스크탑 메타에이전트**.

유저가 채팅으로 "어떤 루프를 돌릴지" 설계하면(Plan), 화면에서 입력창·전송 버튼·출력 영역을
지정하고(Map), LoopPilot이 좌표 클릭 + 클립보드 붙여넣기 + 영역 스크린샷 + 비전 모델으로
작업 루프를 돌립니다(Run). API 연동·프로세스 훅·DOM 접근이 전혀 없는 **하네스 불가지론**
설계라 Claude Code 터미널, Cursor, 웹 챗 등 무엇이든 대상이 됩니다.

## 요구 사항

- macOS (Apple Silicon/Intel)
- [cliclick](https://github.com/BlueM/cliclick): `brew install cliclick`
- OpenAI API 키

## 설치 및 실행

```bash
npm install
npm run dev        # 개발 모드
npm run build:mac  # dmg 패키징 (서명 없음, 로컬용)
```

### 권한 설정 (필수)

첫 실행 시 Preflight 화면이 미충족 항목을 안내합니다.

1. **cliclick** — `brew install cliclick`
2. **손쉬운 사용(Accessibility)** — 시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용에서
   LoopPilot(개발 모드에서는 Electron)을 허용. 키 입력 주입에 필요합니다.
3. **화면 기록(Screen Recording)** — 같은 경로의 화면 기록에서 허용. 출력 영역 캡처에 필요합니다.
4. **API 키** — 앱 우측 상단 ⚙︎ Settings에서 OpenAI API 키 저장(safeStorage로 암호화 저장,   기본 모델 `gpt-5.5`, 프로젝트에 접근 권한이 없으면 Settings에서 `gpt-5.1` 등으로 변경 가능).

## 사용법

1. **Plan** — Home에서 "새 루프" → 좌측 채팅으로 무엇을 어떤 하네스에서 돌릴지 대화.
   우측 Loop Spec 문서가 대화를 따라 자동으로 채워지고, 필수 항목이 차면 `READY` 뱃지와 함께
   **Confirm Plan**이 활성화됩니다.
2. **Map** — Confirm 후 "매핑 시작": 메인 창이 숨고 투명 오버레이가 뜹니다.
   ① 하네스 입력창 클릭 → ② (버튼 전송형이면) 전송 버튼 클릭 → ③ 출력 영역 드래그.
   ESC로 언제든 취소. 완료되면 각 지점의 크롭으로 "여기 맞나요?" 검증 카드가 뜨고 개별
   재지정이 가능합니다.
3. **Run** — 화면 소유권 경고 확인 → 3초 카운트다운 → 루프 시작.
   - **루프 중에는 해당 디스플레이의 마우스·키보드를 조작하지 마세요.**
   - 긴급 중단(킬스위치): **⌘⇧Esc**, 또는 마우스를 화면 왼쪽 최상단 모서리(5×5pt)로.
   - **Dry run**: 주입 없이 상태 전이만 로그로 확인.
   - **Semi-auto**: 매 iteration 보낼 메시지를 검토/수정 후 승인.
   - Pause / Resume(메시지 직접 입력 가능) / Stop 지원.
4. 종료 후 Summary, Home의 루프 카드에서 **다시 실행**(매핑 재검증부터) / **복제해서 수정** / 삭제.

## E2E 수동 시나리오 (test-harness)

자기완결 검증용 가짜 하네스가 포함되어 있습니다.

1. `test-harness/index.html`을 브라우저로 엽니다. 입력창+전송 버튼+출력 영역이 있는 가짜 챗으로,
   메시지를 받으면 3~10초 랜덤 지연 후 응답하고 **5번째 메시지에 "TASK COMPLETE"**를 출력합니다.
2. LoopPilot Builder에서 대화로 루프를 만듭니다. 예:
   - "브라우저에 띄운 테스트 챗을 하네스로 쓸 거야. GUI이고 전송 버튼을 클릭해서 보내."
   - "출력에 TASK COMPLETE가 보이면 성공 종료. 아니면 '계속 진행해줘. (n번째 지시)' 식으로 계속 보내."
   - "최대 8회만 돌려."
3. Confirm Plan → 매핑(입력창/전송 버튼/출력 영역) → full-auto Run.
4. 5번째 iteration에서 Runtime Agent가 TASK COMPLETE를 보고 `stop_success`로 종료되는지 확인.

## 아키텍처 메모

- 상태의 단일 진실 공급원은 main process. renderer는 IPC 이벤트를 구독하는 뷰.
- 좌표는 전부 macOS 글로벌 포인트(DIP) — cliclick, `screencapture -R`, Electron이 동일 좌표계.
- 입력 주입: cliclick(클릭·키) + 클립보드 붙여넣기(⌘V) — 개행이 keystroke로 전달되지 않아
  Enter-전송 하네스에서 멀티라인 메시지가 조기 전송되지 않습니다.
- 완료 감지: 출력 영역 픽셀 안정(변화 관측 후 N초 무변화) → 그때만 비전 모델 호출.
- 하드닝: 앵커 드리프트 감지(창 이동), 디스플레이 구성 변경 시 매핑 무효화, 슬립 방지,
  API 429/5xx 지수 백오프, malformed 에이전트 출력은 PAUSED로 강등(crash 없음),
  캡처/cliclick 오류도 PAUSED — 조용한 재시도 루프 없음.

## MVP 경계 (만들지 않은 것)

Windows/Linux, 자동 업데이트, 코드 서명/공증, 동시 다중 루프, 하네스별 특화 어댑터,
OCR/접근성 API 요소 탐지, 스케줄링/백그라운드 실행, 클라우드 동기화.
