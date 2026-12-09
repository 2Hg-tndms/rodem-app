# RODEM 관리자 앱 (Windows)

서버의 관리자 화면(https://rodem-app.vercel.app/admin/)을 앱 창으로 열고, 영수증 출력을 앱 안에서 직접 합니다.
**기존 프린트 서버(start.bat)는 더 이상 켤 필요가 없습니다.**

## 설치
1. https://github.com/2Hg-tndms/rodem-app/releases 에서 가장 위의 `RODEM-Setup-x.x.x.exe` 받기
2. 실행 → "Windows의 PC 보호" 창이 뜨면 **추가 정보 → 실행** (서명 안 된 앱이라 처음에 뜸)
3. 설치 후 바탕화면 **RODEM** 아이콘으로 실행

## 프린터 (v1.1.0~)
- **SEWOO 드라이버만 설치돼 있으면 됩니다.** 프린터 공유 설정·공유 이름은 필요 없어요. 앱이 설치된 SEWOO 프린터를 찾아 바로(RAW) 보냅니다.
- 앱이 켜질 때 드라이버 설치 여부를 확인해요. 없으면 설치 안내 창이 뜹니다 ("이 컴퓨터에서 출력" 이 ON 인 컴퓨터에서만).
- 카운터 위쪽 **프린터** 버튼 → 상태 확인, 프린터 직접 고르기, 테스트 출력
- 드라이버: 프린터 창의 "드라이버 받으러 가기" → https://qr-sewoo.com/product/slk-ts400 (admin.js DRIVER_URL, window.open 으로 기본 인터넷 창). SEWOO TECH Lite Printer Driver. 사용권 조건상 앱·저장소에는 넣지 않음
- 새 주문 자동출력 = 주문증, 재출력 = 주문증 + 영수증
- 자동출력은 "자동출력" 과 "이 컴퓨터에서 출력" 이 둘 다 ON 인 컴퓨터에서만

## 로그인
- 비밀번호 `rodem`. 컴퓨터를 껐다 켜기 전까지 유지됩니다.

## 단축키
- F5 새로고침 · F11 전체화면 · Ctrl +/−/0 확대·축소 · Ctrl+Shift+I 개발자 도구

## 개발
- `npm install` → `npm start` (RODEM_URL 로 다른 주소, RODEM_PRINT_DIR 로 프린터 대신 .prn 파일 저장, RODEM_FAKE_PRINTERS 로 가짜 Windows 프린터 정보 JSON)
- 자동 테스트: GitHub Actions 가 Windows 에서 파일로 저장되는 가짜 "SEWOO Test" 프린터를 만들고 `test/windows-print-test.js` 실행 (통과해야 설치 파일을 만듦)
- 출시: `package.json` 의 version 을 올려 main 에 push → GitHub Actions 가 설치 파일을 만들어 Releases(태그 desktop-v버전)에 올림

## PC 키오스크 RODEM KIOSK (v1.4.0~)
- 같은 폴더에서 두 번째 프로그램으로 만듦: `kiosk-main.js` + `kiosk-builder.json` (`npm run dist:kiosk`, 개발 실행 `npm run start:kiosk`)
- 서버의 키오스크 화면(/kiosk/)을 **전체 화면 키오스크 모드**로 띄움. 화면 꺼짐·절전 방지, Alt+F4·Ctrl+W·Esc 등으로 안 꺼짐, 다른 사이트로 못 나감, 확대 막기
- **끄기: Ctrl + Shift + Q → 관리자 비밀번호(rodem)** → 키오스크 끄기 / 화면 새로고침 / 컴퓨터 켤 때 자동 실행 켜기·끄기 / 새 버전 설치. 비밀번호는 서버에서 확인(연결 안 되면 앱 안의 값으로)
- 처음 설치하면 컴퓨터 켤 때 자동 실행이 켜짐
- 인터넷이 끊기면 안내 화면 → 10초마다 재시도

## 자동 업데이트 (v1.4.0~)
- electron-updater + generic 주소: 관리자 앱 = releases/download/**admin-latest**, PC 키오스크 = releases/download/**kioskpc-latest** (워크플로가 매번 latest.yml·설치 파일을 덮어씀)
- 켜고 15초 뒤, 그다음 4시간마다 확인 → 새 버전을 뒤에서 받아 둠
- 관리자 앱: 카운터 위에 "새 버전 x.y.z 준비됨" 버튼 → 누르면 설치 후 다시 시작. 안 눌러도 앱을 끌 때 설치
- PC 키오스크: 일요일 9~14시(한국)가 아니고 10분 동안 입력이 없으면 저절로 설치 후 다시 시작. 관리 창에서 바로 설치도 가능
- 개발 확인: RODEM_FAKE_UPDATE=1.9.9 → '새 버전 준비됨' 흉내
- v1.3.0 이하에는 업데이트 기능이 없어서 v1.4.0 은 한 번 직접 설치해야 함
