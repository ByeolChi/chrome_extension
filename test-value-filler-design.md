# 테스트 값 자동 채우기 — 상세 설계서

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | 0.4 (열린 질문을 권장안대로 정함. 첫 버전 구현 기준) |
| 작성일 | 2026-11-17 (0.4: 2026-12-01) |
| 만드는 것 | 크롬 익스텐션 (Manifest V3), 데스크톱 크롬 전용 |
| 요약 문서 | https://claude.ai/artifact/WyfpWABvfawEjnJEGYjww6 (0.4 이전에 만든 요약. AI 보조와 언어는 이 문서가 맞음) |
| 다음 단계 | 0단계 확인 실험(E8 끝, E9는 실제 화면을 받으면) → 1~3단계 구현 |

**읽는 법.** 0~4장은 누구나 읽을 수 있게 썼습니다. 5장부터는 만드는 쪽(개발자 또는 Claude Code 같은 코딩 AI)이 되묻지 않고 만들 수 있게 쓴 부분입니다. 낯선 낱말은 부록 B에 풀이가 있습니다.

**표시 규칙.** "(제안값)"은 제가 정한 숫자나 문구로, 바꿔도 구조에 영향이 없습니다. "(추정)"은 확인하지 못한 내용으로, 만들면서 확인해야 합니다. "(확인됨)"은 공식 문서에서 직접 읽은 내용입니다.

**0.2에서 바뀐 것.** 요청에 따라 두 가지를 반영했습니다.

1. **한 칸만 채우기.** 우클릭 메뉴와 단축키로, 커서가 있는 칸 하나에만 틀린 값이나 정상 값을 넣습니다(3.7, 3.8, 10.6).
2. **빈 칸만 채우기를 모든 방식의 기본으로 통일.** 0.1에서는 틀린 값 모드가 이미 적힌 칸도 바꿨습니다. 이제는 정상 값과 똑같이 "덮어쓰기"를 켜야만 바꿉니다(10.2).

이에 따라 함께 바뀐 곳: 권한이 하나 늘었고(14.1), 같은 화면에서는 같은 가상 인물을 유지하며(9.1), 0단계 실험에 E8이 추가됐고(11.7), 완료 기준이 10개가 됐습니다(16.4).

**0.3에서 바뀐 것.** 개선할 점을 검토해 기능 다섯 가지를 더하고 진행 방식 세 가지를 바꿨습니다. 검토 내용 전체, 미룬 것, 이 설계가 틀릴 수 있는 지점은 18.5에 있습니다.

| 더하거나 바꾼 것 | 어디 |
| --- | --- |
| 겹치지 않는 값 (아이디와 이메일에 꼬리표) | 9.1 |
| 새로 나타난 칸 한 번 더 채우기 | 10.7 |
| 모르는 칸 이름 보여 주기, 진단 복사 | 12.1 |
| 넣기에 실패하면 다른 방법으로 한 번 더 | 10.3 |
| 다음 칸 틀리게 | 3.9, 10.8 |
| AI 보조를 마지막 선택 단계로 옮김 | 17 |
| 0단계에 실제 화면 조사(E9) 추가 | 11.7 |
| 견본 화면 자동 점검 권장 | 16.2 |

완료 기준은 11개가 됐습니다(16.4).

**0.4에서 바뀐 것.** 0.3 검토 때 드린 질문 여섯 개를 권장안대로 정했습니다(2026-11-30, "남은 작업 진행해주세요"). 이 문서를 쓴 뒤에 정한 저장소 규칙(2026-11-25)과 부딪히는 곳은 저장소 규칙을 따랐습니다.

| 정한 것 | 내용 | 바뀐 곳 |
| --- | --- | --- |
| 쓰는 사람 | 본인과 팀. 크롬 웹 스토어에는 공개하지 않음. 처음부터 확장 ID를 고정함(manifest의 key) | 0, 5.5, 부록 A |
| 언어 | 빌드 없는 JavaScript, 외부 라이브러리 없음, 폴더째 로드 (저장소 규칙) | 1, 5.4, 6, 9.3, 10.1, 16 |
| AI 보조 | 첫 버전에서 뺌. 11장은 다음 버전 자료로 남김. 최소 크롬 버전은 116 | 1, 3.5, 5, 11, 12, 13, 16, 17 |
| 주로 테스트하는 화면 | 가정대로: 한국어 회원가입, 주문·배송, 사업자 정보 입력 | 0 |
| 주민등록번호 칸 | 채우지 않음 (그대로) | 0 |
| 이 문서 고치기 | 위 답과 아래 빈틈을 반영해 0.4로 올림 | 전체 |

검토에서 찾은 빈틈도 고쳤습니다.

- shadow DOM(웹 컴포넌트) 안의 칸을 읽고, 그 칸에서도 한 칸 채우기가 되게 함 (7.1, 7.2, 7.6). 견본 화면 6번을 더하고, 완료 기준 3을 이것으로 바꿈 (16.1, 16.4)
- 새로고침 없이 화면만 바뀌는 SPA에서는 가상 인물이 그대로라는 점을 바로 적음 (7.6, 9.1)
- "새로 나타난 칸 한 번 더"를 빼면 이메일 도메인 "직접입력" 칸이 비는 문제. 줄일 때는 "다음 칸 틀리게"만 뺌 (17)
- 0단계 E8을 해 봄: 칸을 우클릭하면 커서가 그 칸으로 감. 우클릭 메뉴를 둠 (11.7)
- 0단계 E9(실제 화면 조사)에 shadow DOM 안의 칸도 셈 (11.7)
- 첫 버전을 만들며 정한 것과 시험 결과는 17.1에 모았습니다 (2026-12-01)

## 목차

- 0. 전제
- 1. 한눈에 보기
- 2. 목표, 비목표, 피해야 할 실패
- 3. 사용 장면
- 4. 접근 방식 비교
- 5. 전체 구조
- 6. 데이터 정의
- 7. 칸 읽기
- 8. 칸 종류 판정
- 9. 값 만들기
- 10. 칸 채우기와 표시
- 11. 크롬 내장 AI 연결
- 12. 화면과 문구
- 13. 저장하는 데이터
- 14. 권한과 안전
- 15. 오류 처리
- 16. 테스트 계획과 완료 기준
- 17. 만드는 순서
- 18. 열린 질문과 만드는 쪽에 맡기는 것
- 19. 출처
- 부록 A. 크롬 웹 스토어에 공개할 경우
- 부록 B. 낱말 풀이

---

## 0. 전제

세 가지 질문은 0.4에서 아래처럼 정했습니다(2026-11-30).

| 질문 | 정한 것 | 관련된 곳 |
| --- | --- | --- |
| 누가 쓰나 | 본인과 팀. 크롬 웹 스토어에는 공개하지 않음. 개발자 모드로 설치하거나, 관리형 PC는 망분리 배포 안내(docs/airgap-deploy.md)를 따름 | 확장 ID 고정(5.5). 부록 A는 하지 않음 |
| 주로 테스트하는 화면 | 한국어 회원가입, 주문·배송, 사업자 정보 입력 | 8.3 낱말 사전, 16.1 견본 화면 |
| 주민등록번호 칸 | 채우지 않음 | 8.7 |

방식 선택(익스텐션 형태, 언어, AI 사용 범위)은 맡겨 주셔서 제가 정했고, 0.4에서 저장소 규칙에 맞춰 고쳤습니다. 언어는 빌드 없는 JavaScript이고, AI 보조는 다음 버전으로 미뤘습니다. 4장과 5.3에 이유를 적었습니다.

---

## 1. 한눈에 보기

가입·결제 같은 입력 화면에서 버튼 한 번으로 모든 칸에 한국식 테스트 값을 채우는 크롬 익스텐션입니다. 서버와 계정이 없어 운영비는 0원입니다.

**비유로** — 민원실의 서류 대필 창구입니다. 양식을 건네면 직원이 칸 제목을 훑어보고(칸 읽기), 익숙한 칸은 바로 알아봐(규칙 사전) 견본용 가짜 인적 사항을 적어(값 생성기) 돌려줍니다. 처음 보는 칸은 비워 두고 어느 칸이었는지 알려 줍니다(모르는 칸 이름). 접수 도장은 찍지 않습니다(제출 안 함).

**실제로는**

| 항목 | 결정 |
| --- | --- |
| 형태 | 크롬 익스텐션 (Manifest V3) |
| 언어 | JavaScript. 빌드 없음, 외부 라이브러리 없음, 화면 프레임워크 없음 (저장소 규칙, 0.4) |
| 칸 종류 판정 | 규칙(입력 형식 표시, 낱말 사전). 크롬 내장 AI는 다음 버전 후보(11장) |
| 값 만들기 | 전부 코드 |
| 데이터 | 전부 내 컴퓨터 안에서 처리. 익스텐션이 보내는 네트워크 요청 0건 |
| 권한 | activeTab, scripting, storage, contextMenus |

핵심 원칙은 한 줄입니다. **값은 코드가 만든다.** 나중에 AI 보조를 붙이더라도 AI는 칸의 종류만 맞히고 값은 만들지 않습니다. 그래서 AI가 없거나 느려도 도구는 그대로 동작합니다.

---

## 2. 목표, 비목표, 피해야 할 실패

뒤 장에서 가리킬 수 있게 번호를 붙였습니다.

### 2.1 목표

| 번호 | 목표 |
| --- | --- |
| G1 | 버튼 한 번 또는 단축키로 현재 화면의 빈 칸을 2초 안에 채운다 |
| G2 | 값은 한국 서비스에서 통하는 형식이다: 이름, 휴대폰, 주소, 사업자등록번호 등 |
| G3 | 한 번 채울 때 가상 인물 한 명의 정보로 맞춘다. 이름, 이메일, 아이디가 서로 어울린다 |
| G4 | "틀린 값" 모드로 오류 안내 화면을 바로 확인한다 |
| G5 | AI 없이 규칙만으로 동작한다 (첫 버전에는 AI 보조가 없음, 0.4) |
| G6 | 칸 하나만 골라 틀린 값이나 정상 값을 넣을 수 있다 |
| G7 | 이미 값이 있는 칸은 건드리지 않고 빈 칸만 채운다 (모든 방식의 기본 동작) |
| G8 | 같은 가입 화면을 되풀이해 테스트해도 아이디와 이메일이 겹치지 않는다 |

### 2.2 비목표 (첫 버전에서 하지 않음)

| 번호 | 하지 않는 것 | 이유 |
| --- | --- | --- |
| N1 | 제출 버튼 누르기, 여러 화면 이어서 진행 | 실제 서비스에 가짜 정보가 들어가는 사고 방지 |
| N2 | 주민등록번호, 실제 결제가 되는 카드번호, 계좌번호 만들기 | 악용 소지. 결제 테스트는 결제 대행사가 주는 공식 테스트 번호를 쓰는 것이 맞음 |
| N3 | 결제창, 우편번호 찾기처럼 다른 회사가 끼워 넣은 화면 채우기 | 권한을 넓혀야 해서 안전 원칙(S4)과 충돌 |
| N4 | 캡차, 본인인증, 인증번호 통과 | 통과시키는 것 자체가 목적에 어긋남 |
| N5 | 모바일 크롬, 다른 브라우저 | 범위 축소 |
| N6 | 채운 값의 저장, 동기화, 팀 공유 | 범위 축소 |
| N7 | 클라우드 AI 연결 | 운영비 0원과 "외부 전송 없음" 유지 |
| N8 | div로 만든 맞춤 선택 상자, 날짜 달력 위젯 조작 | 화면마다 구조가 달라 규칙으로 다루기 어려움 |

### 2.3 피해야 할 실패

| 번호 | 실패 | 막는 방법 | 관련 장 |
| --- | --- | --- | --- |
| S1 | 실제 서비스에 가짜 가입 정보가 들어간다 | 제출을 누르지 않는다. 처음 쓰는 사이트는 한 번 확인한다 | 3.4, 14 |
| S2 | 화면 내용이 밖으로 나간다 | 네트워크 요청 0건. 이미 적힌 값은 읽지 않는다 | 7.3, 14 |
| S3 | 이미 적어 둔 값을 덮어쓴다 | 정상 값이든 틀린 값이든 기본은 빈 칸만 채운다 | 10.2 |
| S4 | 설치할 때 "모든 사이트의 데이터 읽기" 경고가 뜬다 | 누른 탭에서, 누른 순간에만 접근하는 권한만 쓴다 | 14 |
| S5 | 실존하는 사람의 연락처로 문자나 메일이 간다 | 이메일은 example.com, 휴대폰은 고정값 옵션 제공 | 9.2 |

---

## 3. 사용 장면

### 3.1 정상 값으로 채우기

1. 테스트할 가입 화면을 연다.
2. 익스텐션 아이콘을 눌러 팝업을 연다.
3. [정상 값으로 채우기]를 누른다.
4. 1~2초 뒤 칸이 채워진다. 채운 칸은 초록 테두리, 종류를 모르는 칸은 주황 테두리로 5초간 표시된다.
5. 팝업에 "12칸 채움 · 2칸 모름"이 뜬다.
6. 값을 눈으로 확인하고, 제출은 직접 누른다.

```text
테스트 값 채우기
────────────────────────
[ 정상 값으로 채우기 ]
[ 틀린 값으로 채우기 ]

□ 이미 적힌 칸도 덮어쓰기

결과: 12칸 채움 · 2칸 모름 (0.4초)
모름: 업태, 종목
────────────────────────
새 인물로 바꾸기 · 진단 복사 · 옵션
```

### 3.2 틀린 값으로 채우기

[틀린 값으로 채우기]를 누르면 알아본 빈 칸 전부에 종류별 틀린 값이 들어갑니다. 이메일에는 "@"가 빠진 값, 휴대폰에는 자릿수가 모자란 값이 들어가는 식입니다. 이미 값이 적힌 칸은 그대로 두며, 그 칸까지 바꾸려면 "덮어쓰기"를 켭니다. 다시 누르면 다음 종류의 틀린 값으로 넘어갑니다(9.5).

칸 하나만 틀리게 하려면 3.7과 3.8을 보세요.

### 3.3 단축키

Alt+Shift+F(제안값)를 누르면 팝업 없이 마지막에 쓴 모드로 채웁니다. 결과는 화면 오른쪽 아래에 3초간 알림으로 뜹니다.

### 3.4 처음 쓰는 사이트

처음 쓰는 사이트에서는 채우기 전에 한 번 묻습니다. 확인한 사이트는 기억해서 다시 묻지 않습니다. localhost처럼 개발용 주소는 묻지 않습니다(14.3).

```text
shop.example.co.kr 은(는) 처음입니다.
테스트용 화면이 맞습니까?

[ 맞습니다, 채우기 ]   [ 취소 ]
```

### 3.5 AI 보조 켜기 (다음 버전)

0.4에서 첫 버전 범위에서 뺐습니다. 붙일 때의 장면은 아래와 같고, 설계는 11장에 남겨 두었습니다.

AI 보조는 처음에는 꺼져 있습니다. 팝업의 [AI 보조 켜기]를 누르면 크롬이 모델을 내려받고, 진행률이 표시됩니다. 조건이 안 되는 컴퓨터에서는 "이 컴퓨터에서는 AI 보조를 쓸 수 없습니다"만 표시하고, 나머지 기능은 그대로 씁니다.

### 3.6 쓸 수 없는 페이지

크롬 설정 화면(chrome://), 크롬 웹 스토어, 새 탭 같은 페이지에서는 크롬이 익스텐션의 접근을 막습니다. 이때 팝업은 "이 페이지에서는 사용할 수 없습니다"를 보여 줍니다.

### 3.7 한 칸만 채우기

1. 채울 칸을 마우스 오른쪽 버튼으로 누른다.
2. 메뉴에서 "테스트 값 채우기"의 "이 칸만 틀린 값으로" 또는 "이 칸만 정상 값으로"를 고른다.
3. 그 칸에만 값이 들어간다. 틀린 값을 넣은 칸은 보라 테두리로 표시된다.
4. 화면 오른쪽 아래에 무엇을 넣었는지 뜬다. 예: "휴대폰 칸에 틀린 값을 넣었습니다: 9자리"

```text
(칸에서 마우스 오른쪽 버튼)
  …
  테스트 값 채우기  ▸  이 칸만 틀린 값으로
                      이 칸만 정상 값으로
```

- 단축키 Alt+Shift+X(제안값)는 커서가 있는 칸에 "이 칸만 틀린 값으로"를 실행합니다.
- 한 칸 채우기는 그 칸에 이미 값이 있어도 바꿉니다. 직접 고른 칸이기 때문입니다.
- 휴대폰 3칸처럼 값 하나를 나눠 받는 칸은 묶음 전체를 한 칸으로 다룹니다.
- 우클릭 메뉴는 글자를 넣는 칸에서만 뜹니다. 목록, 라디오, 체크는 Tab 키로 커서를 옮긴 뒤 단축키를 씁니다.
- 종류를 모르는 칸에서는 "이 칸은 종류를 몰라 넣지 못했습니다"가 뜹니다.

### 3.8 한 칸만 틀리게 하고 나머지는 정상으로

"휴대폰만 틀렸을 때 오류 문구가 제대로 뜨는가"를 확인하는 장면입니다. 순서는 두 가지 모두 됩니다.

**전체를 먼저 채우는 순서**

1. [정상 값으로 채우기]로 전체를 채운다.
2. 휴대폰 칸을 우클릭해 "이 칸만 틀린 값으로"를 고른다.
3. 제출을 직접 눌러 휴대폰 칸의 오류 문구를 확인한다.
4. 다음 칸을 볼 때는 휴대폰 칸을 "이 칸만 정상 값으로"로 되돌리고, 다른 칸에 2~3을 반복한다.

**한 칸을 먼저 틀리게 하는 순서**

1. 빈 화면에서 휴대폰 칸을 우클릭해 "이 칸만 틀린 값으로"를 고른다. 틀린 값을 직접 적어도 된다.
2. [정상 값으로 채우기]를 누른다. 값이 있는 휴대폰 칸은 건너뛰고 빈 칸만 채워진다.

어느 순서든 같은 화면에서는 같은 가상 인물을 쓰므로, 나눠서 채워도 이름과 이메일이 서로 맞습니다(9.1).

### 3.9 다음 칸 틀리게

칸마다 오류 문구를 하나씩 확인할 때 씁니다. 3.8의 "우클릭해서 틀리게 하고, 되돌리고, 다음 칸으로"를 단축키 하나로 줄인 것입니다.

1. 단축키 Alt+Shift+N(제안값)을 누른다. 빈 칸이 정상 값으로 채워지고 첫 번째 칸만 틀린 값이 된다. 알림: "1/12 이름 칸에 틀린 값: 숫자 섞임"
2. 제출을 직접 눌러 오류 문구를 확인한다.
3. 단축키를 다시 누른다. 이름 칸은 정상 값으로 돌아가고 다음 칸(이메일)이 틀린 값이 된다. 알림: "2/12 이메일 칸에 틀린 값: @ 없음"
4. 마지막 칸을 지나면 "마지막 칸까지 확인했습니다"가 뜨고, 다시 누르면 처음부터 시작한다.

어느 순간에도 틀린 값이 든 칸은 하나뿐이고 나머지는 정상 값입니다.

---

## 4. 접근 방식 비교

세 가지 방법 중 3번을 골랐습니다.

| 방법 | 동작 | 좋은 점 | 나쁜 점 |
| --- | --- | --- | --- |
| 1. 규칙만 | 칸 이름을 낱말 사전과 대조한다 | 빠르고 결과가 늘 같다. AI가 필요 없다 | 사전에 없는 이름(예: fld_23)은 못 맞힌다 |
| 2. AI가 전부 | 화면 정보를 AI에 주고 값까지 받는다 | 처음 보는 화면에도 유연하다 | 느리다. 검증식이 있는 번호를 틀리기 쉽다(추정). AI 없는 컴퓨터에서 못 쓴다 |
| 3. 섞기 (선택) | 규칙이 먼저 맞히고, 남은 칸만 AI가 종류를 고른다. 값은 코드가 만든다 | 빠르고 형식이 정확하다. AI가 없어도 동작한다 | 부품이 하나 늘어난다 |

2번을 버린 결정적 이유는 한국어입니다. 크롬 내장 AI가 받는 언어는 영어, 일본어, 스페인어, 독일어, 프랑스어이고 한국어는 목록에 없습니다(확인됨, 19장). 3번은 한국어 칸을 규칙 사전이 맡으므로 이 제약을 피합니다.

**0.4: 첫 버전은 1번(규칙만)으로 만듭니다.** 3번의 AI 부분은 다음 버전 후보로 미뤘습니다. 이유는 18.5의 "반대로 생각해 보기" 1번과 같고, 하나가 더 있습니다. 내장 AI는 최소 크롬 버전 138이 필요한데, 저장소의 브라우저 시험은 Playwright Chromium 131을 쓰고 일반 크롬(137 이상)은 명령줄로 확장을 올리지 못해, AI 부분은 자동 시험을 할 수 없습니다. 1번의 약점(사전에 없는 이름)은 진단 복사(12.1)로 찾아 낱말 사전을 늘려 메웁니다.

---

## 5. 전체 구조

### 5.1 부품

| 부품 | 폴더 | 실행되는 곳 | 하는 일 | 화면 접근 |
| --- | --- | --- | --- | --- |
| 팝업 | popup/ | 익스텐션 팝업 창 | 버튼, 결과 표시 | 없음 |
| 지휘자 | background.js | 백그라운드 (service worker) | 채우기 한 번을 처음부터 끝까지 진행 | 없음 |
| 칸 읽기 | content/scan.js | 웹 페이지 탭 (content script) | 칸 정보 수집 | 읽기 |
| 칸 채우기 | content/fill.js | 웹 페이지 탭 | 값 넣기, 입력 신호 보내기 | 쓰기 |
| 표시 | content/ui.js | 웹 페이지 탭 | 테두리, 알림, 사이트 확인 막대 | 쓰기 |
| 종류 판정 | core/classify.js, core/text.js | 백그라운드 | 규칙으로 칸 종류 판정 | 없음 |
| 값 생성기 | core/generate.js, core/data.js | 백그라운드 | 가상 인물, 정상 값, 틀린 값 | 없음 |
| 채우기 계획 | core/plan.js | 백그라운드 | 덮어쓰기 규칙, 한 칸, 다음 칸, 한 번 더 채우기로 넣을 값 목록 만들기 | 없음 |
| AI 연결 | (다음 버전, 11장) | 백그라운드 또는 팝업 (11.6) | 남은 칸의 종류 질문 | 없음 |
| 저장 | core/settings.js | 백그라운드, 팝업, 옵션 | 설정 읽기·쓰기, 사이트 확인 규칙 | 없음 |
| 옵션 | options/ | 익스텐션 옵션 페이지 | 고정값, 허용 사이트 관리 | 없음 |

### 5.2 한 번 채울 때의 흐름

```mermaid
sequenceDiagram
    actor U as 사용자
    participant P as 팝업
    participant B as 백그라운드(지휘자)
    participant C as 페이지 안 코드
    U->>P: [정상 값으로 채우기] 클릭
    P->>B: RUN_FILL (탭, 모드, 덮어쓰기)
    B->>C: 코드 넣기, 이어서 SCAN
    C-->>B: 칸 정보 목록 (적힌 값은 제외)
    B->>B: 규칙으로 칸 종류 판정
    B->>B: 가상 인물 만들기, 칸별 값 만들기
    B->>C: APPLY (칸별 값)
    C-->>B: 채운 결과
    B-->>P: 결과 요약
    P-->>U: "12칸 채움 · 2칸 모름"
```

그림이 보이지 않는 편집기를 위해 글로도 적습니다.

1. 팝업(또는 단축키)이 지휘자에게 채우기를 요청한다.
2. 지휘자가 현재 탭에 페이지 안 코드를 넣고, 칸 정보를 달라고 한다.
3. 페이지 안 코드가 칸 정보 목록을 돌려준다. 칸에 이미 적힌 값은 보내지 않는다.
4. 지휘자가 규칙으로 칸 종류를 정한다.
5. (다음 버전) 못 맞힌 칸이 있고 AI 보조가 켜져 있으면, 그 칸들만 AI에 묻는다. 3초를 넘기면 버린다. 첫 버전에는 이 단계가 없다(0.4).
6. 지휘자가 가상 인물 한 명을 만들고 칸별 값을 만든다.
7. 페이지 안 코드가 값을 넣고 테두리를 표시한 뒤 결과를 돌려준다. 전체 채우기라면 잠깐 기다렸다가 새로 나타난 칸이 있는지 한 번 더 살핀다(10.7).
8. 지휘자가 결과 요약을 팝업(또는 화면 알림)에 보낸다.

단축키나 우클릭 메뉴로 실행하면 1번만 "백그라운드가 직접 시작한다"로 바뀌고 나머지는 같습니다. 한 칸만 채울 때 달라지는 점은 10.6에 있습니다.

### 5.3 구조를 이렇게 잡은 이유

- **지휘를 백그라운드가 맡는다.** 팝업은 바깥을 누르면 닫히면서 하던 일이 끊깁니다. 단축키로 실행하면 팝업이 아예 없습니다. 백그라운드가 지휘하면 두 경우의 흐름이 같아집니다.
- **페이지 안 코드는 얇게 둔다.** 페이지에 넣는 코드는 "읽기, 쓰기, 표시"만 합니다. 판정과 값 만들기는 화면과 무관한 순수 계산이라 따로 두면 자동 테스트가 쉽습니다.
- **백그라운드는 기억에 기대지 않는다.** 크롬은 한가한 백그라운드를 수시로 끕니다. 그래서 실행과 실행 사이에 변수로 기억하는 것이 없고, 남길 것은 전부 저장소(13장)에 씁니다. 가상 인물도 변수가 아니라 임시 저장소에 둡니다(9.1).

### 5.4 폴더 구조

파일 이름은 제안값이며 만드는 쪽이 바꿔도 됩니다. 부품의 경계는 지켜 주세요.

**0.4: 저장소 규칙을 따릅니다.** 확장은 빌드 없이 폴더째 로드하므로 package.json, tsconfig.json, src/ 가 없습니다. 화면과 무관한 계산(core/)은 다른 확장(예: CleanShot의 recipes.js)처럼 `globalThis`에 이름 하나만 만드는 일반 스크립트로 써서, 백그라운드는 `importScripts`로, 단위 시험은 `import`로 같은 파일을 부릅니다. 시험과 견본 화면은 저장소 최상위 tests/ 에 둡니다.

```text
test-value-filler/
├─ manifest.json
├─ background.js             # 백그라운드: 메시지, 단축키, 우클릭 메뉴 수신, 채우기 한 번의 진행 (5.2의 2~8)
├─ core/                     # 화면과 무관한 순수 계산
│  ├─ text.js                # 8.4 글자 다듬기, 7.2 라벨 다듬기, 7.4 구분 기호 판정
│  ├─ classify.js            # 8.1~8.8 칸 종류 판정
│  ├─ data.js                # 9.7 성씨, 이름, 주소, 회사명 목록
│  ├─ generate.js            # 9.1~9.6 가상 인물, 정상 값, 틀린 값, 사업자등록번호, 비밀번호
│  ├─ plan.js                # 10.2·10.6·10.7·10.8 칸별로 넣을 값 목록(APPLY) 만들기
│  └─ settings.js            # 13장 설정 기본값과 고르기, 14.3 사이트 확인 규칙
├─ content/                  # 누른 순간에 그 탭에만 넣는 페이지 안 코드 (적힌 순서대로 넣음)
│  ├─ scan.js                # 7장 칸 읽기 (shadow DOM 포함)
│  ├─ fill.js                # 10.1~10.3 값 넣기, 넣은 뒤 확인, 다른 방법으로 한 번 더
│  ├─ ui.js                  # 10.4~10.5 테두리, 알림, 확인 막대
│  └─ page.js                # 메시지 수신, 임시 번호 대응표, 중복 주입 방지 (7.5)
├─ popup/                    # popup.html, popup.js, popup.css
├─ options/                  # options.html, options.js
├─ icons/
└─ README.md

tests/test-value-filler/        # 16.2 단위 시험 (저장소 최상위에서 npm test)
tests/e2e/test-value-filler/    # 16.1 견본 화면(site/)과 정답 파일, 브라우저 시험 (npm run test:e2e)
```

### 5.5 manifest.json

```json
{
  "manifest_version": 3,
  "name": "테스트 값 채우기",
  "version": "0.1.0",
  "description": "입력 화면에 한국식 테스트 값을 한 번에 채웁니다. 제출은 하지 않습니다.",
  "minimum_chrome_version": "116",
  "key": "(확장 ID를 고정하는 공개 키, 아래 설명)",
  "permissions": ["activeTab", "contextMenus", "scripting", "storage"],
  "action": {
    "default_popup": "popup/popup.html",
    "default_title": "테스트 값 채우기"
  },
  "background": {
    "service_worker": "background.js"
  },
  "options_page": "options/options.html",
  "commands": {
    "fill-last-mode": {
      "suggested_key": { "default": "Alt+Shift+F" },
      "description": "마지막에 쓴 모드로 채우기"
    },
    "fill-focused-invalid": {
      "suggested_key": { "default": "Alt+Shift+X" },
      "description": "커서가 있는 칸만 틀린 값으로"
    },
    "fill-next-invalid": {
      "suggested_key": { "default": "Alt+Shift+N" },
      "description": "다음 칸 틀리게"
    }
  }
}
```

- 우클릭 메뉴는 설치될 때(`chrome.runtime.onInstalled`) 한 번 등록합니다. `contexts: ["editable"]`로 등록해 글자를 넣는 칸에서만 보이게 합니다.

- `content_scripts` 항목을 쓰지 않습니다. 페이지 안 코드는 사용자가 누른 순간에 `chrome.scripting.executeScript`로 그 탭에만 넣습니다. 그래야 "모든 사이트" 권한이 필요 없습니다(S4).
- `host_permissions`도 쓰지 않습니다.
- `minimum_chrome_version`은 0.4에서 138을 116으로 낮췄습니다. 138은 익스텐션에서 내장 AI를 쓸 수 있는 첫 버전인데(확인됨) 첫 버전에서 AI를 뺐고, 116이면 Ssoda·ClickGuide와 같고 저장소 브라우저 시험(Playwright Chromium 131)에 올릴 수 있습니다. AI 보조를 붙이는 버전에서 다시 138로 올립니다.
- `key`는 0.4에서 더했습니다. 팀이 함께 쓰므로 처음부터 확장 ID를 고정해, 설치 폴더를 옮기거나 다른 PC에 설치해도 설정과 확인한 사이트 목록이 그대로 보이게 합니다. ClickGuide는 나중에 ID를 고정하느라 백업하고 다시 가져오는 순서를 거쳐야 했습니다. 개인 키는 저장소 최상위 `test-value-filler-key.pem`에 두고 git에는 넣지 않습니다(`*.pem` 무시).
- 백그라운드는 모듈이 아닌 일반 service worker이고, core/ 파일을 `importScripts`로 부릅니다(5.4).

---

## 6. 데이터 정의

부품들이 주고받는 자료의 모양입니다. 아래는 그 모양을 TypeScript 표기로 적은 것입니다. 0.4에서 코드는 JavaScript로 쓰므로 이 표기는 문서용이고, 실제 파일에는 같은 모양을 주석으로 남깁니다. AI에 관한 칸(`FillReport`의 `aiFilled`·`aiNote`, `ClassifySource`의 `'ai'`, `AiClassifyRequest`)은 첫 버전에서 쓰지 않습니다. `aiFilled`는 늘 0, `aiNote`는 늘 `null`입니다.

### 6.1 칸 종류

요약 문서의 12종을 내부에서는 더 잘게 나눕니다.

| 칸 종류 (요약 문서) | 내부 코드 |
| --- | --- |
| 이름 | fullName, familyName, givenName |
| 이메일 | email, emailLocal, emailDomain |
| 휴대폰 | mobile |
| 생년월일 | birthDate, birthYear, birthMonth, birthDay |
| 주소 | postalCode, address1, address2 |
| 회사명 | company |
| 사업자등록번호 | bizNumber |
| 아이디 | username |
| 비밀번호 | password, passwordConfirm |
| 숫자, 금액 | number |
| 긴 글 | longText |
| 선택 칸 | choiceSelect, choiceRadio, agreeRequired, agreeOptional |
| 모름 | unknown |

```ts
export type FieldType =
  | 'fullName' | 'familyName' | 'givenName'
  | 'email' | 'emailLocal' | 'emailDomain'
  | 'mobile'
  | 'birthDate' | 'birthYear' | 'birthMonth' | 'birthDay'
  | 'postalCode' | 'address1' | 'address2'
  | 'company' | 'bizNumber'
  | 'username' | 'password' | 'passwordConfirm'
  | 'number' | 'longText'
  | 'choiceSelect' | 'choiceRadio' | 'agreeRequired' | 'agreeOptional'
  | 'unknown';
```

### 6.2 칸 정보 (페이지 → 백그라운드)

칸에 이미 적힌 값은 이 자료에 넣지 않습니다. 비었는지 여부만 넣습니다(S2).

```ts
export interface FieldInfo {
  id: string;                 // 이번 실행에서만 쓰는 임시 번호: "f1", "f2" …
  tag: 'input' | 'select' | 'textarea';
  inputType: string;          // text, email, tel, password, number, date, checkbox, radio …
  name: string;               // name 속성
  idAttr: string;             // id 속성
  autocomplete: string;       // autocomplete 속성
  label: string;              // 찾아낸 라벨 글자 (최대 80자, 7.2)
  placeholder: string;
  ariaLabel: string;
  title: string;
  nearbyText: string;         // 라벨이 없을 때 바로 앞 글자 (최대 80자)
  required: boolean;
  readOnly: boolean;          // 읽기 전용 칸인지 (7.1)
  maxLength: number | null;
  minLength: number | null;
  pattern: string | null;
  min: string | null;
  max: string | null;
  step: string | null;
  inputMode: string;
  options: { value: string; text: string; disabled: boolean }[] | null; // select 전용, 최대 50개
  optionLabel: string | null; // radio·checkbox 한 개의 옆 글자
  groupKey: string | null;    // 라디오 묶음, 나뉜 칸 묶음 (7.4)
  isEmpty: boolean;           // 비었는지만. 내용은 보내지 않음
  order: number;              // 화면에 나온 순서 (0부터)
  formIndex: number;          // 몇 번째 form 안인지. form 밖이면 -1
}
```

### 6.3 판정 결과

```ts
export type ClassifySource = 'autocomplete' | 'inputType' | 'dictionary' | 'group' | 'ai';

export interface Classification {
  id: string;                 // FieldInfo.id
  type: FieldType;
  source: ClassifySource;     // 무엇을 보고 정했는지
  part?: { index: number; count: number }; // 나뉜 칸이면 몇 번째 조각인지 (0부터)
}
```

### 6.4 가상 인물과 설정

```ts
export interface Persona {
  familyName: string;         // "김"
  givenName: string;          // "서연"
  fullName: string;           // "김서연"
  romanFamily: string;        // "kim"
  romanGiven: string;         // "seoyeon"
  birth: { y: number; m: number; d: number };
  tag: string;                // 겹침 방지 꼬리표 3자: "k3f" (9.1)
  username: string;           // "seoyeon90k3f"
  email: string;              // "seoyeon.kim90.k3f@example.com"
  mobile: string;             // 숫자만 11자리: "01000001234"
  postalCode: string;         // "04524"
  address1: string;           // "서울특별시 중구 세종대로 110"
  address2: string;           // "101동 1001호"
  company: string;            // "(주)한빛상사"
  bizNumber: string;          // 숫자만 10자리
  password: string;           // 설정의 testPassword
}

export type FillMode = 'valid' | 'invalid';
```

설정(`Settings`)은 13장에 있습니다.

### 6.5 메시지

```ts
// 팝업 → 백그라운드
// 전체, 커서가 있는 한 칸(10.6), 다음 칸 틀리게(10.8)
export type FillScope = 'all' | 'focused' | 'walk';

export interface RunFill {
  type: 'RUN_FILL';
  tabId: number;
  mode: FillMode;
  scope: FillScope;           // 팝업의 두 버튼은 항상 'all'
  overwrite: boolean;         // scope가 'focused'면 쓰지 않음 (10.2)
  siteConfirmed: boolean;     // 팝업에서 3.4의 확인을 마쳤는지
}

// 팝업 → 백그라운드: 이 탭의 가상 인물을 버리고 새로 만들게 한다 (9.1)
export interface ResetPersona { type: 'RESET_PERSONA'; tabId: number }

// 우클릭 메뉴와 단축키는 메시지를 거치지 않는다.
// 백그라운드 안에서 같은 지휘자 함수를 scope: 'focused'로 직접 부른다.

// 백그라운드 → 팝업 (RUN_FILL의 응답)
export type FillReport =
  | {
      ok: true;
      filled: number;         // 규칙으로 채운 칸
      aiFilled: number;       // AI가 종류를 맞혀 채운 칸
      unknown: number;        // 종류를 몰라 건드리지 않은 칸
      skipped: number;        // 이미 값이 있어 건너뛴 칸
      failed: number;         // 넣었는데 화면이 받아들이지 않은 칸
      elapsedMs: number;
      aiNote: string | null;  // "AI 응답이 늦어 규칙만 사용" 등
      warnings: string[];     // "실제 메일 도메인이 선택됨" 등 (9.6)
      single: { typeName: string; note: string | null } | null;
                              // 한 칸 채우기일 때만: { "휴대폰", "9자리" }. 전체 채우기면 null
      walk: { index: number; total: number } | null;
                              // 다음 칸 틀리게일 때만: 몇 번째 칸인지 (10.8)
      unknownLabels: string[];        // 종류를 모르는 칸의 이름, 최대 10개 (12.1)
      diagnostics: FieldDiagnosis[];  // 진단 복사용 (12.1). 칸의 값은 들어 있지 않음
    }
  | { ok: false; reason: FailReason; message: string };

export type FailReason =
  | 'restricted-page'         // 3.6
  | 'needs-site-confirm'      // 3.4
  | 'no-fields'               // 채울 칸이 없음
  | 'no-empty-fields'         // 칸은 있으나 전부 값이 있고 덮어쓰기가 꺼짐 (10.2)
  | 'no-focused-field'        // 한 칸 채우기인데 커서가 채울 수 있는 칸에 없음
  | 'unknown-focused-field'   // 한 칸 채우기인데 그 칸의 종류를 모름
  | 'inject-failed'
  | 'internal';

// 백그라운드 → 페이지 안 코드
export interface FieldDiagnosis {
  label: string;              // 칸 이름. 라벨이 없으면 placeholder, 그것도 없으면 name
  name: string;
  type: FieldType;
  source: ClassifySource | null;  // unknown이면 null
}

export interface Scan {
  type: 'SCAN';
  runId: string;
  pass: 1 | 2;                // 2면 1에서 못 본 새 칸만 돌려준다 (10.7)
}
export interface ScanResult {
  runId: string;
  hostname: string;
  pageToken: string;          // 이 화면이 열려 있는 동안 같은 값 (7.5)
  focusedId: string | null;   // 지금 커서가 있는 칸. 채울 수 있는 칸이 아니면 null
  fields: FieldInfo[];
}

export interface ApplyItem {
  id: string;
  action: 'setValue' | 'selectOption' | 'setChecked';
  value?: string;             // setValue, selectOption
  checked?: boolean;          // setChecked
  viaAi: boolean;             // AI가 종류를 맞힌 칸인지 (테두리 모양이 다름)
  invalid: boolean;           // 일부러 틀린 값을 넣는 칸인지 (보라 테두리)
}
export interface Apply {
  type: 'APPLY';
  runId: string;
  items: ApplyItem[];
  unknownIds: string[];       // 주황 테두리로 표시할 칸
  toast: string | null;       // 단축키 실행일 때 화면에 띄울 알림
}
export interface ApplyResult {
  runId: string;
  applied: string[];
  failed: { id: string; why: string }[];
}

// 백그라운드 → 페이지 안 코드 (단축키 실행 + 처음 쓰는 사이트)
export interface ConfirmSite { type: 'CONFIRM_SITE'; hostname: string }
export interface ConfirmSiteResult { confirmed: boolean }

// 백그라운드 → 팝업 (AI를 팝업에서만 부를 수 있을 때, 11.6)
export interface AiClassifyRequest { type: 'AI_CLASSIFY'; fields: AiFieldInput[] }
export type AiClassifyResponse =
  | { ok: true; assignments: { id: string; type: FieldType }[] }
  | { ok: false; why: string };
```

`AiFieldInput`은 11.4에 있습니다.

---

## 7. 칸 읽기

페이지 안 코드의 첫 번째 일입니다. 화면에서 채울 수 있는 칸을 찾아 6.2의 `FieldInfo` 목록으로 만듭니다.

### 7.1 어떤 칸을 읽나

대상은 최상위 문서(그 안의 shadow root 포함)의 `input`, `select`, `textarea`입니다. 다른 회사가 끼워 넣은 화면(iframe) 안은 읽지 않습니다(N3). 한 번에 최대 200칸(제안값)까지 읽고, 넘으면 앞의 200칸만 읽고 `warnings`에 남깁니다.

**shadow DOM 안의 칸도 읽습니다(0.4).** 웹 컴포넌트로 만든 화면은 칸이 shadow root 안에 있어 `document.querySelectorAll`로는 보이지 않습니다. 열린 shadow root는 안쪽까지(겹친 것도) 따라 들어가 읽습니다. 닫힌 shadow root는 익스텐션만 쓸 수 있는 `chrome.dom.openOrClosedShadowRoot`로 열되, 이름에 `-`가 든 사용자 정의 요소에서만 엽니다. 모든 요소에 부르면 느리기 때문입니다(공용 코어 shared/redact-core.js의 shadowRoots와 같은 규칙). 화면 순서(`order`)는 문서를 위에서부터 훑는 순서이고, shadow root 안의 칸은 그 호스트 요소 자리에 있는 것으로 셉니다.

아래 칸은 목록에서 뺍니다.

| 빼는 칸 | 판별 방법 |
| --- | --- |
| 채울 수 없는 종류 | type이 hidden, submit, button, reset, image, file, range, color |
| 잠긴 칸 | `disabled` |
| 보이지 않는 칸 | `getClientRects().length === 0`, 또는 `visibility: hidden`, 또는 가로나 세로가 2px 이하 |
| 검색 칸 | type이 search, 또는 조상에 `role="search"` |
| 익스텐션이 만든 요소 | 알림과 확인 막대(10.5) 안의 요소 |

가로·세로 2px 이하인 칸을 빼는 이유는, 스팸 가입을 잡으려고 숨겨 둔 함정 칸을 채우지 않기 위해서입니다.

**읽기 전용 칸은 목록에 넣되 따로 다룹니다.** 한국 화면은 우편번호와 주소 칸을 읽기 전용으로 두고 [우편번호 찾기] 창으로만 채우게 하는 경우가 많습니다. 이 창은 다른 회사의 화면이라 건드리지 않으므로(N3), 대신 읽기 전용 칸에 값을 직접 넣어 봅니다. 규칙은 이렇습니다: 읽기 전용 칸은 postalCode 또는 address1로 판정됐을 때만 채우고, 그 밖의 읽기 전용 칸은 건드리지 않습니다. 화면이 넣은 값을 되돌리면 실패(빨강 테두리)로 표시합니다.

### 7.2 라벨 찾기

칸 제목(라벨)은 아래 순서로 찾고, 처음으로 글자가 나온 것을 씁니다.

1. `<label for="칸의 id">`의 글자
2. 칸을 감싼 `<label>`의 글자 (그 안의 칸과 버튼 글자는 뺌)
3. `aria-labelledby`가 가리키는 요소의 글자
4. 칸이 `<td>` 안이면, 같은 줄의 `<th>` 또는 바로 앞 `<td>`의 글자
5. `<fieldset>` 안이면 `<legend>`의 글자

여기까지 못 찾으면 `label`은 빈 값으로 두고, 바로 앞 형제 요소의 글자(없으면 부모의 앞 형제, 조상 2단계까지)를 `nearbyText`에 넣습니다. `aria-label`, `placeholder`, `title`은 각자의 필드에 그대로 넣습니다.

1번과 3번은 칸이 들어 있는 문서나 shadow root 안에서 찾습니다(`getRootNode()`). shadow root 안의 칸이 거기서 라벨을 못 찾으면, 호스트 요소를 칸으로 보고 4~5번과 `nearbyText` 규칙을 바깥 문서에서 한 번 더 적용합니다(0.4).

체크와 라디오는 제목이 두 개입니다. 묶음 전체의 제목("성별")은 `label`에, 항목 하나의 글자("여성")는 `optionLabel`에 넣습니다. `optionLabel`은 위 1~2번으로 찾고, `label`은 4~5번과 `nearbyText` 규칙으로 찾습니다.

찾은 글자는 이렇게 다듬습니다: 줄바꿈을 공백으로, 앞뒤 공백 제거, `*`·`:`·`(필수)`·`필수` 제거, 80자에서 자름.

### 7.3 값은 읽지 않는다

칸에 적힌 값은 "비었는지" 계산에만 쓰고, 어디에도 담지 않습니다(S2).

| 칸 | 비었다고 보는 조건 |
| --- | --- |
| 글자 칸, textarea | 값에서 공백을 빼면 빈 글자 |
| select | 선택된 항목의 value가 빈 글자이거나, 첫 번째 항목이 선택된 상태 |
| checkbox | 체크되지 않음 |
| radio | 같은 name 묶음에서 아무것도 선택되지 않음 |

### 7.4 묶음

`groupKey`가 같은 칸은 한 덩어리로 다룹니다.

- **라디오 묶음.** 같은 form 안에서 name이 같은 라디오. `groupKey = "radio:" + formIndex + ":" + name`
- **나뉜 칸 후보.** 휴대폰 3칸, 사업자등록번호 3칸, 생년월일 3칸, 이메일 2칸처럼 값 하나를 여러 칸에 나눠 받는 경우입니다. 화면 순서로 이웃한 칸(글자 칸 또는 select) 사이의 글자가 구분 기호뿐이면 같은 묶음으로 표시합니다. 구분 기호는 `-`, `@`, `.`, `/`, `년`, `월`, `일`, 공백이고 2자 이하여야 합니다. `groupKey = "split:" + formIndex + ":" + 첫 칸의 order`

여기서는 후보로만 표시합니다. 정말 나뉜 칸인지는 8.6에서 정합니다.

### 7.5 임시 번호

`id`("f1", "f2" …)는 이번 실행에서만 쓰는 번호입니다. 페이지 안 코드는 `runId`별로 "번호 → 화면 요소" 대응표를 들고 있다가 APPLY에서 씁니다. 대응표에 없는 `runId`로 APPLY가 오면 아무것도 하지 않고 실패로 답합니다. 화면 요소에 표시용 속성을 덧붙이지 않습니다.

같은 탭에 코드가 두 번 들어가도 메시지 수신이 겹치지 않게 `globalThis.__tvfLoaded`로 막습니다.

### 7.6 화면 표식과 커서 위치

SCAN의 답에는 칸 목록 말고 두 가지가 더 들어갑니다.

- **`pageToken`.** 페이지 안 코드가 처음 들어갈 때 무작위로 만들어 들고 있는 표식입니다. 새로고침하거나 다른 페이지를 새로 불러오면 코드가 새로 들어가므로 값이 바뀝니다. 새로고침 없이 화면만 바꾸는 SPA에서는 코드가 그대로 남아 값도 그대로입니다(0.4, 9.1). "같은 화면에서는 같은 인물"(9.1)을 판단하는 데 씁니다.
- **`focusedId`.** 지금 커서가 있는 칸(`document.activeElement`)의 임시 번호입니다. 커서가 칸에 없거나 7.1에서 빠진 칸에 있으면 `null`입니다. 한 칸만 채우기(10.6)에 씁니다. 커서가 shadow root 안의 칸에 있으면 `document.activeElement`는 바깥 호스트 요소를 가리키므로, 그 shadow root의 `activeElement`를 따라 안쪽 끝까지 들어갑니다(닫힌 shadow root는 7.1처럼 엶, 0.4).

---

## 8. 칸 종류 판정

`FieldInfo` 목록을 받아 칸마다 6.3의 `Classification`을 정합니다. 화면을 건드리지 않는 순수 계산입니다.

### 8.1 판정 순서

1. **건드리지 않는 칸 걸러내기 (8.7).** 걸리면 `unknown`으로 확정하고 AI에도 묻지 않는다.
2. **입력 형식 표시 (8.2).** autocomplete, 그다음 type.
3. **낱말 사전 (8.3~8.5).** 아직 못 정한 칸만.
4. **묶음 처리 (8.6).** 비밀번호 확인, 나뉜 칸, 체크와 라디오.
5. **모양 검사 (8.8).** 종류와 칸 모양이 안 맞으면 `unknown`으로 되돌린다.
6. **AI (11장).** 남은 `unknown`만 묻고, 답에 다시 5번을 적용한다.

### 8.2 입력 형식 표시

화면을 만든 사람이 칸에 직접 적어 둔 표시라서 가장 믿을 만합니다.

| autocomplete 값 | 종류 |
| --- | --- |
| name | fullName |
| given-name | givenName |
| family-name | familyName |
| email | email |
| username | username |
| new-password, current-password | password |
| tel, tel-national | mobile |
| bday | birthDate |
| bday-year, bday-month, bday-day | birthYear, birthMonth, birthDay |
| postal-code | postalCode |
| street-address, address-line1 | address1 |
| address-line2 | address2 |
| organization | company |
| on, off, 빈 값, 그 밖 | 표시 없음 (다음 단계로) |

autocomplete로 못 정했으면 type을 봅니다.

| type | 종류 |
| --- | --- |
| email | email |
| password | password |
| tel | 낱말 사전을 먼저 보고, 못 정하면 mobile |
| number | 낱말 사전을 먼저 보고, 못 정하면 number |
| date | 낱말 사전이 생년월일이라고 하면 birthDate, 아니면 unknown |
| textarea | 낱말 사전을 먼저 보고, 못 정하면 longText |

tel과 number는 숫자 키패드를 띄우려고 우편번호나 사업자등록번호 칸에도 쓰기 때문에 사전을 먼저 봅니다.

### 8.3 낱말 사전

표의 위쪽이 더 구체적인 종류입니다. 점수가 같으면 위쪽이 이깁니다(8.5). 목록은 출발점이며, 0단계와 견본 화면 테스트를 거치며 늘립니다.

| 종류 | 한국어 낱말 | 영어·약어 낱말 |
| --- | --- | --- |
| passwordConfirm | 비밀번호확인, 비밀번호재입력, 비번확인, 패스워드확인, 암호확인 | passwordconfirm, confirmpassword, password2, repassword, pwconfirm, pwchk, pwd2 |
| password | 비밀번호, 비번, 패스워드, 암호 | password, passwd, pwd, pw, userpw |
| username | 아이디, 로그인아이디, 회원아이디, 사용자아이디 | userid, username, loginid, login, uid, memberid, mbrid |
| bizNumber | 사업자등록번호, 사업자번호, 사업자등록 | bizno, biznum, bizrno, brno, brn, businessnumber, bizregno, corpno |
| company | 회사명, 상호, 상호명, 법인명, 업체명, 사업자명, 기관명, 소속 | company, companyname, corp, corpname, organization, org, bizname, cmpny, cmpnynm |
| emailDomain | 도메인, 메일도메인 | emaildomain, domain |
| email | 이메일, 전자우편, 메일주소, 메일 | email, mail, emailaddr, emailaddress |
| postalCode | 우편번호, 우편 | zip, zipcode, postcode, postal, postalcode, zonecode |
| address2 | 상세주소, 나머지주소, 상세 | address2, addr2, addressdetail, detailaddress, addrdetail, dtladdr |
| address1 | 주소, 도로명주소, 기본주소, 배송지 | address, addr, address1, addr1, roadaddress, street |
| mobile | 휴대폰, 핸드폰, 휴대전화, 연락처, 전화번호, 전화, 모바일 | mobile, phone, tel, hp, cell, cellphone, phonenumber, telno, mobileno, hpno, mbtlnum |
| birthYear | 출생연도, 태어난해 | birthyear, byear |
| birthDate | 생년월일, 생일, 출생 | birth, birthday, birthdate, dob, brthdy, bday |
| familyName | (라벨 전체가 "성"일 때만) | lastname, familyname, surname, lname |
| givenName | (8.6의 규칙으로만 정함) | firstname, givenname, fname |
| fullName | 이름, 성명, 성함, 실명, 예금주, 수령인, 받는분, 받는사람, 주문자, 대표자, 담당자 | name, fullname, realname, nm, usernm, mbrnm, custnm |
| number | 금액, 가격, 수량, 인원, 개수, 나이 | amount, price, qty, quantity, count, age |
| longText | 내용, 메모, 요청사항, 문의, 소개, 비고 | message, content, memo, comment, note, description, bio |

이메일이 주소보다 위에 있는 이유: `email_addr`나 "이메일 주소"는 두 종류에 모두 걸리는데, 이메일로 판정해야 맞기 때문입니다.

**사람 이름이 아닌 "이름".** `product_name`, "상품 이름"처럼 사람 이름이 아닌 칸에 김서연이 들어가면 안 됩니다. 아래 낱말이 함께 나오면 fullName의 `name`, "이름"은 걸리지 않은 것으로 칩니다: product, item, goods, file, project, team, group, store, shop, bank, event, class, 상품, 제품, 파일, 프로젝트, 팀, 매장, 은행, 행사.

알려진 애매함 하나: `userName`은 서양식으로는 아이디, 한국 화면에서는 "사용자 이름"으로 자주 쓰입니다. 라벨 점수가 속성 이름보다 높으므로 라벨이 "이름"이면 fullName이 됩니다. 라벨이 없으면 username이 됩니다. 견본 화면에 이 경우를 넣어 둡니다(16.1).

### 8.4 글자 다듬기

대조하기 전에 칸의 글자를 다듬습니다.

1. 소문자로 바꾼다.
2. 붙여 쓴 영어를 뗀다: `userName` → `user name`
3. `_`, `-`, `.`, `[`, `]`를 공백으로 바꾼다.
4. 숫자 꼬리표를 뗀다: `tel1` → `tel 1`
5. 공백으로 나눈 조각들과, 조각을 전부 붙인 글자(`username`)를 함께 "토큰"으로 삼는다.

대조 방식은 언어마다 다릅니다.

- **한국어 낱말:** 공백을 모두 지운 글자 안에 낱말이 "들어 있는지" 본다. ("휴대폰 번호" 안에 "휴대폰")
- **영어 낱말:** 토큰과 "똑같은지" 본다. 들어 있는지로 보면 `name`이 `username` 안에서도 걸리기 때문이다.

### 8.5 점수

종류마다 점수를 매기고 가장 높은 종류를 고릅니다.

| 낱말이 걸린 곳 | 점수 |
| --- | --- |
| label | 3 |
| name 또는 idAttr | 2 |
| placeholder | 2 |
| ariaLabel 또는 title | 2 |
| nearbyText | 1 |

- 한 종류 안에서 같은 곳은 한 번만 셉니다.
- 최고 점수가 2점 미만이면 `unknown`입니다.
- 점수가 같으면 8.3 표의 위쪽 종류가 이깁니다. "비밀번호 확인"은 password와 passwordConfirm 둘 다 걸리지만 위쪽인 passwordConfirm이 됩니다. "상세주소"도 같은 이유로 address2가 됩니다.

### 8.6 묶음 처리

칸 하나만 봐서는 알 수 없는 것을 여기서 정합니다.

- **비밀번호 확인.** 한 form에 password가 2개인데 passwordConfirm이 없으면, 뒤의 것을 passwordConfirm으로 바꾼다. 3개면 마지막 것만 바꾼다(현재, 새, 확인 순서로 봄).
- **성과 이름.** 한 form에 familyName이 있으면, 이웃한 fullName을 givenName으로 바꾼다.
- **나뉜 칸.** 7.4의 묶음 후보 안에서 한 칸이라도 mobile, bizNumber, birthDate, email로 판정됐고 칸 수가 아래와 맞으면 묶음 전체를 그 종류로 정한다. 칸 수가 안 맞으면 묶음을 풀고 칸별 판정을 그대로 둔다.

| 종류 | 칸 수 | 조각 |
| --- | --- | --- |
| mobile | 3 | 3자리, 4자리, 4자리. 첫 칸이 select면 "010" 항목 선택 |
| bizNumber | 3 | 3자리, 2자리, 5자리 |
| birthDate | 3 | birthYear, birthMonth, birthDay로 바꿈 |
| email | 2 | emailLocal, emailDomain으로 바꿈 |

- **라디오.** 묶음 하나를 choiceRadio 하나로 다룬다.
- **체크.** 동의 낱말(동의, 약관, 개인정보, agree, terms, consent, privacy)이 걸리면 동의 칸이다. 그 안에 선택 낱말(선택, 마케팅, 광고, 수신, 이벤트, 혜택, optional, marketing, newsletter)이 있으면 agreeOptional, 없으면 agreeRequired. "전체 동의", "모두 동의"는 unknown으로 둔다. 선택 항목까지 한꺼번에 켜지기 때문이다. 그 밖의 체크는 unknown.
- **select.** 사전이 구체적인 종류(birthYear, emailDomain 등)로 정했으면 그대로, 아니면 choiceSelect.

### 8.7 건드리지 않는 칸

아래 낱말이 label, name, idAttr, placeholder 어디든 걸리면 `unknown`으로 확정합니다. 비목표 N2, N4를 지키는 장치입니다.

| 묶음 | 낱말 |
| --- | --- |
| 인증 | 인증번호, 인증코드, 보안문자, 자동입력방지, otp, verification, captcha, 그리고 autocomplete가 one-time-code |
| 주민등록번호 | 주민, 주민등록, 외국인등록, jumin, rrn, ssn, resident |
| 결제 수단 | 카드번호, 카드, 유효기간, 계좌, cardnumber, ccnumber, cvc, cvv, bankaccount, 그리고 autocomplete가 cc-로 시작 |
| 할인 코드 | 쿠폰, 추천인, 프로모션, coupon, referral, promo |
| 검색 | 검색, 검색어, search, query, keyword |

### 8.8 모양 검사

종류와 칸 모양이 맞지 않으면 `unknown`으로 되돌립니다. AI의 답에도 똑같이 적용합니다.

| 칸 모양 | 허용하는 종류 |
| --- | --- |
| 글자 칸 (type이 text이거나 없음) | 글자로 넣는 종류 전부 |
| type=email | email, emailLocal |
| type=tel | mobile, bizNumber, postalCode, birthDate, number |
| type=password | password, passwordConfirm |
| type=number | number, mobile, bizNumber, postalCode, birthDate, birthYear, birthMonth, birthDay |
| type=date | birthDate |
| type=checkbox | agreeRequired, agreeOptional |
| type=radio | choiceRadio |
| select | choiceSelect, birthYear, birthMonth, birthDay, emailDomain, mobile(첫 조각만) |
| textarea | longText, address1, address2 |
| 그 밖 (url, time, month, week, datetime-local 등) | 없음. 첫 버전에서는 unknown |

---

## 9. 값 만들기

판정 결과와 가상 인물로 칸별 값을 만듭니다. 화면을 건드리지 않는 순수 계산입니다.

### 9.1 가상 인물

화면 하나에 인물 한 명을 만들고, 그 화면에서는 몇 번을 나눠 채우든 같은 사람 정보를 씁니다(G3). 무작위 함수는 바깥에서 넣어 주는 방식으로 만들어서, 자동 테스트에서는 결과가 고정되게 합니다.

**같은 화면에서는 같은 인물.** 한 칸만 채우기(3.7)와 빈 칸만 채우기를 섞어 쓰면 채우기가 여러 번으로 나뉩니다. 그때마다 인물이 바뀌면 이름은 김서연인데 이메일은 다른 사람 것이 됩니다. 그래서 인물을 탭과 화면 표식(`pageToken`, 7.6)에 묶어 임시 저장소에 둡니다(13장).

| 이런 때 | 인물 |
| --- | --- |
| 같은 화면에서 다시 채움 (전체든 한 칸이든) | 그대로 |
| 새로고침, 다른 페이지를 새로 불러옴 | 새로 만듦 |
| 새로고침 없이 화면만 바뀜 (SPA의 화면 이동) | 그대로. 여러 단계로 나뉜 가입 화면을 같은 사람으로 이어 채우기 위해서입니다. 같은 가입을 되풀이할 때는 새로고침하거나 [새 인물로 바꾸기]를 누릅니다 (0.4) |
| 팝업의 [새 인물로 바꾸기] | 새로 만듦. 이미 채운 칸은 바꾸지 않음 |
| 브라우저를 닫음, 탭을 닫음 | 지움 |

새로고침하면 새 인물이 되는 이유: 가입 테스트를 되풀이할 때 같은 아이디와 이메일이 다시 들어가면 "이미 가입된 아이디"에 걸립니다. 화면을 새로 열 때마다 새 사람이 되어야 반복 테스트가 편합니다.

| 항목 | 만드는 규칙 |
| --- | --- |
| 성, 이름 | 9.7의 목록에서 하나씩 고른다. 한글과 로마자가 짝으로 들어 있다 |
| 생년월일 | 만 20~59세가 되는 연도, 1~12월, 1~28일. 28일까지만 쓰면 달마다 다른 날짜 수를 신경 쓰지 않아도 된다 |
| 꼬리표 | 소문자와 숫자로 된 무작위 3자: `k3f`. 인물마다 새로 만든다 |
| 아이디 | 로마자 이름 + 출생연도 뒤 2자리 + 꼬리표: `seoyeon90k3f` |
| 이메일 | 옵션의 고정 이메일이 있으면 그것(아래 "+꼬리표"). 없으면 `seoyeon.kim90.k3f@example.com` |
| 휴대폰 | 옵션의 고정 번호가 있으면 그것. 없으면 `010` + `0000` + 무작위 4자리 |
| 주소 | 9.7의 목록에서 (우편번호, 도로명주소) 한 쌍. 상세주소는 `101동 1001호` 꼴 |
| 회사명 | 9.7의 목록에서 하나 |
| 사업자등록번호 | 9.3 |
| 비밀번호 | 옵션의 테스트 비밀번호. 기본 `Test1234!@` (제안값) |

**이메일이 example.com인 이유.** example.com은 문서와 테스트용으로 따로 떼어 둔 주소라서 실제로 배달되지 않습니다. 실존 인물에게 메일이 가는 사고(S5)를 막습니다.

**꼬리표를 붙이는 이유.** 성씨 20개와 이름 40개만으로 만들면, 가입 테스트를 수십 번 되풀이하는 사이 같은 아이디와 이메일이 다시 나와 "이미 가입된 아이디"에 걸립니다. 꼬리표 3자를 붙이면 경우의 수가 4만 6천 배쯤 늘어납니다(G8). 이 문서의 다른 예시(`seoyeon90`, `seoyeon.kim90@example.com`)는 읽기 쉽게 꼬리표를 뺀 모습입니다.

**고정 이메일의 +꼬리표.** 옵션에 본인 이메일(`me@gmail.com`)을 넣으면 인증 메일을 실제로 받을 수 있지만, 같은 주소로는 두 번 가입할 수 없습니다. "+꼬리표 붙이기"가 켜져 있으면 `me+k3f@gmail.com`처럼 만듭니다. 메일은 같은 편지함으로 오고, 화면은 매번 다른 주소로 봅니다. 많은 메일 서비스가 이 방식을 받지만 `+`가 든 주소를 거부하는 화면도 있어 끌 수 있게 둡니다.

**휴대폰 가운데가 0000인 이유.** 실제 가입자 번호와 겹칠 가능성을 낮추려는 선택입니다(추정: 가운데 자리 0000이 실제로 배정되지 않는지는 확인하지 못했습니다). 인증 문자가 실제로 발송되는 화면에서는 반드시 옵션에 본인의 테스트용 번호를 넣어 쓰세요. 가운데 0000을 거르는 화면을 위해 옵션에 "가운데 자리 무작위"도 둡니다.

**비밀번호가 고정값인 이유.** 테스트하는 사람이 방금 채운 비밀번호를 알아야 다음 화면(로그인)을 이어서 확인할 수 있습니다.

### 9.2 종류별 정상 값

| 내부 코드 | 기본 값 | 칸에 맞추는 규칙 |
| --- | --- | --- |
| fullName | 김서연 | maxLength보다 길면 자른다 |
| familyName, givenName | 김, 서연 | |
| email | seoyeon.kim90@example.com | |
| emailLocal, emailDomain | seoyeon.kim90, example.com | emailDomain이 select면 9.6 |
| mobile | 01000001234 | 하이픈 규칙. 나뉜 칸이면 3·4·4로 자른다 |
| birthDate | 1990-03-15 | 날짜 형식 규칙 |
| birthYear, birthMonth, birthDay | 1990, 3, 15 | 글자 칸의 maxLength가 2면 03, 15. select면 9.6 |
| postalCode | 04524 | |
| address1, address2 | 서울특별시 중구 세종대로 110, 101동 1001호 | maxLength보다 길면 자른다 |
| company | (주)한빛상사 | |
| bizNumber | 검증식을 통과하는 10자리 | 하이픈 규칙(3-2-5). 나뉜 칸이면 3·2·5로 자른다 |
| username | seoyeon90 | minLength보다 짧으면 뒤에 숫자를 붙인다 |
| password, passwordConfirm | Test1234!@ | 9.4 |
| number | 1 | 숫자 규칙 |
| longText | 테스트 입력입니다. 자동으로 채운 값입니다. | maxLength보다 길면 자른다 |

**하이픈 규칙 (mobile, bizNumber).** 위에서부터 보고 처음 맞는 것을 따릅니다.

1. pattern 속성에 `-`가 있으면 넣는다.
2. placeholder에 `-`가 있으면 넣는다. (예: `010-0000-0000`)
3. label, placeholder, nearbyText에 "- 없이", "하이픈 없이", "숫자만"이 있으면 뺀다.
4. type이 number이거나 inputMode가 numeric이면 뺀다.
5. maxLength가 숫자만의 길이(휴대폰 11, 사업자 10)와 같으면 뺀다. 하이픈 포함 길이(13, 12)와 같으면 넣는다.
6. 어느 것도 아니면 뺀다. (추정: 숫자만 받는 화면이 더 많다고 보았습니다)

**날짜 형식 규칙 (birthDate).** type이 date면 `1990-03-15`로 고정입니다. 글자 칸이면 아래 순서로 봅니다.

| 단서 | 넣는 값 |
| --- | --- |
| placeholder가 YYYYMMDD 꼴이거나 maxLength가 8 | 19900315 |
| placeholder가 YYMMDD 꼴이거나 maxLength가 6 | 900315 |
| placeholder에 `.`이 있음 | 1990.03.15 |
| placeholder에 `/`가 있음 | 1990/03/15 |
| 그 밖 | 1990-03-15 |

**숫자 규칙 (number).** min이 있으면 min. min이 없고 max만 있으면 1과 max 중 작은 값. 둘 다 없으면 1. step이 있으면 min에서 step의 배수만큼 떨어진 값. 금액 낱말(금액, 가격, price, amount)이 걸린 칸은 기본을 10000으로 합니다.

### 9.3 사업자등록번호

사업자등록번호 10자리의 마지막 자리는 앞 9자리로 계산하는 검증 숫자입니다. 앞 9자리를 무작위로 만들고 마지막 자리를 계산해 붙입니다.

```js
const WEIGHTS = [1, 3, 7, 1, 3, 7, 1, 3, 5];

/** 앞 9자리(숫자 배열)로 마지막 검증 숫자를 계산한다. */
function bizCheckDigit(first9) {
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += first9[i] * WEIGHTS[i];
  sum += Math.floor((first9[8] * 5) / 10);
  return (10 - (sum % 10)) % 10;
}

/** 10자리가 검증식을 통과하는지 본다. 하이픈은 무시한다. */
function isValidBizNumber(s) {
  const d = String(s).replace(/\D/g, '').split('').map(Number);
  return d.length === 10 && bizCheckDigit(d.slice(0, 9)) === d[9];
}

/** rng는 0 이상 1 미만의 수를 돌려주는 무작위 함수. */
function makeBizNumber(rng) {
  const digit = () => Math.floor(rng() * 10);
  const first3 = [1 + Math.floor(rng() * 8), digit(), digit()]; // 100~899
  const mid2 = [8, 1];                                           // 법인 꼴 (추정, 형식만 맞추면 됨)
  const serial4 = [digit(), digit(), digit(), digit()];
  const first9 = [...first3, ...mid2, ...serial4];
  return [...first9, bizCheckDigit(first9)].join('');
}
```

같은 검증식이 공용 코어 shared/redact-core.js의 `brnValid`에도 있습니다(CleanShot·ClickGuide가 사업자등록번호를 찾아 가릴 때 씀). 단위 시험에서 두 쪽의 결과가 같은지 견줍니다.

검산 예: `124-81-00998`은 (1×1 + 2×3 + 4×7 + 8×1 + 1×3 + 0×7 + 0×1 + 9×3 + 9×5) + floor(9×5÷10) = 118 + 4 = 122, 검증 숫자는 (10 − 2) = 8로 마지막 자리와 같습니다.

주의할 점이 둘 있습니다.

- 이 번호는 형식만 맞는 가짜입니다. 국세청에 실제 등록 여부를 조회하는 화면에서는 "등록되지 않은 번호"로 나오는 것이 정상입니다.
- 우연히 실제 사업자의 번호와 같을 수 있습니다. 그래서 제출을 누르지 않는 원칙(N1)이 중요합니다.

### 9.4 비밀번호

1. 설정의 테스트 비밀번호(`Test1234!@`)를 쓴다.
2. 칸에 pattern, minLength, maxLength가 있으면 맞는지 검사한다.
3. 안 맞으면 차례로 바꿔 본다: 특수문자를 뺀 `Test1234ab`, 더 긴 `Test1234!@Test1234!@`, 숫자와 소문자만 쓴 `test12345678`.
4. 그래도 안 맞으면 채우지 않고 `warnings`에 "비밀번호 규칙을 맞추지 못함"을 남긴다.

passwordConfirm에는 password에 넣은 값과 같은 값을 넣습니다.

### 9.5 틀린 값

틀린 값은 두 가지 방식으로 넣습니다. 팝업의 [틀린 값으로 채우기]는 알아본 칸 전부에, 우클릭 메뉴와 단축키는 커서가 있는 한 칸에만 넣습니다(3.7, 10.6).

종류마다 틀린 값이 여러 가지 있고, 쓸 때마다 다음 것으로 넘어갑니다. 몇 번째인지는 설정의 `invalidCursor`에 적어 둡니다. 틀린 값마다 "9자리", "@ 없음" 같은 짧은 설명을 함께 두어, 한 칸에 넣었을 때 무엇을 넣었는지 알림에 보여 줍니다.

| 내부 코드 | 틀린 값 1 | 틀린 값 2 | 틀린 값 3 |
| --- | --- | --- | --- |
| fullName, familyName, givenName | 빈 값 | 김123 | 한글 51자 |
| email | seoyeon@ | seoyeon.example.com | 빈 값 |
| emailLocal | 빈 값 | 공백이 든 값 | 한글 |
| mobile | 010123456 (9자리) | 010-abcd-1234 | 빈 값 |
| birthDate | 내년 1월 1일 | 1990-13-01 | 1990-02-30 |
| birthYear, birthMonth, birthDay | 3000, 13, 32 | 빈 값 | 글자 "가" |
| postalCode | 1234 (4자리) | abcde | 빈 값 |
| address1, address2 | 빈 값 | 201자 | 특수문자만 |
| company | 빈 값 | !!! | 101자 |
| bizNumber | 검증 숫자만 1 더한 10자리 | 9자리 | 글자 섞임 |
| username | ab (2자) | user name (공백) | 한글아이디 |
| password | 1234, 확인 칸도 1234 | 정상 비밀번호, 확인 칸은 다른 값 | 빈 값 |
| number | min보다 1 작은 값 (min이 없으면 -1) | max보다 1 큰 값 (max가 없으면 999999999999) | 빈 값 |
| longText | 5,000자 | 태그와 이모지가 든 글자 | 빈 값 |
| choiceSelect | 값이 빈 첫 항목 ("선택하세요") | 같음 | 같음 |
| choiceRadio | 아무것도 선택하지 않음 | 같음 | 같음 |
| agreeRequired | 체크하지 않음 | 같음 | 같음 |
| agreeOptional | 체크하지 않음 | 같음 | 같음 |

알아 둘 동작이 셋 있습니다.

- 전체에 넣을 때는 정상 값과 똑같이 "덮어쓰기" 설정을 따릅니다. 꺼져 있으면 빈 칸에만 넣고, 값이 있는 칸은 건드리지 않습니다(10.2).
- 빈 칸에 "빈 값"을 넣을 차례가 오면 바뀌는 것이 없으므로, 그 칸은 다음 틀린 값으로 넘어갑니다.
- 한 칸에만 넣을 때는 그 칸에 값이 있어도 바꿉니다. 직접 고른 칸이기 때문입니다.
- 코드로 값을 넣으면 화면의 최대 글자 수(maxLength)가 적용되지 않습니다. 그래서 "51자" 같은 초과 값이 실제로 들어가고, 서버나 화면의 검사가 이를 잡는지 확인할 수 있습니다.
- type이 date나 number인 칸은 형식에 안 맞는 글자를 아예 받지 않고 빈 값이 됩니다. 이 경우는 실패가 아니라 "빈 값으로 들어감"으로 셉니다.

"태그와 이모지가 든 글자"는 화면이 특수한 글자를 안전하게 보여 주는지 확인하는 흔한 점검용 값입니다. 내 서비스의 테스트 화면에서만 쓰는 것을 전제로 합니다.

### 9.6 선택 칸

| 종류 | 정상 값 모드에서 고르는 것 |
| --- | --- |
| choiceSelect | value가 비어 있지 않고, 잠겨 있지 않고, 글자가 "선택"이나 "--"로 시작하지 않는 첫 항목 |
| birthYear, birthMonth, birthDay (select) | 인물의 값과 value 또는 글자가 같은 항목. "3", "03", "3월"을 모두 같은 것으로 본다. 없으면 choiceSelect 규칙 |
| mobile 첫 조각 (select) | "010" 항목. 없으면 choiceSelect 규칙 |
| emailDomain (select) | 아래 설명 |
| choiceRadio | 잠겨 있지 않은 첫 항목 |
| agreeRequired | 체크 |
| agreeOptional | 그대로 둠 (체크하지 않음) |

**이메일 도메인이 select일 때.** 항목에 "직접입력"이 있으면 그것을 고릅니다. 이어서 나타나는 글자 칸은 10.7의 "한 번 더 채우기"가 example.com으로 채웁니다. "직접입력"이 없으면 첫 항목(예: naver.com)을 고르되 `warnings`에 "실제 메일 도메인이 선택됨, 제출 전 확인"을 남깁니다. 실제 도메인과 가짜 아이디가 합쳐지면 실존하는 주소가 될 수 있기 때문입니다(S5).

### 9.7 자료 목록

`core/data.js`에 둡니다(0.4). 개수는 제안값입니다.

- **성씨 20개.** 김 kim, 이 lee, 박 park, 최 choi, 정 jung, 강 kang, 조 cho, 윤 yoon, 장 jang, 임 lim, 한 han, 오 oh, 서 seo, 신 shin, 권 kwon, 황 hwang, 안 ahn, 송 song, 류 ryu, 홍 hong
- **이름 40개.** 한글과 로마자 짝. 예: 서연 seoyeon, 민준 minjun, 지우 jiwoo, 도윤 doyun, 하은 haeun, 예준 yejun, 수아 sua, 시우 siwoo, 지민 jimin, 현우 hyunwoo, 유나 yuna, 건우 gunwoo. 나머지는 만드는 쪽이 채운다.
- **주소 20쌍.** 시청, 도청, 구청처럼 공개된 관공서의 도로명주소와 우편번호를 짝으로 넣는다. 예: 04524, 서울특별시 중구 세종대로 110. 나머지 19쌍은 만드는 쪽이 우체국 우편번호 검색으로 대조해서 넣는다. 우편번호와 주소가 서로 맞아야 주소 검증이 있는 화면을 통과한다.
- **회사명 20개.** 지어낸 이름. 예: (주)한빛상사, 새벽물산(주), 다온테크, 푸른솔유통. 실제 회사와 겹칠 수 있으나 테스트 값이므로 허용한다.

---

## 10. 칸 채우기와 표시

페이지 안 코드의 두 번째 일입니다. APPLY로 받은 값을 화면에 넣고 결과를 표시합니다.

### 10.1 값 넣기

값을 그냥 대입하면 React나 Vue로 만든 화면은 값이 바뀐 줄 모릅니다. 화면이 알아채게 하려면 브라우저의 원래 대입 기능을 부르고 입력 신호를 함께 보내야 합니다.

```js
function setNativeValue(el, value) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype :
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype :
    HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, value);
}

function fillText(el, value) {
  el.focus({ preventScroll: true });
  setNativeValue(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.blur();
}
```

| action | 하는 일 |
| --- | --- |
| setValue | 위의 `fillText` |
| selectOption | `setNativeValue(select, value)` 뒤에 input, change 신호 |
| setChecked | 지금 상태가 원하는 상태와 다를 때만 `el.click()` |

- 포커스를 줬다가 빼는 이유: 많은 화면이 "칸을 한 번 거쳐 갔을 때"만 오류 문구를 보여 줍니다. 틀린 값 모드에서 오류 문구를 보려면 필요합니다.
- 체크와 라디오에 `click()`을 쓰는 이유: 실제로 누른 것과 같은 신호가 나가서 화면이 가장 확실하게 알아챕니다.
- 칸 사이에 기다리는 시간은 두지 않습니다. 화면 순서대로 한 번에 넣습니다.

### 10.2 덮어쓰기 규칙

| 실행 방식 | "덮어쓰기" 꺼짐 (기본) | "덮어쓰기" 켜짐 |
| --- | --- | --- |
| 전체, 정상 값 | 빈 칸만 채운다. 값이 있는 칸은 건드리지 않고 `skipped`로 센다 | 모든 칸을 채운다 |
| 전체, 틀린 값 | 빈 칸에만 넣는다. 값이 있는 칸은 건드리지 않고 `skipped`로 센다 | 모든 칸을 바꾼다 |
| 한 칸만 (정상 값, 틀린 값) | 설정과 무관하게 그 칸을 바꾼다 | 같음 |

"값이 있으면 무시하고 빈 칸만 채운다"가 전체 채우기의 기본입니다(G7). 덮어쓰기가 꺼진 상태에서 채울 빈 칸이 하나도 없으면 아무것도 바꾸지 않고 "이미 적힌 칸뿐입니다. 바꾸려면 '덮어쓰기'를 켜세요"를 보여 줍니다.

빈 칸인지는 값을 만드는 쪽이 `FieldInfo.isEmpty`로 판단해서, 건너뛸 칸은 APPLY에 아예 넣지 않습니다.

읽기 전용 칸은 모드와 무관하게 postalCode, address1로 판정된 것만 APPLY에 넣습니다(7.1).

### 10.3 넣은 뒤 확인

값을 넣은 직후 칸의 값을 다시 읽어 넣은 값과 같은지 봅니다. 화면이 값을 스스로 고쳐 쓰는 경우(전화번호에 하이픈을 자동으로 넣는 화면 등)가 있으므로, 숫자만 남겨 비교해서 같으면 성공으로 봅니다. 9.5의 date·number 예외도 여기서 처리합니다.

**다르면 다른 방법으로 한 번 더 넣습니다.** 입력 틀을 씌운 칸(전화번호를 자동으로 끊어 주는 칸 등)은 10.1의 방식을 받지 않는 경우가 있습니다. 글자 칸과 textarea에 한해, 칸에 커서를 두고 내용을 전부 고른 뒤 `document.execCommand('insertText', false, value)`로 다시 넣습니다. 사람이 타이핑한 것과 비슷한 신호가 나가서 더 많은 화면이 받아들입니다(추정, 만들 때 확인). 그래도 다르면 `failed`에 넣고 빨강 테두리로 표시합니다.

### 10.4 테두리

| 상태 | 테두리 | 뜻 |
| --- | --- | --- |
| 규칙으로 채움 | 초록 실선 2px | 채움 |
| AI가 맞혀서 채움 | 초록 점선 2px | 채웠지만 AI의 짐작이니 확인 필요 |
| 종류 모름 | 주황 실선 2px | 건드리지 않음 |
| 일부러 틀린 값을 넣음 | 보라 실선 2px | 틀린 값이 들어간 칸 |
| 넣기 실패 | 빨강 실선 2px | 화면이 값을 받지 않음 |

- 화면 배치가 밀리지 않도록 `border`가 아니라 `outline`을 씁니다.
- 원래 있던 outline 값을 기억해 두었다가 5초 뒤, 또는 다음 실행이 시작될 때 되돌립니다.
- 색만으로 구분하지 않도록 실선과 점선을 함께 씁니다.

### 10.5 알림과 확인 막대

- **알림.** 단축키로 실행했을 때 화면 오른쪽 아래에 3초간 뜹니다. 문구는 12.3.
- **확인 막대.** 단축키로 실행했는데 처음 쓰는 사이트일 때 화면 위쪽에 뜹니다(3.4). 브라우저의 기본 확인 창은 쓰지 않습니다. 화면 전체를 멈추게 하기 때문입니다.
- 둘 다 shadow DOM 안에 만들어서 페이지의 꾸밈 규칙과 서로 영향을 주지 않게 합니다.

### 10.6 한 칸만 채우기

흐름은 전체 채우기(5.2)와 같고, 가운데 한 단계만 더 있습니다.

1. SCAN은 평소처럼 화면 전체를 읽는다. 칸 하나의 종류를 정하는 데도 주변 칸이 필요하기 때문이다(비밀번호 확인, 나뉜 칸).
2. 종류 판정도 화면 전체에 한다.
3. **`focusedId`의 칸만 남긴다.** 그 칸이 묶음(7.4)에 속하면 묶음 전체를 남긴다.
4. 값 만들기와 APPLY는 남은 칸에만 한다. 이 화면의 가상 인물을 그대로 쓴다(9.1).
5. 결과는 화면 알림으로 띄운다. 팝업 없이 실행하기 때문이다.

| 경우 | 동작 |
| --- | --- |
| 커서가 채울 수 있는 칸에 없음 | 아무것도 하지 않고 "칸을 먼저 클릭하세요" |
| 그 칸의 종류가 unknown | 넣지 않고 "이 칸은 종류를 몰라 넣지 못했습니다" |
| 그 칸에 이미 값이 있음 | 바꾼다 (10.2) |
| password에 틀린 값 | 그 칸에만 넣는다. 확인 칸은 건드리지 않는다 |
| passwordConfirm에 틀린 값 | 테스트 비밀번호와 다른 값을 넣는다 |
| 읽기 전용 칸 | 7.1의 규칙 그대로. 우편번호와 주소만 넣는다 |
| 처음 쓰는 사이트 | 전체 채우기와 같이 확인 막대를 먼저 띄운다 (14.3) |

**우클릭한 칸을 아는 방법.** 크롬은 익스텐션에 "어느 칸을 우클릭했는지"를 직접 알려 주지 않습니다. 대신 칸을 우클릭하면 그 칸으로 커서가 가므로(추정, 0단계 E8), 커서가 있는 칸을 대상으로 삼습니다. 단축키도 같은 방법이라 두 경로의 코드가 하나로 합쳐집니다.

**우클릭 메뉴가 뜨는 곳.** 글자를 넣는 칸에서만 뜹니다. 목록, 라디오, 체크에서는 뜨지 않으므로 Tab 키로 커서를 옮긴 뒤 단축키를 씁니다.

**AI는 쓰지 않습니다.** 한 칸 채우기에서 그 칸의 종류를 규칙으로 못 맞히면 바로 "종류를 몰라 넣지 못했습니다"로 끝냅니다. 한 칸 때문에 3초를 기다리게 하지 않기 위해서입니다(제안). 전체 채우기로 AI가 이미 맞힌 적이 있어도 그 결과를 기억해 두지 않으므로 마찬가지입니다.

### 10.7 새로 나타난 칸 한 번 더 채우기

무엇을 고르면 칸이 새로 나타나는 화면이 많습니다. 이메일 도메인에서 "직접입력"을 고르면 도메인 칸이, 회원 유형에서 "사업자"를 고르면 사업자등록번호 칸이 나타나는 식입니다. 그대로 두면 그 칸이 비어 제출이 막힙니다. 그래서 전체 채우기에서는 한 번 더 살핍니다.

1. 첫 APPLY가 끝나면 0.3초(제안값) 기다린다.
2. `pass: 2`로 다시 SCAN한다. 페이지 안 코드는 첫 SCAN 때 없던 칸만 돌려준다.
3. 새 칸이 없으면 끝낸다. 있으면 그 칸들에만 판정, 값 만들기, APPLY를 한 번 더 한다. 인물, 모드, 덮어쓰기 규칙은 첫 번째와 같다.
4. 두 번째가 끝나면 더 살피지 않는다.

| 정한 것 | 내용 | 이유 |
| --- | --- | --- |
| 횟수 | 최대 한 번 | 칸이 계속 생기는 화면에서 끝없이 돌지 않게 |
| 적용 범위 | 전체 채우기만. 한 칸 채우기(10.6)와 다음 칸 틀리게(10.8)에는 하지 않음 | 한 칸을 고른 사람은 다른 칸이 바뀌길 기대하지 않음 |
| AI | 두 번째에서는 묻지 않음 | 2초 안에 끝내야 함 (G1) |
| 시간 | 첫 번째가 1.5초(제안값)를 넘겼으면 두 번째를 건너뜀 | 같음 |
| 결과 | 칸 수는 두 번을 합쳐서 보여 줌 | |

페이지 안 코드는 첫 SCAN에서 본 칸을 `runId`별로 기억해 두었다가 두 번째에 견줍니다(7.5의 대응표를 그대로 씀).

### 10.8 다음 칸 틀리게

3.9의 동작입니다. 단축키를 한 번 누를 때마다 지휘자가 아래를 합니다.

1. SCAN하고 화면 전체의 종류를 판정한다.
2. **돌아볼 칸 목록**을 만든다. 종류를 아는 칸을 화면 순서대로 늘어놓되, 묶음(7.4)은 한 칸으로 세고, unknown과 agreeOptional과 채우지 않는 읽기 전용 칸은 뺀다.
3. 임시 저장소에서 이 화면의 "지난번에 틀리게 한 칸"을 읽는다(13장).
4. 칸별 값을 정한다.

| 칸 | 넣는 값 |
| --- | --- |
| 지난번에 틀리게 한 칸 | 정상 값으로 되돌린다. 값이 있어도 바꾼다 |
| 이번에 틀리게 할 칸 (지난번 칸의 다음) | 틀린 값. 값이 있어도 바꾼다 |
| 그 밖의 빈 칸 | 정상 값 (10.2의 기본 규칙) |
| 그 밖의 값이 있는 칸 | 건드리지 않는다 |

5. APPLY하고, 이번에 틀리게 한 칸을 임시 저장소에 적는다.
6. "{i}/{total} {종류} 칸에 틀린 값: {설명}"을 화면 알림으로 띄운다.

세부 규칙입니다.

- **칸을 가리키는 표식.** 임시 번호("f1")는 실행마다 바뀌므로 쓸 수 없습니다. `formIndex`, `name`, `idAttr`, 화면 순서를 이어 붙인 글자를 표식으로 씁니다. 지난번 표식의 칸을 찾지 못하면(화면이 바뀜) 처음 칸부터 다시 시작합니다.
- **틀린 값의 종류.** 한 바퀴 도는 동안은 같은 차례의 틀린 값을 씁니다(전부 "틀린 값 1"). 마지막 칸을 지나면 `invalidCursor`를 1 올려, 다음 바퀴는 "틀린 값 2"로 돕니다. 빈 칸에 "빈 값"은 뜻이 있으므로 건너뛰지 않습니다. 정상 값이 들어 있던 칸을 비우는 것이기 때문입니다.
- **끝.** 마지막 칸 다음에 누르면 마지막 칸을 정상 값으로 되돌리고 "마지막 칸까지 확인했습니다. 다시 누르면 처음부터 시작합니다"를 띄웁니다.
- **AI는 쓰지 않습니다.** 10.6과 같은 이유입니다.
- **새 인물로 바꾸면** 진행 위치도 처음으로 돌아갑니다.

---

## 11. 크롬 내장 AI 연결

**0.4: 첫 버전에서 뺐습니다.** 이 장은 다음 버전에서 AI 보조를 붙일 때 쓸 설계로 남겨 둡니다. 붙일 때는 최소 크롬 버전을 138로 올리고, 저장소 브라우저 시험(Playwright Chromium 131)에서는 확인할 수 없으므로 실제 크롬에서 손으로 확인합니다. 아래 코드 예시는 TypeScript 표기 그대로 두었습니다. 단, 11.7의 E8과 E9는 AI와 상관없는 실험이라 첫 버전의 0단계에서 합니다.

AI는 규칙이 못 맞힌 칸의 종류를 고르는 일만 합니다. 없거나, 느리거나, 틀린 답을 주면 그 답을 버리고 규칙 결과만으로 채웁니다.

### 11.1 확인된 제약

모두 공식 문서(19장)에서 읽은 내용입니다.

| 항목 | 내용 |
| --- | --- |
| 크롬 버전 | 익스텐션은 Chrome 138부터 |
| 운영체제 | Windows 10·11, macOS 13 이상, Linux, Chromebook Plus. 모바일은 안 됨 |
| 저장 공간 | 크롬 프로필이 있는 디스크에 여유 22GB 이상. 내려받은 뒤 여유가 10GB 밑으로 떨어지면 모델이 지워짐 |
| 성능 | 그래픽 메모리 4GB 초과, 또는 메모리 16GB 이상에 CPU 4코어 이상 |
| 지원 언어 | en, ja, es, de, fr. 한국어는 목록에 없음 |
| 첫 사용 | 모델을 따로 내려받아야 함. 데이터 제한이 없는 네트워크 필요 |
| 내려받기 시작 | 사용자 클릭이 있어야 함 |
| 정해진 형식의 답 | `prompt()`의 `responseConstraint`에 JSON 스키마를 주면 그 형식으로 답함 |
| 중단 | `create()`, `prompt()`, `clone()`에 `signal`을 줄 수 있음 |

공식 문서에 적혀 있지 않아 0단계에서 확인할 것은 11.7에 모았습니다.

### 11.2 쓸 수 있는지 판정

```ts
const AI_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export type AiState = 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available';

export async function getAiState(): Promise<AiState> {
  if (!('LanguageModel' in globalThis)) return 'unsupported';
  try {
    return await LanguageModel.availability(AI_OPTIONS);
  } catch {
    return 'unavailable';
  }
}
```

공식 문서가 이름을 밝힌 값은 `unavailable`과 `downloading`뿐입니다. `downloadable`과 `available`은 API 명세의 값으로 알고 있으나(추정) 0단계에서 실제 값을 확인합니다.

| 상태 | 팝업에 보이는 것 |
| --- | --- |
| unsupported, unavailable | "이 컴퓨터에서는 AI 보조를 쓸 수 없습니다" |
| downloadable | [AI 보조 켜기] 버튼 |
| downloading | "AI 모델 내려받는 중 42%" |
| available, 설정에서 꺼짐 | [AI 보조 켜기] 버튼 |
| available, 설정에서 켜짐 | "AI 보조: 켜짐" 과 [끄기] |

### 11.3 내려받기

내려받기는 팝업의 [AI 보조 켜기]를 눌렀을 때만 시작합니다. 사용자 클릭이 필요하기 때문에 팝업에서 직접 부릅니다.

```ts
const session = await LanguageModel.create({
  ...AI_OPTIONS,
  initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }],
  monitor(m) {
    m.addEventListener('downloadprogress', (e) => showProgress(e.loaded)); // 0~1로 보임 (추정)
  },
});
session.destroy();           // 여기서는 내려받기만 시키고 닫는다
await saveSettings({ aiEnabled: true });
```

내려받는 중에 팝업을 닫아도 크롬이 내려받기를 이어 갑니다(추정). 팝업을 다시 열면 11.2의 상태 판정으로 진행 상황을 다시 보여 줍니다.

### 11.4 묻는 내용

칸마다 따로 묻지 않고, 남은 칸을 한 번에 묶어 묻습니다. 한 번에 최대 20칸(제안값)이며, 넘는 칸은 `unknown`으로 둡니다.

```ts
export interface AiFieldInput {
  id: string;
  label: string;        // 0단계 결과에 따라 빈 글자로 보낼 수도 있음 (11.7)
  name: string;
  idAttr: string;
  placeholder: string;
  inputType: string;
}
```

AI가 고를 수 있는 종류는 글자로 넣는 종류와 `unknown`뿐입니다. 선택 칸의 종류는 칸 모양으로 이미 정해지므로 묻지 않습니다.

```ts
export const AI_TYPES = [
  'fullName', 'familyName', 'givenName', 'email', 'mobile', 'birthDate',
  'postalCode', 'address1', 'address2', 'company', 'bizNumber',
  'username', 'password', 'passwordConfirm', 'number', 'longText', 'unknown',
] as const;

export const SYSTEM_PROMPT = `You label HTML form fields for a test-data tool.
For each field you receive, choose exactly one type from the list below.
Labels may be in Korean. Attribute names are often abbreviated English or romanized Korean.
Answer "unknown" whenever you are not sure. Never guess.

Types:
- fullName: a person's full name
- familyName: family name only
- givenName: given name only
- email: e-mail address
- mobile: mobile or contact phone number
- birthDate: date of birth
- postalCode: postal code
- address1: main street address
- address2: address detail such as unit number
- company: company or organization name
- bizNumber: Korean business registration number (10 digits)
- username: login ID
- password: password
- passwordConfirm: password confirmation
- number: a plain quantity or amount
- longText: free text such as a message or memo
- unknown: anything else, including verification codes, card numbers, resident registration numbers, coupon codes and search boxes`;

export const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    fields: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          type: { type: 'string', enum: AI_TYPES },
        },
        required: ['id', 'type'],
        additionalProperties: false,
      },
    },
  },
  required: ['fields'],
  additionalProperties: false,
};
```

### 11.5 부르기, 제한 시간, 답 검사

```ts
export async function classifyWithAi(
  base: LanguageModel,                 // 처음 한 번 만들어 둔 세션 (create()가 돌려준 것)
  fields: AiFieldInput[],
  timeoutMs: number,                   // 기본 3000 (제안값)
): Promise<{ id: string; type: FieldType }[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let session: LanguageModel | null = null;
  try {
    session = await base.clone({ signal: controller.signal });
    const raw = await session.prompt('Fields:\n' + JSON.stringify(fields), {
      responseConstraint: RESPONSE_SCHEMA,
      signal: controller.signal,
    });
    return JSON.parse(raw).fields;
  } catch {
    return null;                       // 늦음, 지원하지 않는 입력, 형식 오류 모두 "답 없음"
  } finally {
    clearTimeout(timer);
    session?.destroy();
  }
}
```

- **타입 선언.** `LanguageModel`은 TypeScript에 기본으로 들어 있지 않습니다. 타입 선언 패키지를 쓰거나(추정: `@types/dom-chromium-ai`), 필요한 만큼 직접 선언합니다.
- **세션 다루기.** 설명서(system prompt)를 넣은 기본 세션을 한 번 만들어 두고, 물을 때마다 복제해서 쓰고 닫습니다. 복제하면 앞선 질문이 쌓이지 않아 답이 서로 섞이지 않습니다. 백그라운드가 꺼졌다 켜지면 기본 세션을 다시 만듭니다.
- **답 검사.** 받은 답은 그대로 믿지 않습니다.

| 검사 | 통과하지 못하면 |
| --- | --- |
| 답 전체가 `null` | AI 없이 진행. `aiNote`에 "AI 응답이 없어 규칙만 사용" |
| `id`가 물어본 칸이 아님 | 그 줄만 버림 |
| `type`이 `AI_TYPES`에 없음 | 그 칸은 unknown |
| 8.8 모양 검사 | 그 칸은 unknown |
| 같은 `id`가 두 번 나옴 | 첫 번째만 씀 |

- **표시.** AI가 맞힌 칸은 `viaAi: true`로 보내 초록 점선 테두리로 구분합니다(10.4).

### 11.6 어디서 부르나

내려받기 시작(11.3)은 항상 팝업입니다. 종류를 묻는 호출(11.5)을 어디서 할지는 0단계 실험 결과로 정합니다.

| 0단계 결과 | 묻는 곳 | 단축키 실행에서 AI |
| --- | --- | --- |
| 백그라운드에서 `LanguageModel`이 보이고, 클릭 없이 세션을 만들 수 있음 | 백그라운드 | 쓸 수 있음 |
| 그 밖의 모든 경우 | 팝업. 백그라운드가 `AI_CLASSIFY` 메시지로 부탁함 | 쓸 수 없음. 규칙만 |

두 경우를 같은 모양으로 다루도록 `src/ai/host.ts`에 창구를 하나 둡니다.

```ts
export interface AiHost {
  /** 지금 이 실행에서 AI에 물을 수 있는지 */
  canAsk(): Promise<boolean>;
  /** 물어서 답을 받거나, 안 되면 null */
  ask(fields: AiFieldInput[], timeoutMs: number): Promise<{ id: string; type: FieldType }[] | null>;
}
```

지휘자는 `AiHost`만 알고, 뒤에서 백그라운드가 직접 부르는지 팝업에 부탁하는지는 모릅니다. 팝업에 부탁하는 방식에서 팝업이 닫혀 있으면 `canAsk()`가 `false`를 돌려줍니다.

### 11.7 0단계 확인 실험

본격적으로 만들기 전에 반나절(제안값)을 써서 아래를 확인합니다. 버튼 하나짜리 실험용 익스텐션이면 충분하고, 실험 코드는 버립니다.

**0.4: 첫 버전의 0단계는 E8과 E9만 합니다.** E1~E7은 AI 보조를 붙일 때 합니다.

- **E8 결과 (2026-12-01, Playwright Chromium 131, Windows 11).** CDP로 실제 마우스 입력 신호(오른쪽 버튼 누름·뗌)를 보내고 `document.activeElement`를 봤습니다. 다른 칸에 커서를 둔 상태에서 오른쪽 버튼을 누르면 글자 칸, textarea, select, 체크, 라디오, 읽기 전용 칸, label 안의 칸, contenteditable, 열린·닫힌 shadow root 안의 칸 모두 커서가 그 칸으로 갔습니다(글자 칸은 커서 위치까지 옮겨짐). 잠긴 칸(`disabled`)만 커서가 문서 본문으로 갔는데, 잠긴 칸은 원래 채우지 않습니다(7.1). 그래서 우클릭 메뉴를 둡니다. 실제 메뉴 항목을 고르는 동작은 CDP로 누를 수 없어, 메뉴를 고른 뒤의 흐름은 단축키와 같은 함수를 부르는 브라우저 시험으로 확인합니다.
- **E9는 실제 화면을 받아서 합니다.** 조사할 화면 2~3개(주소나 화면 이름)가 필요합니다. 셀 항목에 "shadow root 안의 칸"을 더했습니다(0.4).

| 번호 | 확인할 것 | 방법 | 결과에 따른 결정 |
| --- | --- | --- | --- |
| E1 | 팝업과 백그라운드에서 `LanguageModel`이 보이는가 | 양쪽에서 `'LanguageModel' in globalThis` 출력 | 11.6의 표 |
| E2 | `availability()`가 실제로 돌려주는 값 | 내려받기 전, 중, 후에 각각 출력 | 11.2의 상태 이름 확정 |
| E3 | 모델이 준비된 뒤 백그라운드에서 클릭 없이 `create()`가 되는가 | 백그라운드에서 호출 | 11.6의 표 |
| E4 | 영어로 선언한 세션에 한국어 라벨을 넣으면 어떻게 되는가 | 아래 한국어 라벨 20개를 11.4 형식으로 질문 | 오류가 나거나 정확도 80% 미만이면 `label`을 빈 글자로 보냄 |
| E5 | 영어식 칸 이름을 얼마나 맞히는가 | 아래 칸 이름 20개를 질문 | 정확도 70% 미만이면 4단계(AI 보조)를 하지 않음 |
| E6 | 걸리는 시간 | 첫 질문과 그다음 질문의 시간 측정 | 보통 3초를 넘으면 제한 시간을 5초로 올림 |
| E7 | `downloadprogress`의 `loaded` 범위 | 내려받는 동안 출력 | 진행률 표시 계산 |
| E8 | 칸을 우클릭하면 그 칸으로 커서가 가는가 | 우클릭 메뉴를 고른 직후 `document.activeElement` 출력. 글자 칸, textarea에서 각각 | 아니면 우클릭 메뉴를 빼고 단축키만 둔다. 우클릭한 칸을 알려면 코드를 미리 넣어 둬야 하는데, 그러면 "모든 사이트" 권한이 필요해져 S4와 충돌하기 때문 |
| E9 | 실제로 테스트할 화면의 칸 구성 | 실제 화면 3개(제안값)에서 칸을 세어 표로 만든다: 보통 칸, 읽기 전용 칸, div로 만든 맞춤 선택 상자, iframe 안의 칸, shadow root 안의 칸(0.4), 나뉜 칸, 고르면 나타나는 칸 | 맞춤 선택 상자나 iframe 안의 칸이 전체의 20%(제안값)를 넘으면 N3·N8을 첫 버전에 넣을지 다시 정한다. 견본 화면(16.1)도 실제 화면에 가깝게 고친다 |

**E4용 한국어 라벨 20개와 기대하는 답**

| 라벨 | 기대 | 라벨 | 기대 |
| --- | --- | --- | --- |
| 이름 | fullName | 상호 | company |
| 성명 | fullName | 사업자등록번호 | bizNumber |
| 휴대폰 번호 | mobile | 아이디 | username |
| 연락처 | mobile | 비밀번호 | password |
| 이메일 | email | 비밀번호 확인 | passwordConfirm |
| 생년월일 | birthDate | 대표자명 | fullName |
| 주소 | address1 | 담당자 연락처 | mobile |
| 상세주소 | address2 | 수령인 | fullName |
| 우편번호 | postalCode | 배송 요청사항 | longText |
| 회사명 | company | 인증번호 | unknown |

**E5용 칸 이름 20개와 기대하는 답**

| name 속성 | 기대 | name 속성 | 기대 |
| --- | --- | --- | --- |
| usr_nm | fullName | addr1 | address1 |
| mbr_nm | fullName | dtl_addr | address2 |
| hp_no | mobile | brthdy | birthDate |
| mbtlnum | mobile | dob | birthDate |
| telno | mobile | login_id | username |
| bizrno | bizNumber | user_pw | password |
| brno | bizNumber | pw_confirm | passwordConfirm |
| cmpny_nm | company | email_addr | email |
| corp_name | company | memo | longText |
| zip | postalCode | fld_23 | unknown |

---

## 12. 화면과 문구

### 12.1 팝업

팝업은 폭 320px(제안값)의 작은 창이고, 상태에 따라 가운데 부분만 바뀝니다.

| 상태 | 보이는 것 |
| --- | --- |
| 기본 | 두 버튼, "덮어쓰기" 체크, 옵션 링크 (AI 상태 줄은 다음 버전) |
| 처음 쓰는 사이트 | 3.4의 확인 문구와 [맞습니다, 채우기] [취소] |
| 실행 중 | 두 버튼이 눌리지 않는 상태로 바뀌고 "채우는 중…" |
| 결과 | 결과 한 줄. 경고가 있으면 그 아래 한 줄씩 |
| 쓸 수 없는 페이지 | 버튼 없이 안내 문구만 |

- 팝업이 열릴 때 현재 탭의 주소를 보고 "처음 쓰는 사이트"인지, "쓸 수 없는 페이지"인지 먼저 정합니다.
- 아래쪽의 [새 인물로 바꾸기]는 이 화면의 가상 인물을 버리고 새로 만듭니다(9.1). 이미 채운 칸은 바꾸지 않으므로, 새 인물로 다시 채우려면 "덮어쓰기"를 켜고 채웁니다.
- 한 칸만 채우기와 다음 칸 틀리게는 팝업에 없습니다. 우클릭 메뉴와 단축키로만 합니다(3.7, 3.9).
- 종류를 모르는 칸이 있으면 결과 아래에 그 칸의 이름을 최대 10개까지 보여 줍니다. 예: "모름: 업태, 종목". 어느 칸이 비었는지 화면을 훑지 않아도 알 수 있습니다.
- [진단 복사]는 방금 실행의 칸별 판정(칸 이름, 종류, 무엇을 보고 정했는지)을 클립보드에 복사합니다. 칸에 들어간 값은 들어 있지 않습니다. 낱말 사전을 손볼 때와 16.3에서 채움률을 셀 때 씁니다.
- 키보드만으로 쓸 수 있어야 합니다. 팝업이 열리면 [정상 값으로 채우기]에 포커스가 가고, Enter로 실행됩니다.
- 결과와 경고는 화면 낭독기가 읽도록 `role="status"` 영역에 씁니다.

### 12.2 옵션 페이지

| 항목 | 입력 방식 | 기본값 |
| --- | --- | --- |
| 내 테스트용 이메일 | 글자 칸. 비우면 example.com 주소를 만들어 씀 | 비어 있음 |
| +꼬리표 붙이기 | 체크. 내 테스트용 이메일을 `me+k3f@…` 꼴로 바꿔 씀 (9.1) | 켜짐 |
| 내 테스트용 휴대폰 | 글자 칸. 비우면 010-0000-XXXX 꼴을 만들어 씀 | 비어 있음 |
| 휴대폰 가운데 자리 | 0000 고정 / 무작위 | 0000 고정 |
| 테스트 비밀번호 | 글자 칸 | Test1234!@ |
| AI 보조 (다음 버전) | 켜기 / 끄기, 제한 시간(초) | 꺼짐, 3초 |
| 확인한 사이트 목록 | 목록과 [삭제] 버튼 | 비어 있음 |
| 단축키 | 크롬의 단축키 설정 화면(chrome://extensions/shortcuts)으로 가는 안내 | Alt+Shift+F (전체), Alt+Shift+X (한 칸만 틀린 값), Alt+Shift+N (다음 칸 틀리게) |

### 12.3 문구

모두 제안값입니다. `{}` 안은 실행할 때 채워지는 값입니다.

| 상황 | 문구 |
| --- | --- |
| 결과 | {n}칸 채움 · {m}칸 모름 ({s}초) |
| 결과, AI가 도운 칸이 있음 | {n}칸 채움 (AI {a}칸) · {m}칸 모름 ({s}초) |
| 건너뛴 칸이 있음 | 이미 적힌 {k}칸은 그대로 두었습니다 |
| 실패한 칸이 있음 | {f}칸은 화면이 값을 받지 않았습니다 |
| 채울 칸이 없음 | 이 화면에서 채울 칸을 찾지 못했습니다 |
| 쓸 수 없는 페이지 | 이 페이지에서는 사용할 수 없습니다 |
| 처음 쓰는 사이트 | {hostname} 은(는) 처음입니다. 테스트용 화면이 맞습니까? |
| AI가 늦거나 답이 없음 | AI 응답이 없어 규칙만 사용했습니다 |
| AI를 쓸 수 없는 컴퓨터 | 이 컴퓨터에서는 AI 보조를 쓸 수 없습니다 |
| 모델 내려받는 중 | AI 모델 내려받는 중 {p}% |
| 실제 메일 도메인 | 실제 메일 도메인이 선택됐습니다. 제출 전에 확인하세요 |
| 비밀번호 규칙을 못 맞춤 | 이 화면의 비밀번호 규칙을 맞추지 못했습니다 |
| 화면이 응답하지 않음 | 화면이 응답하지 않습니다. 새로고침 후 다시 시도하세요 |
| 단축키 실행 알림 | 테스트 값 채움: {n}칸 · 모름 {m}칸 |
| 우클릭 메뉴 | 테스트 값 채우기 ▸ 이 칸만 틀린 값으로 / 이 칸만 정상 값으로 |
| 한 칸에 틀린 값을 넣음 | {종류} 칸에 틀린 값을 넣었습니다: {설명} |
| 한 칸에 정상 값을 넣음 | {종류} 칸을 채웠습니다 |
| 커서가 칸에 없음 | 칸을 먼저 클릭하세요 |
| 종류를 모르는 칸 | 이 칸은 종류를 몰라 넣지 못했습니다 |
| 채울 빈 칸이 없음 | 이미 적힌 칸뿐입니다. 바꾸려면 "덮어쓰기"를 켜세요 |
| 새 인물로 바꿈 | 새 인물로 바꿨습니다. 다음 채우기부터 적용됩니다 |
| 모르는 칸 이름 | 모름: {이름}, {이름} … |
| 진단 복사 | 판정 결과를 복사했습니다 |
| 다음 칸 틀리게 | {i}/{total} {종류} 칸에 틀린 값: {설명} |
| 다음 칸 틀리게, 끝 | 마지막 칸까지 확인했습니다. 다시 누르면 처음부터 시작합니다 |

0.4: AI에 관한 네 줄(AI가 도운 칸이 있음, AI가 늦거나 답이 없음, AI를 쓸 수 없는 컴퓨터, 모델 내려받는 중)은 AI 보조를 붙이는 다음 버전에서 씁니다.

---

## 13. 저장하는 데이터

`chrome.storage.local`의 `settings` 열쇠 하나에 아래 자료를 저장합니다. 기기 사이 동기화는 하지 않습니다(N6).

```ts
export interface Settings {
  version: 1;
  lastMode: FillMode;               // 기본 'valid'. 단축키 실행에 씀
  overwrite: boolean;               // 기본 false
  fixedEmail: string | null;        // 기본 null
  plusTagging: boolean;             // 기본 true. fixedEmail에 +꼬리표를 붙임 (9.1)
  fixedMobile: string | null;       // 기본 null. 숫자만 저장
  phoneMiddle: 'zeros' | 'random';  // 기본 'zeros'
  testPassword: string;             // 기본 'Test1234!@'
  allowedHosts: string[];           // 기본 []. 확인을 마친 사이트 이름
  invalidCursor: number;            // 기본 0. 틀린 값 모드를 쓸 때마다 1 증가
}
```

- 0.4: AI 설정 세 가지(`aiEnabled` 기본 false, `aiTimeoutMs` 기본 3000, `aiSendLabels` 기본 true)는 AI 보조를 붙이는 다음 버전에서 더합니다.
- 읽을 때 빠진 항목은 기본값으로 채웁니다. `version`이 다르면 기본값으로 보충한 뒤 `version`을 1로 씁니다.
- **디스크에 저장하지 않는 것:** 칸 정보, 채운 값, 가상 인물, 방문한 주소. `allowedHosts`에는 사이트 이름(예: `shop.example.co.kr`)만 들어가고 경로나 주소 전체는 넣지 않습니다.

**잠깐만 기억하는 것.** 가상 인물은 `chrome.storage.session`에 둡니다. 메모리에만 있는 임시 저장소라 브라우저를 닫으면 사라지고, 페이지 안 코드에서는 읽을 수 없습니다.

| 열쇠 | 값 | 지우는 때 |
| --- | --- | --- |
| `persona:{tabId}:{pageToken}` | 6.4의 `Persona` | 탭이 닫힐 때(`chrome.tabs.onRemoved`), [새 인물로 바꾸기]를 누를 때, 브라우저를 닫을 때 |
| `walk:{tabId}:{pageToken}` | 다음 칸 틀리게의 진행 위치: 지난번에 틀리게 한 칸의 표식 (10.8) | 같음 |

같은 탭에서 `pageToken`이 다른 열쇠가 남아 있으면 새 인물을 만들 때 함께 지웁니다. 화면을 옮긴 뒤의 옛 인물이 쌓이지 않게 하기 위해서입니다.

---

## 14. 권한과 안전

### 14.1 권한

| 권한 | 쓰는 이유 | 쓰지 않으면 |
| --- | --- | --- |
| activeTab | 아이콘이나 단축키를 누른 탭에만, 누른 순간에만 접근 | "모든 사이트" 권한이 필요해짐 (S4) |
| scripting | 그 탭에 페이지 안 코드를 넣음 | 칸을 읽고 쓸 수 없음 |
| storage | 13장의 설정과 임시 저장 | 옵션, 확인한 사이트, 화면별 가상 인물을 기억하지 못함 |
| contextMenus | 칸의 우클릭 메뉴에 "이 칸만 채우기" 항목을 넣음 (3.7) | 한 칸만 채우기를 단축키로만 써야 함 |

contextMenus는 메뉴에 항목을 넣는 권한일 뿐 화면 내용에 접근하는 권한이 아니어서 설치 경고를 띄우지 않습니다(추정, 기준 8로 확인). 메뉴를 고른 순간에 activeTab이 그 탭에 주어지는 것은 아이콘이나 단축키와 같습니다.

단축키(`commands`)는 권한이 필요 없습니다. 내장 AI도 별도 권한이 없습니다(확인됨: 공식 문서는 시험판 시절의 권한을 지우라고만 안내합니다).

### 14.2 지키는 약속

각 약속은 16장의 테스트로 확인합니다.

| 약속 | 지키는 방법 | 확인 |
| --- | --- | --- |
| 네트워크 요청 0건 | 코드 어디에도 fetch, XMLHttpRequest, WebSocket, 외부 주소의 이미지나 글꼴을 쓰지 않는다 | 기준 4 |
| 적힌 값을 읽지 않는다 | 값은 7.3의 "비었는지" 계산에만 쓴다. `FieldInfo`에 값 필드가 없다 | 자동 테스트 |
| 제출하지 않는다 | submit, requestSubmit을 부르지 않는다. type이 submit인 요소를 누르지 않는다 | 코드 검색 |
| 기록을 남기지 않는다 | 채운 값과 칸 정보를 디스크와 콘솔에 쓰지 않는다. 개발용 로그에도 칸 종류까지만 쓴다. 가상 인물만 임시 저장소에 두며 브라우저를 닫으면 사라진다(13장) | 코드 검색 |
| 다른 회사의 화면을 건드리지 않는다 | 최상위 문서만 읽는다 | 견본 화면 |
| 진단에 값이 들어가지 않는다 | [진단 복사]가 복사하는 것은 칸 이름과 종류뿐이고, 누를 때만 복사한다 | 자동 테스트 |

첫 버전에는 AI가 없습니다(0.4). AI 보조를 붙이면, AI에 보내는 것은 칸의 제목과 속성 이름뿐이고 이것도 기기 밖으로 나가지 않습니다. 모델을 내려받는 통신은 크롬이 직접 하며 익스텐션의 요청으로 잡히지 않습니다(추정, 그때 기준 4를 잴 때 확인).

### 14.3 사이트 확인

채우기 전에 현재 탭의 사이트 이름을 봅니다.

| 사이트 | 동작 |
| --- | --- |
| localhost, 127.0.0.1, [::1], `.localhost`·`.local`·`.test`로 끝나는 이름 | 묻지 않고 채움 |
| 내 컴퓨터의 파일 (file://) | 묻지 않고 채움. 크롬의 익스텐션 설정에서 "파일 URL에 대한 액세스 허용"을 켜야 동작함 |
| `allowedHosts`에 있는 이름 | 묻지 않고 채움 |
| 그 밖 | 3.4의 확인을 거침. "맞습니다"를 누르면 `allowedHosts`에 추가 |

확인은 실수로 실제 서비스에서 누르는 사고(S1)를 한 번 더 막는 장치입니다. 강제 차단이 아니므로, 실제 서비스의 테스트 계정으로 쓰는 것도 본인 판단으로 할 수 있습니다.

---

## 15. 오류 처리

원칙은 하나입니다. **확실하지 않으면 채우지 않고, 무슨 일이 있었는지 한 줄로 알린다.**

| 상황 | 알아채는 방법 | 동작 | 사용자에게 |
| --- | --- | --- | --- |
| 쓸 수 없는 페이지 | 주소가 chrome:// 등이거나 코드 넣기가 거부됨 | 중단 | 12.3의 문구 |
| 코드 넣기 실패 (그 밖) | 예외 | 중단 | "화면이 응답하지 않습니다…" |
| 채울 칸 없음 | 칸 목록이 비어 있음 | 중단 | 12.3의 문구 |
| 채울 빈 칸 없음 | 칸은 있으나 전부 값이 있고 덮어쓰기가 꺼짐 | 아무것도 바꾸지 않음 | "이미 적힌 칸뿐입니다…" |
| 한 칸 채우기인데 커서가 칸에 없음 | `focusedId`가 `null` | 아무것도 바꾸지 않음 | "칸을 먼저 클릭하세요" |
| 한 칸 채우기인데 종류를 모름 | 그 칸의 판정이 unknown | 아무것도 바꾸지 않음 | "이 칸은 종류를 몰라 넣지 못했습니다" |
| 페이지가 답하지 않음 | SCAN이나 APPLY의 답이 2초(제안값) 안에 없음 | 중단 | "화면이 응답하지 않습니다…" |
| 그사이 화면이 바뀜 | APPLY 때 칸이 화면에서 사라져 있음 | 그 칸만 실패 처리 | 실패한 칸 수 |
| (다음 버전) AI가 늦거나 오류 | 11.5가 `null`을 돌려줌 | 규칙 결과만으로 계속 | "AI 응답이 없어…" |
| 저장소 읽기 실패 | 예외 | 기본 설정으로 계속 | 없음 |
| 팝업이 도중에 닫힘 | 답을 보낼 곳이 없음 | 채우기는 끝까지 한다 | 결과 문구는 못 보지만 테두리 표시로 알 수 있음 |
| 버튼을 연달아 누름 | 탭별 "실행 중" 표시 | 두 번째 요청은 무시 | 버튼이 눌리지 않는 상태 |
| 백그라운드가 도중에 꺼짐 | 드묾. 팝업이 답을 못 받음 | 팝업이 2초 뒤 한 번 다시 요청 | 계속 실패하면 "화면이 응답하지 않습니다…" |

---

## 16. 테스트 계획과 완료 기준

### 16.1 견본 화면 6종

`tests/e2e/test-value-filler/site/`에 넣는 연습용 화면입니다(0.4, 저장소 규칙). 화면마다 "칸 → 기대하는 종류"를 적은 정답 파일(`site/expected/*.json`)을 함께 둡니다. 완료 기준 1의 비율은 이 정답 파일로 셉니다.

| 번호 | 화면 | 만든 방식 | 들어 있는 칸 | 일부러 넣은 함정 |
| --- | --- | --- | --- | --- |
| 1 | 일반 가입 | 순수 HTML, `label for` | 아이디, 비밀번호, 비밀번호 확인, 이름, 생년월일(type=date), 휴대폰 3칸(첫 칸 select), 이메일 2칸(도메인 select, "직접입력" 있음), 성별(라디오), 약관 체크 4개 | 인증번호 칸, 2px짜리 숨은 칸, "전체 동의", "직접입력"을 고르면 나타나는 도메인 칸 |
| 2 | React 가입 | React 방식: 값이 상태로 관리되고, 입력 신호로만 상태가 바뀜. 외부 라이브러리를 쓰지 않으므로 React가 칸 값을 알아채는 방식(값 추적기)을 화면 안에 직접 흉내 냄(0.4) | 이름, 이메일, 휴대폰 1칸(placeholder "숫자만"), 비밀번호, 비밀번호 확인, 가입 경로(select), 소개(textarea) | 라벨 없이 placeholder만 있는 칸, 라벨 "이름"에 name이 `userName`인 칸, 칸을 떠날 때 뜨는 오류 문구 |
| 3 | 주소·배송 | 순수 HTML, 표 배치 | 수령인, 연락처(placeholder 010-0000-0000), 우편번호와 주소(읽기 전용), 상세주소, 배송 요청사항(maxlength 50), 수량(type=number, 1~10) | 표의 `<th>`가 라벨 역할, 읽기 전용 주소 칸, 검색 칸 |
| 4 | 사업자 정보 | 순수 HTML | 상호, 대표자명, 사업자등록번호 3칸, 담당자 이메일, 회사 전화, 사업장 주소 | 라벨 없이 약어 name만 있는 칸(`bizrno`, `cmpny_nm`), 뜻을 알 수 없는 `fld_23`, 사전에 없는 "업태"·"종목" |
| 5 | 영어 가입 | 순수 HTML, autocomplete 표시 | First name, Last name, Email, Phone, Date of birth(select 3개), Company, Password, Confirm password | Coupon code, 검색 칸, Product name 칸 |
| 6 | 웹 컴포넌트 가입 (0.4) | 순수 HTML + 사용자 정의 요소 | 바깥의 아이디, 열린 shadow root 안의 이름·이메일·휴대폰, 닫힌 shadow root 안의 비밀번호·비밀번호 확인 | shadow root 안의 `label for`, 라벨이 바깥 문서에만 있는 칸, shadow root 안의 인증번호 칸 |

견본 화면에는 "제출" 버튼과 간단한 검사 코드를 넣어, 기준 6과 7을 확인할 수 있게 합니다. 제출해도 어디로도 보내지 않고 결과만 화면에 보여 줍니다.

### 16.2 자동 테스트

화면과 무관한 `core/`를 저장소 최상위 `npm test`(Node 내장 시험 도구, 설치할 패키지 없음)로 확인합니다. 시험 파일은 `tests/test-value-filler/`에 둡니다(0.4).

| 대상 | 확인하는 것 |
| --- | --- |
| 사업자등록번호 | 9.3의 검산 예가 통과한다. 만든 번호 100개가 모두 통과한다(기준 5). 검증 숫자를 1 바꾸면 실패한다 |
| 글자 다듬기 | `userName`, `tel1`, `dtl_addr`가 8.4대로 토큰이 된다 |
| 낱말 사전 | 11.7의 한국어 라벨 20개와 칸 이름 20개가 규칙만으로 기대하는 종류가 된다 |
| 건드리지 않는 칸 | 8.7의 낱말이 든 칸이 모두 unknown이 된다 |
| 묶음 처리 | 비밀번호 2개, 성과 이름, 나뉜 칸 4종, 동의 체크의 필수·선택 구분 |
| 모양 검사 | type=email 칸에 mobile이 오면 unknown이 된다 |
| 가상 인물 | 무작위 씨앗이 같으면 결과가 같다. 이메일과 아이디가 이름에서 나온다. 탭과 `pageToken`이 같으면 같은 인물을, 다르면 새 인물을 돌려준다 |
| 형식 맞추기 | 하이픈 규칙 6단계, 날짜 형식 5가지, 숫자 규칙, maxLength 자르기 |
| 비밀번호 | pattern에 맞는 후보를 차례로 고른다. 전부 안 맞으면 채우지 않는다 |
| 틀린 값 | 종류마다 3가지가 차례로 돈다. 빈 칸에는 "빈 값" 차례를 건너뛴다. 틀린 값마다 짧은 설명이 있다 |
| 채우기 계획 | 덮어쓰기 규칙 세 줄(10.2), 읽기 전용 칸 규칙(7.1), 한 칸만 남기기와 묶음 전체 남기기(10.6) |
| AI 답 검사 (다음 버전) | 11.5 표의 다섯 경우 |
| 칸 정보 | `FieldInfo`와 진단 자료에 칸의 값이 들어가지 않는다 |
| 겹치지 않는 값 | 씨앗을 고정해 인물 1,000명을 만들면 아이디가 하나도 겹치지 않는다. +꼬리표는 고정 이메일의 @ 바로 앞에 붙는다 |
| 한 번 더 채우기 | 두 번째에는 새 칸만 다룬다. 두 번을 넘기지 않는다. 한 칸 채우기에서는 하지 않는다 |
| 다음 칸 틀리게 | 누를 때마다 틀린 값이 든 칸이 정확히 하나다. 지난번 칸은 정상 값으로 돌아온다. 마지막 칸 뒤에는 처음으로 돌아간다. 표식의 칸이 사라지면 처음부터 시작한다 |

페이지 안 코드(칸 읽기, 값 넣기)는 견본 화면을 실제 크롬에 띄워 확인합니다.

**이 확인을 자동으로 돌리기를 권합니다.** 익스텐션을 넣은 크롬을 프로그램으로 띄워, 견본 화면 6종을 채우고 정답 파일과 견주는 점검을 만들어 둡니다. 그러면 기준 1, 3, 6, 7, 9, 10, 11을 손으로 되풀이하지 않아도 되고, 낱말 사전을 고칠 때마다 다른 화면이 망가졌는지 바로 알 수 있습니다.

0.4: 저장소의 브라우저 시험(`npm run test:e2e`)에 붙입니다. Playwright의 Chromium(131)에 확장을 올리고 Chrome DevTools Protocol(CDP)로 조작하며, 외부 패키지는 쓰지 않습니다. CDP로는 activeTab(사용자 클릭)을 줄 수 없으므로, 시험용 사본의 manifest에만 `host_permissions: ["<all_urls>"]`를 더합니다(CleanShot 시험과 같은 방식). 팝업 버튼, 단축키, 우클릭 메뉴가 부르는 백그라운드 함수를 시험이 직접 부릅니다.

### 16.3 손으로 하는 점검

견본 화면마다 아래를 확인합니다.

1. 정상 값으로 채우고, 정답 파일과 비교해 맞은 칸 수를 센다.
2. 함정 칸(인증번호, 숨은 칸, 쿠폰, 검색)이 비어 있는지 본다.
3. 값을 하나 직접 적어 둔 뒤 다시 채워서, 그 값이 그대로인지 본다.
4. 제출을 눌러 화면이 값을 인식하는지 본다.
5. 틀린 값으로 채우고, 필수 칸마다 오류 문구가 뜨는지 본다.
6. 단축키로 실행해 알림이 뜨는지 본다.
7. (다음 버전) AI 보조를 켜고 끈 두 경우의 결과를 나란히 적는다.
8. 전체를 정상 값으로 채운 뒤 한 칸을 우클릭해 "이 칸만 틀린 값으로"를 고르고, 그 칸만 바뀌었는지 본다. 단축키로도 한 번 한다.
9. 한 칸에 값을 직접 적어 둔 채 [틀린 값으로 채우기]를 눌러, 적어 둔 값이 그대로인지 본다.
10. 한 칸을 먼저 틀리게 한 뒤 [정상 값으로 채우기]를 눌러, 그 칸은 그대로이고 나머지의 이름과 이메일이 같은 인물인지 본다.
11. "다음 칸 틀리게" 단축키를 끝까지 눌러, 매번 틀린 값이 든 칸이 하나뿐인지 본다.
12. 화면을 새로고침해 두 번 채우고, 아이디와 이메일이 서로 다른지 본다.
13. [진단 복사]를 눌러 붙여 넣어 보고, 칸의 값이 들어 있지 않은지 본다.

### 16.4 완료 기준

아래 열한 가지가 모두 확인되면 첫 버전은 끝입니다. 수치는 제안값입니다. 0.4에서 AI 보조(4단계)를 뺐으므로 기준 1은 규칙만으로 채우고, 기준 2의 "AI 보조 포함 5초"는 없앴습니다. 기준 3은 AI와 상관없는 것(shadow DOM)으로 바꿨습니다. 예전 기준 3("AI를 끈 상태에서 80%")은 기준 1(규칙만으로 90%)이 더 엄격하게 대신합니다.

| 번호 | 기준 | 확인 방법 |
| --- | --- | --- |
| 1 | 견본 화면 6종에서 칸의 90% 이상이 맞는 종류의 값으로 채워진다 | 16.3의 1번을 표로 기록. 브라우저 시험이 정답 파일로 셈 |
| 2 | 버튼을 누른 뒤 2초 안에 채우기가 끝난다 | 결과 문구의 소요 시간 |
| 3 | 웹 컴포넌트 견본 화면(6번)에서 열린·닫힌 shadow root 안의 칸이 채워지고, 그 칸에서 한 칸 채우기가 된다 (0.4) | 브라우저 시험 |
| 4 | 채우는 동안 익스텐션이 보낸 네트워크 요청이 0건이다 | 개발자 도구 네트워크 탭 (페이지, 팝업, 백그라운드 각각) |
| 5 | 만든 사업자등록번호 100개가 모두 검증식을 통과한다 | 자동 테스트 |
| 6 | React 견본 화면에서 채운 뒤 제출하면 "빈 칸" 오류가 나지 않는다 | 16.3의 4번 |
| 7 | 틀린 값 모드에서 견본 화면의 필수 칸마다 오류 문구가 뜬다 | 16.3의 5번 |
| 8 | 설치할 때 "모든 사이트의 데이터 읽기" 경고가 뜨지 않는다 | 새 크롬 프로필에 설치 |
| 9 | 칸 하나를 골라 "이 칸만 틀린 값으로"를 실행하면 그 칸의 값만 바뀌고 다른 칸의 값은 그대로다 | 16.3의 8번 |
| 10 | "덮어쓰기"가 꺼져 있으면 정상 값과 틀린 값 모두 이미 값이 있는 칸을 바꾸지 않는다 | 16.3의 3번, 9번, 10번 |
| 11 | "다음 칸 틀리게"를 누를 때마다 틀린 값이 든 칸은 하나뿐이고 나머지는 정상 값이다 | 16.3의 11번 |

---

## 17. 만드는 순서

1단계만 끝나도 매일 쓸 수 있는 도구가 됩니다. 3단계까지가 첫 버전입니다(0.4). AI 보조(4단계)는 다음 버전 후보입니다.

| 단계 | 하는 일 | 나오는 것 | 끝났다는 표시 |
| --- | --- | --- | --- |
| 0 | 확인 실험 E8, E9 (11.7) | E8·E9의 답 | 우클릭 메뉴를 둘지(E8: 둠), 견본 화면을 고칠지(E9: 실제 화면을 받으면)가 정해짐 |
| 1 | 규칙만으로 채우기 | 5~10장 가운데 전체·정상 값 부분, shadow DOM 안의 칸(7.1), 빈 칸만 채우기와 덮어쓰기, 같은 화면 같은 인물과 겹치지 않는 값(9.1), 넣기 재시도(10.3), 새로 나타난 칸 한 번 더(10.7), 팝업의 기본·결과 상태와 모르는 칸 이름·진단 복사(12.1), 견본 화면 6종, 자동 테스트 | 기준 1, 3, 4, 5, 6, 8 통과. 기준 2와 기준 10의 정상 값 부분 통과 |
| 2 | 틀린 값: 전체, 한 칸, 다음 칸 | 9.5, 10.6, 10.8, 팝업의 두 번째 버튼, 우클릭 메뉴, 단축키 두 개, 보라 테두리 | 기준 7, 9, 10, 11 통과 |
| 3 | 옵션과 다듬기 | 12.2 옵션 페이지, 사이트 확인(14.3), 전체 채우기 단축키와 화면 알림 | 16.3을 처음부터 다시 확인. 여기까지가 AI 없는 완성본 |
| 4 | AI 보조 (다음 버전, 0.4에서 미룸) | 11장, 팝업의 AI 상태 줄, 점선 테두리 | 그때 정함 |

- 사이트 확인(14.3)은 3단계에 있지만, 1~2단계 동안에도 견본 화면(localhost 또는 파일)에서만 쓰면 안전합니다.
- 4단계를 다음 버전에서 한다면 0단계의 E1~E7을 먼저 하고, E5 정확도가 70% 이상일 때만 합니다. 첫 버전은 기준 1을 규칙만으로 채우므로, 낱말 사전은 1단계부터 넉넉히 늘립니다.
- AI 보조를 첫 버전에서 뺀 이유는 4장 끝과 18.5의 "반대로 생각해 보기" 1번에 있습니다.
- 일을 줄여야 하면 2단계의 "다음 칸 틀리게"(10.8)부터 뺍니다. 빼도 나머지는 그대로 동작합니다. 1단계의 "새로 나타난 칸 한 번 더"(10.7)는 빼면 안 됩니다. 이메일 도메인 select에서 "직접입력"을 고른 뒤 나타나는 도메인 칸을 이 기능이 채우므로(9.6), 빼면 그 칸이 빈 채로 남아 제출이 막힙니다(0.4에서 고침. 0.3에는 둘 다 빼도 된다고 잘못 적었음).

### 17.1 구현하며 정한 것 (0.4, 2026-12-01)

첫 버전(0~3단계)을 만들며 이 문서의 글과 다르게 정하거나 더 좁힌 것입니다. 모두 견본 화면 시험, 단위 시험, 마무리 검토(새 눈으로 전체 변경을 읽는 검토)에서 문제가 드러나 정했습니다. 코드는 `test-value-filler/`, 시험은 `tests/test-value-filler/`(단위)와 `tests/e2e/test-value-filler/`(브라우저)에 있습니다.

| 어디 | 정한 것 | 이유 |
| --- | --- | --- |
| 6.2 칸 정보 | select 항목은 50개 → 300개. select 가 첫 항목에 머물러 있는지(`firstOption`, 값이 아니라 위치만)를 더함. 체크의 `required` 는 속성 말고도 항목 글자에 "필수"가 있으면 켬 | 연도 목록이 잘려 출생연도를 못 고름. 아래 7.3, 8.6 |
| 6.5 메시지 | 백그라운드가 `executeScript(func)`로 페이지 안 코드의 `__tvf.handle(메시지)`를 불러 답을 바로 받음 (메시지 모양은 6.5 그대로) | 탭 메시지 수신기를 기다리는 시점 문제가 없음 |
| 7.1 읽지 않는 칸 | 잠긴 fieldset 안의 칸, `nav` 안의 칸, 항목 값이 주소 꼴인 select(바닥글의 "패밀리 사이트", 언어 고르기)를 뺌. 투명(opacity 0)한 글자 칸과 문서 밖으로 밀어 둔 칸은 함정으로 뺌. 반대로 체크·라디오는 숨기고 라벨만 꾸민 경우, select 는 꾸민 상자 아래 투명하게 겹친 경우가 흔해 읽음 | 이동용 select 를 채우면 화면이 다른 주소로 넘어감 |
| 7.2 라벨 | 표에서는 칸이 든 칸(td) 바로 앞의 `<th>`(또는 글자 있는 td)를 라벨로 (한 줄에 라벨·칸이 두 쌍인 표). 편집 가능한 글(contenteditable)은 라벨·앞 글자로 읽지 않음. "-", "@" 같은 구분 기호뿐인 글자는 앞 글자로 안 씀. shadow root 안에서 라벨을 못 찾으면 앞 글자가 있어도 호스트의 바깥 표·legend 를 봄 | 둘째 칸이 첫 `<th>`를 잡아 연락처에 이름이 들어감. 사용자가 적은 글이 진단에 실리면 14.2 와 어긋남 |
| 7.3 select 가 비었는지 | 고른 항목이 안내 항목(값이 빈 항목, "선택…", "--…")일 때만 빈 칸. 단, 생년월일 조각 select 가 첫 항목에 머물러 있으면 빈 칸으로 봄 | 첫 항목이 실제 값(휴대폰 앞자리 010)이면 늘 빈 칸으로 보여 "이미 적힌 칸뿐입니다"가 안 나옴. 안내 항목 없이 올해가 첫 항목인 연도 select 는 채워야 함 |
| 7.4 나뉜 칸 후보 | 구분 기호뿐인 글자에 더해 같은 줄(세로로 겹침)·같은 문서(또는 같은 shadow root)일 때만 | 줄마다 있는 placeholder 만 칸들이 한 묶음이 됨 |
| 8.2 입력 형식 표시 | autocomplete 의 종류가 칸 모양에 안 맞으면(type=email 에 username 등) 다음 단계(type, 사전)로 넘어감 | 이메일로 로그인하는 칸이 비어 제출이 막힘 |
| 8.3 낱말 사전 | 회사명에 회사이름·업체이름·법인이름, 사람 이름이 아닌 "이름"에 prod·prd·nick·company·회사·업체(그리고 nm 도 막음), 상세주소의 "상세"는 라벨 전체가 "상세"일 때만 | "회사 이름", "prod_nm", "상세 내용"이 잘못 판정됨 |
| 8.6 묶음 | 나뉜 칸은 묶음 안 칸들이 따로 받은 종류가 서로 맞을 때만 묶고, 이메일은 2칸과 3칸(아이디 @ 도메인 칸 + 도메인 select). 필수 표시(속성·"[필수]")가 있는 동의는 "수신" 같은 선택 낱말이 있어도 필수. 동의 낱말에 "14세". 이메일 낱말이 든 select 는 항목이 도메인 꼴이거나 "직접입력"이 있을 때만 도메인. 라디오 묶음에 건드리지 않는 항목(카드 등)이 하나라도 있으면 묶음 전체를 건드리지 않음 | 견본 화면과 흔한 한국 가입 화면 |
| 8.7 건드리지 않는 칸 | aria-label·title 도 봄. 이 칸들은 "모름" 개수와 주황 테두리에서 뺌 | 일부러 안 채우는 칸이지 모르는 칸이 아님 |
| 9.2 형식 맞추기 | 하이픈은 칸의 pattern 에 하이픈 있는 값·없는 값을 실제로 맞춰 보고 고름(`[0-9]*`의 '-'는 범위). "- 없이"·"숫자만" 같은 말을 placeholder 의 '-' 보다 먼저 봄. 두 글자 칸의 출생연도는 뒤 두 자리 | 숫자 키패드용 pattern 칸에 하이픈 값이 들어가 브라우저가 제출을 막음 |
| 9.5 틀린 값 | 이메일 도메인 글자 칸의 틀린 값 세 가지(빈 값, 점 없음, 공백)를 더함. 비밀번호 틀린 값 2(정상 비밀번호, 확인 칸만 다름)는 짝으로만 뜻이 있어 한 칸·다음 칸에서는 건너뜀. 나뉜 칸 묶음 안의 select 는 틀린 값에서도 정상 값(010, 직접입력). "태그와 이모지" 값은 `<b>`·`<i>`·`&amp;`·이모지로 | 정상 비밀번호를 넣고 "틀린 값을 넣었습니다"라고 알리던 문제, 도메인 칸이 사라져 되돌릴 때 비는 문제, 이 PC 의 백신이 시험용 글을 문제 삼은 적이 있음 |
| 9.6 선택 칸 | 고를 때 항목 번호도 함께 넘겨 번호로 고름 | "선택하세요"와 "직접입력"이 둘 다 value="" 이면 직접입력을 못 고름 |
| 9.7 주소 | 공개된 관공서 주소 20쌍을 넣었으나 우체국 우편번호 검색으로 대조하지는 못함 (추정) | 주소 검증이 있는 화면에서 맞지 않는 쌍이 있으면 고쳐야 함 |
| 10.1 포커스 | 값을 넣은 뒤 원래 커서가 있던 칸으로 포커스를 돌려놓음 | 같은 칸에서 Alt+Shift+X 를 두 번 누르면 "칸을 먼저 클릭하세요"가 나옴 |
| 10.4·10.5·3.4 | 알림·확인 막대는 닫힌 shadow root 안에 그리고, 확인 막대 단추는 사용자가 실제로 누른 신호만 받음. 막대를 열 때 커서가 있던 칸을 기억했다가 단추를 누르면 그 칸으로 돌려놓고, [맞습니다]에 포커스를 주지 않음. 확인한 사이트 이름이 지금 탭의 사이트와 다르면 채우지도 기억하지도 않음 | 페이지가 스스로 확인하지 못하게, 처음 쓰는 사이트에서 한 칸 채우기가 확인 뒤 "칸을 먼저 클릭하세요"로 끝나던 문제, 칸에 글을 치다 Enter 로 잘못 확인하는 일 |
| 10.6 한 칸만 | 그 칸에 넣을 수 있는 틀린 값이 없으면(안내 항목 없는 select) "이 칸에는 넣을 수 있는 틀린 값이 없습니다" | 아무것도 안 바꾸고 "틀린 값을 넣었습니다"라고 알리던 문제 |
| 10.7 한 번 더 채우기 | 두 번째에는 화면 전체를 같은 번호로 다시 읽어 함께 판정하고, 새로 나타났거나 읽기 전용이 풀린 칸만 채움 | "직접입력" 뒤 나타나는 칸 이름이 email2 면 따로 판정해 이메일 전체가 들어가고, 읽기 전용이다가 풀리는 도메인 칸은 비어 있었음 |
| 10.8 다음 칸 틀리게 | 표식은 form 순서·name·id 로(화면 순서는 둘 다 없을 때만), 같은 표식이 여럿이면 몇 번째인지를 붙임. 틀린 값을 넣을 수 없는 칸은 차례에서 뺌 | 칸이 나타나거나 사라지면 처음부터 다시 돌고, name 이 같은 동의 체크에서 끝없이 돌던 문제 |
| 15 기다리는 시간 | 페이지 안 코드의 답을 2초 → 4초 | 바쁜 PC 에서 코드 넣기가 2초를 넘어 "화면이 응답하지 않습니다"가 한 번 나옴 |
| 12.1 팝업 | 주소 끝 `?tab=<탭 번호>` 를 받으면 그 탭을 대상으로 함 | 브라우저 시험이 팝업을 탭으로 열어 확인 |
| 16.1 견본 화면 | 6종에 검토에서 나온 칸들을 더하고(표 한 줄 두 쌍, 투명 select, 바닥글 이동용 select, [필수] 수신 동의, 안내 항목 없는 생년월일 select, 잠긴 fieldset, contenteditable, 이메일 로그인 칸, 바깥 표 라벨의 웹 컴포넌트), 이메일 도메인 칸 두 가지를 보는 `site/mail.html`을 따로 둠 | 검토에서 찾은 문제가 다시 생기지 않게 |

**결과 (2026-12-01).** 단위 시험 76개, 브라우저 시험 96개(다섯 번 연속 통과), 견본 화면 6종의 판정 73/73(기준 1), 저장소 전체 `npm test` 319개, 배포 zip(`scripts/build-zip.ps1 -Extension test-value-filler`) 22개 파일. 확인하지 못한 것: 실제 크롬에서 아이콘·단축키·우클릭 메뉴를 눌러 보는 것(시험은 같은 함수를 직접 부름), 설치 경고(기준 8), E9 실제 화면, React 가 관리하는 라디오를 틀린 값으로 비우는 것(화면 값만 바뀌고 React 상태는 그대로일 수 있음, 다음 버전 후보).

---

## 18. 열린 질문과 만드는 쪽에 맡기는 것

### 18.1 정해 주셔야 할 것

0.4에서 모두 정했습니다(0장, 2026-11-30).

1. 본인과 팀이 씁니다. 크롬 웹 스토어에는 공개하지 않습니다.
2. 한국어 회원가입, 주문·배송, 사업자 정보 입력 화면을 주로 테스트합니다.
3. 주민등록번호 칸은 채우지 않습니다.

남은 것은 하나입니다. 0단계 E9에 쓸 실제 화면 2~3개(주소나 화면 이름)를 알려 주셔야 합니다. 받기 전에는 견본 화면만으로 만듭니다.

### 18.2 확인하지 못한 것 (추정 모음)

| 내용 | 어디 | 확인 방법 |
| --- | --- | --- |
| 휴대폰 가운데 0000이 실제로 배정되지 않는 번호인지 | 9.1 | 통신 번호 관련 공개 자료 확인. 확인 전에는 고정 번호 옵션을 권장 |
| 하이픈을 기본으로 빼는 것이 맞는지 | 9.2 | 실제로 테스트하는 화면 몇 개로 확인 |
| 사업자등록번호 가운데 두 자리의 뜻 | 9.3 | 형식 검사에는 영향 없음. 필요하면 국세청 안내 확인 |
| `availability()`의 값 이름 네 가지 | 11.2 | 0단계 E2 |
| `downloadprogress`의 `loaded` 범위 | 11.3 | 0단계 E7 |
| 팝업을 닫아도 모델 내려받기가 이어지는지 | 11.3 | 0단계 |
| 모델 내려받기가 익스텐션의 네트워크 요청으로 잡히지 않는지 | 14.2 | 기준 4를 잴 때 |
| TypeScript용 타입 선언 패키지 | 11.5 | 0.4: JavaScript로 바꿔 해당 없음 |
| 칸을 우클릭하면 그 칸으로 커서가 가는지 | 10.6 | 0.4: 확인됨 (E8, 11.7) |
| contextMenus 권한이 설치 경고를 띄우지 않는지 | 14.1 | 기준 8 |
| `execCommand('insertText')`로 넣으면 입력 틀을 씌운 칸이 값을 받는지 | 10.3 | 1단계에서 입력 틀이 있는 칸으로 확인 |
| 자동 점검 도구가 익스텐션을 넣은 크롬을 띄울 수 있는지 | 16.2 | 0.4: 확인됨. 저장소 브라우저 시험이 이미 Playwright Chromium 131에 확장을 올려 씀 |

### 18.3 만드는 쪽에 맡기는 것

파일 이름과 묶는 도구, 테스트 도구, 낱말 사전과 자료 목록의 나머지 항목, 테두리 색의 정확한 값, 팝업의 꾸밈, 견본 화면의 세부 모양. 단, 5.1의 부품 경계와 14.2의 약속은 지켜 주세요.

### 18.4 다음 버전 후보

- 크롬 내장 AI 보조 (11장. 0.4에서 첫 버전에서 뺌)
- 우클릭 메뉴에서 칸의 종류를 직접 지정하기 ("이 칸은 휴대폰이다")
- AI가 맞힌 칸 종류를 화면 단위로 기억해 한 칸 채우기에도 쓰기
- 팝업에서 여러 칸을 골라 채우기
- 같은 사이트 안의 iframe
- 일반 날짜 칸, 일반 전화, 닉네임, 주소(URL) 칸
- div로 만든 맞춤 선택 상자
- 낱말 사전을 옵션에서 직접 고치기
- 자주 쓰는 인물을 저장해 두고 고르기
- 틀린 값을 넣은 뒤 화면이 그 칸을 오류로 표시했는지 세어 보여 주기 (18.5)
- 방금 채운 것 되돌리기 (18.5)
- 경계 인물(미성년자, 한 글자 이름 등)과 경계 값(최대 글자 수에 딱 맞는 값)
- 종류를 모르는 필수 글자 칸에 기본 글자를 넣는 옵션

### 18.5 개선 검토 (0.3)

설계를 처음부터 다시 훑어 개선할 점을 찾았습니다. 첫 버전에 넣을지는 한 가지 기준으로 갈랐습니다. **이미 있는 부품으로 되고, 실제 테스트에서 바로 막히는 문제를 푸는 것만 넣는다.**

**첫 버전에 넣은 것**

| 개선 | 푸는 문제 | 드는 일 | 어디 |
| --- | --- | --- | --- |
| 겹치지 않는 값 | 가입 테스트를 되풀이하면 "이미 가입된 아이디"에 걸린다 | 작음 | 9.1 |
| 넣기에 실패하면 한 번 더 | 입력 틀을 씌운 칸이 값을 받지 않는다 | 작음 | 10.3 |
| 모르는 칸 이름, 진단 복사 | 어느 칸이 왜 비었는지 알기 어렵고, 낱말 사전을 손볼 근거가 없다 | 작음 | 12.1 |
| 새로 나타난 칸 한 번 더 채우기 | 무엇을 고르면 나타나는 칸이 비어 제출이 막힌다 | 중간 | 10.7 |
| 다음 칸 틀리게 | 칸마다 우클릭해 틀리게 하고 되돌리는 일이 번거롭다 | 중간 | 3.9, 10.8 |

**진행 방식에서 바꾼 것**

| 바꾼 것 | 이유 | 어디 |
| --- | --- | --- |
| AI 보조를 마지막 선택 단계로 | 아래 "반대로 생각해 보기" 1번 | 17 |
| 0단계에 실제 화면 조사(E9) | 아래 3번 | 11.7 |
| 견본 화면 자동 점검 권장 | 완료 기준이 11개로 늘어 손으로 되풀이하기 벅차다 | 16.2 |

**미룬 것**

| 개선 | 미룬 이유 |
| --- | --- |
| 틀린 값을 넣은 뒤 화면이 오류로 표시했는지 세기 | 제출해야 검사하는 화면에서는 "표시 안 됨"이 "검사가 없다"로 잘못 읽힌다. 어떻게 보여 줄지 먼저 정해야 한다 |
| 방금 채운 것 되돌리기 | 덮어쓴 값을 되살리려면 원래 값을 잠시 들고 있어야 해서 "적힌 값을 읽지 않는다"(S2)와 부딪힌다. 이 약속을 어떻게 고칠지 먼저 정해야 한다 |
| 경계 인물과 경계 값 | 쓸모는 크지만 종류별 규칙이 한 벌 더 필요하다 |
| 모르는 필수 칸에 기본 글자 넣기 | "확실하지 않으면 채우지 않는다"(15장)와 부딪힌다 |

**반대로 생각해 보기: 이 설계가 틀렸다면 어디서 틀리는가**

1. **AI 보조는 없어도 되는 부품일 수 있습니다.** 한국어 칸은 규칙 사전이 맡고, 내장 AI는 한국어를 공식 지원하지 않으며, 켜려면 디스크 여유 22GB가 필요합니다. 11.7의 표 40개는 규칙만으로 맞도록 낱말 사전을 짰습니다(16.2의 자동 테스트로 확인할 대상). AI가 더해 주는 것은 "사전에 없는 영어식 칸 이름"뿐인데, 그것도 진단 복사로 찾아 사전에 낱말을 더하면 풀립니다. 그래서 AI를 마지막 단계로 돌려, 3단계까지만 해도 완성본이 되게 했습니다. 0.4에서는 이 판단대로 AI를 첫 버전에서 아예 뺐습니다.
2. **기능을 더할수록 "작아서 끝까지 완성하기 쉽다"는 처음의 장점이 줄어듭니다.** 0.1에서 0.3 사이에 완료 기준이 8개에서 11개로 늘었습니다. 줄이려면 "다음 칸 틀리게"와 "새로 나타난 칸 한 번 더"부터 빼세요. 이번에 더한 것 가운데 가장 큽니다.
3. **견본 화면에서만 잘 될 수 있습니다.** 견본 화면(16.1)은 실제 화면을 보지 않고 정한 것입니다. 실제 화면에 div로 만든 선택 상자나 iframe 안의 칸이 많으면 채움률이 크게 떨어집니다. 그래서 0단계에 실제 화면 3개의 칸을 세어 보는 E9를 넣었습니다.

---

## 19. 출처

2026-11-17에 직접 열어 확인한 문서입니다.

- [The Prompt API, Chrome for Developers](https://developer.chrome.com/docs/extensions/ai/prompt-api): 지원 버전, 운영체제와 하드웨어 조건, 지원 언어, `availability()`·`create()`·`prompt()`·`clone()`·`destroy()`의 쓰임, `responseConstraint`, `signal`. 문서의 마지막 갱신일은 2026-08-26.
- [Prompt API for extension, Chromium 문서](https://chromium.googlesource.com/chromium/src/+/main/docs/experiments/prompt-api-for-extension.md): `LanguageModel`을 익스텐션의 화면과 워커에서 확인할 수 있다는 서술. 시험판 시절 문서라 0단계 E1에서 다시 확인.

크롬 익스텐션의 기본 동작(activeTab, scripting, 단축키), 입력 신호를 보내는 방법, 사업자등록번호 검증식은 널리 알려진 내용을 바탕으로 썼고, 검증식은 9.3의 검산과 실행으로 확인했습니다.

---

## 부록 A. 크롬 웹 스토어에 공개할 경우

0.4에서 웹 스토어에는 공개하지 않기로 정했으므로(0장) 하지 않습니다. 나중에 공개하기로 하면 아래가 추가됩니다. 공개 정책은 자주 바뀌므로, 공개를 정한 시점에 공식 안내를 다시 확인해야 합니다(이 부록은 확인하지 않은 추정입니다). 팀 안에서 나눠 쓰는 방법은 저장소의 배포 zip(`scripts/build-zip.ps1`)과 망분리 배포 안내(docs/airgap-deploy.md)를 따릅니다.

- 개발자 계정 등록
- 개인정보 처리방침 페이지 ("수집하는 정보 없음"을 밝히는 한 장)
- 익스텐션의 목적 한 줄 설명과 권한 네 가지의 사용 이유
- 아이콘과 소개 화면 그림
- 심사 대기
- 사용자 안내: 휴대폰 고정 번호 옵션, "제출은 직접 누른다"는 설명

## 부록 B. 낱말 풀이

| 낱말 | 풀이 |
| --- | --- |
| 익스텐션 | 크롬에 덧붙여 쓰는 작은 프로그램 |
| manifest.json | 익스텐션의 신고서. 이름, 필요한 권한, 들어 있는 파일을 적는다 |
| 팝업 | 익스텐션 아이콘을 누르면 뜨는 작은 창 |
| 백그라운드 (service worker) | 화면 없이 뒤에서 일하는 부분. 크롬이 한가하면 재우고 일이 오면 깨운다 |
| 페이지 안 코드 (content script) | 익스텐션이 웹 페이지 안으로 들여보내는 코드. 화면의 칸을 읽고 쓸 수 있는 유일한 부분 |
| 메시지 | 부품끼리 주고받는 쪽지. 팝업, 백그라운드, 페이지 안 코드는 서로 직접 부를 수 없어 쪽지로 일한다 |
| 라벨 | 칸 옆에 붙은 제목 글자. "이름", "휴대폰 번호" |
| placeholder | 빈 칸 안에 흐리게 보이는 안내 글자 |
| name, id 속성 | 화면을 만든 사람이 칸에 붙인 내부 이름. 화면에는 보이지 않는다 |
| autocomplete 속성 | 이 칸에 무엇이 들어가는지 브라우저에 알려 주는 표시 |
| 입력 신호 (이벤트) | "방금 값이 바뀌었다"고 화면에 알리는 신호 |
| React, Vue | 화면을 만드는 데 널리 쓰는 도구. 값이 바뀐 것을 신호로만 알아챈다 |
| iframe | 화면 안에 끼워 넣은 다른 화면. 결제창이 대표적이다 |
| shadow DOM | 화면의 한 구역을 바깥 꾸밈 규칙과 분리해 두는 방법 |
| 검증식 | 번호의 마지막 자리를 앞자리로 계산해, 오타나 엉터리 번호를 걸러 내는 규칙 |
| JSON | 프로그램끼리 자료를 주고받을 때 쓰는 글자 형식 |
| JSON 스키마 | "답은 이런 모양이어야 한다"고 정해 둔 틀 |
| 세션 | AI와 나누는 대화 한 묶음 |
| 순수 계산 | 화면이나 저장소를 건드리지 않고, 받은 것만으로 답을 내는 코드. 자동으로 검사하기 쉽다 |
| TypeScript | 자료의 모양을 미리 적어 두고 실수를 잡아 주는 프로그래밍 언어 |
