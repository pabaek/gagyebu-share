# 가계부

뱅크샐러드 '데이터 내보내기' 파일을 넣으면 달력, 항목별 지출, 월별 추이, 정기 지출로 정리해 주는 웹 페이지입니다.

## 저장 방식 (쓰는 사람이 고름)

- **이 기기에만** (기본): 브라우저의 IndexedDB `gagyebu-share`에만 저장합니다. `boot.js`가 외부 연결을 막고 로그인 코드도 받지 않습니다.
- **로그인해서 동기화**: 숫자 비밀번호로 잠근 뒤 Firestore `gagyebu/{uid}`에 저장합니다. 등록한 계정만 쓸 수 있습니다. 비밀번호가 짧아 저장소 관리자는 풀 수도 있다는 점을 화면에 밝힙니다.

## 파일

- `boot.js` 저장 방식 / `theme.js` 화면 색 / `config.js` Firebase 설정(공개돼도 되는 값)
- `core.js` 파일 읽기와 분류, 예전 웹 가계부에서 옮기기(`fromOld`) / `store.js` 저장과 잠금 / `cloud.js` 로그인과 Firestore
- `dashboard.js`, `catman.js` 화면 / `ui.js` 넣기·백업·잠금 화면 / `mobile.js` 설치·뒤로가기 / `sw.js` 오프라인과 '공유로 받기'
- `firestore.rules` 콘솔에 넣은 규칙의 사본. 이메일은 콘솔에만 적습니다

## 지킬 것

- 내역, 사람 이름, 개인 규칙, 이메일은 저장소에 올리지 않습니다. 개인 규칙은 각자의 저장본 안(`rules`)에만 둡니다.
- 지인의 내역은 이 주소(`/gagyebu-share/`)와 IndexedDB 이름에 묶여 있습니다. 둘 다 바꾸지 않습니다.
- 고치면 `index.html`과 `mobile.js`의 `?v=` 숫자를 올립니다.

## 사용한 라이브러리

d3 (ISC), pako (MIT), Firebase JS SDK (Apache-2.0)
