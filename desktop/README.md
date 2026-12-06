# RODEM 관리자 앱 (Windows)

서버의 관리자 화면(https://rodem-app.vercel.app/admin/)을 앱 창으로 열고, 영수증 출력을 앱 안에서 직접 합니다.
**기존 프린트 서버(start.bat)는 더 이상 켤 필요가 없습니다.**

## 설치
1. https://github.com/2Hg-tndms/rodem-app/releases 에서 가장 위의 `RODEM-Setup-x.x.x.exe` 받기
2. 실행 → "Windows의 PC 보호" 창이 뜨면 **추가 정보 → 실행** (서명 안 된 앱이라 처음에 뜸)
3. 설치 후 바탕화면 **RODEM** 아이콘으로 실행

## 프린터
- 기존과 똑같이 SEWOO 프린터가 **공유 이름 `SEWOO`** 로 공유돼 있어야 합니다.
- 새 주문 자동출력 = 주문증, 재출력 = 주문증 + 영수증
- 자동출력은 "자동출력" 과 "이 컴퓨터에서 출력" 이 둘 다 ON 인 컴퓨터에서만

## 로그인
- 비밀번호 `rodem`. 컴퓨터를 껐다 켜기 전까지 유지됩니다.

## 단축키
- F5 새로고침 · F11 전체화면 · Ctrl +/−/0 확대·축소 · Ctrl+Shift+I 개발자 도구

## 개발
- `npm install` → `npm start` (RODEM_URL 로 다른 주소, RODEM_PRINT_DIR 로 프린터 대신 .prn 파일 저장)
- 출시: `package.json` 의 version 을 올려 main 에 push → GitHub Actions 가 설치 파일을 만들어 Releases(태그 desktop-v버전)에 올림
