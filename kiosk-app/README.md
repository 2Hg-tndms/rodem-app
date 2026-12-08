# RODEM KIOSK (안드로이드 태블릿)

서버의 키오스크 화면(https://rodem-app.vercel.app/kiosk/)을 앱으로 띄웁니다. **화면 수정은 앱을 다시 설치하지 않아도 바로 반영**돼요.

## 설치
1. 태블릿에서 https://github.com/2Hg-tndms/rodem-app/releases 를 열고 **RODEM KIOSK** 의 `RODEM-KIOSK-x.x.x.apk` 받기
2. 받은 파일 열기 → "출처를 알 수 없는 앱" 허용(설정 화면이 뜨면 이 브라우저 허용) → 설치
3. 홈 화면의 **RODEM KIOSK** 실행

## 동작
- 전체 화면 (위·아래 바 숨김. 가장자리를 밀면 잠깐 보였다 다시 숨음)
- 화면 꺼짐 방지 (앱이 켜져 있는 동안)
- 켤 때 **앱 고정**을 물어봐요 → "고정"을 누르면 손님이 앱 밖으로 나갈 수 없어요
  - 고정 풀기: 기기마다 다름. 보통 **뒤로 + 최근 앱(□) 버튼을 함께 길게** 누르기 (제스처 탐색이면 위로 밀고 잠시 멈추기)
  - "앱을 고정할까요?" 가 안 뜨면: 태블릿 **설정 → 보안(또는 생체 인식 및 보안) → 기타 보안 설정 → 앱 고정** 켜기
- 뒤로 버튼으로 앱이 꺼지지 않음
- 태블릿 글자 크기 설정과 상관없이 화면이 깨지지 않게 글자 크기 고정
- 인터넷이 끊기면 "잠시 연결이 끊겼어요" 화면 → 10초마다 자동 재시도

## 개발
- Capacitor 8 (`kiosk-app/`), 네이티브 동작은 `android/app/src/main/java/cafe/rodem/kiosk/MainActivity.java`
- 출시: `package.json` 의 version 을 올려 main 에 push → GitHub Actions 가 APK 를 만들어 Releases(태그 kiosk-v버전)에 올림
- 서명 키는 **저장소에 넣지 않아요**. GitHub 저장소 Settings → Secrets and variables → Actions 의 `KIOSK_KEYSTORE_B64`(키 파일 base64), `KIOSK_KEY_PASSWORD` 로 서명해요. 같은 키로 서명해야 새 버전을 덮어 설치할 수 있으니 키 파일은 따로 잘 보관하세요. Secret 이 없으면 디버그 키로 만들고 Releases 에는 올리지 않아요.

_첫 출시: 2026-12-09 (서명 키 Secret 등록 후)_
