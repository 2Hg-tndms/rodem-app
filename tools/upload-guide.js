// 사용 설명서 PDF를 서버에 올리기 (관리자 앱 오른쪽 아래 '사용 설명서' 버튼이 내려주는 파일)
// 사용: ADMIN_PASSWORD=비밀번호 node tools/upload-guide.js 설명서.pdf [서버주소]
const fs = require('fs');
const file = process.argv[2], server = (process.argv[3] || 'https://rodem-app.vercel.app').replace(/\/$/, '');
if (!file || !process.env.ADMIN_PASSWORD) { console.error('사용: ADMIN_PASSWORD=... node tools/upload-guide.js 파일.pdf [서버]'); process.exit(1); }
fetch(server + '/api/guide', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Password': process.env.ADMIN_PASSWORD },
  body: JSON.stringify({ action: 'upload', pdf: fs.readFileSync(file).toString('base64') })
}).then(r => r.json().then(d => { console.log(r.status, d); if (!r.ok) process.exit(1); }));
