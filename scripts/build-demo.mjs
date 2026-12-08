// 미리보기 데모 빌드: public/ 을 복사하고 절대 경로를 상대 경로로 바꾼 뒤, 서버 코드를 브라우저용으로 묶습니다.
// 실행: node scripts/build-demo.mjs  → demo-dist/
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const out = 'demo-dist';
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync('public', out, { recursive: true });
for (const f of ['_headers', 'robots.txt']) fs.rmSync(path.join(out, f), { force: true });
fs.mkdirSync(path.join(out, 'migrations'), { recursive: true });
fs.copyFileSync('migrations/0001_init.sql', path.join(out, 'migrations/0001_init.sql'));
fs.copyFileSync('demo/shim.js', path.join(out, 'demo-shim.js'));
fs.copyFileSync('demo/demo.css', path.join(out, 'css/demo.css'));
fs.copyFileSync('node_modules/sql.js/dist/sql-asm.js', path.join(out, 'sql-asm.js'));
await build({ entryPoints: ['src/worker.js'], bundle: true, format: 'esm', outfile: path.join(out, 'server.js'), platform: 'browser', target: 'es2022' });
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk(out)) {
  if (!/\.(js|css|html)$/.test(f) || f.endsWith('server.js') || f.endsWith('sql-asm.js')) continue;
  let s = fs.readFileSync(f, 'utf8');
  // JS·HTML 안의 이미지 주소는 문서 기준, CSS 안의 주소는 CSS 파일 기준으로 풀립니다.
  const prefix = f.includes(`${path.sep}css${path.sep}`) ? '../' : './';
  s = s.replace(/(['"(`])\/(assets|css|js|fonts|vendor)\//g, `$1${prefix}$2/`);
  fs.writeFileSync(f, s);
}
// 미리보기 창이 예전 파일을 기억하지 않도록 모든 모듈 주소에 버전 붙이기
const V = Date.now().toString(36);
for (const f of walk(out)) {
  if (!f.endsWith('.js') || f.endsWith('sql-asm.js')) continue;
  const src = fs.readFileSync(f, 'utf8').replace(/(from\s+|import\()(['"])(\.{1,2}\/[^'"?]+\.js)\2/g, `$1$2$3?v=${V}$2`);
  fs.writeFileSync(f, src);
}
{
  const ap = path.join(out, 'js/app.js');
  fs.writeFileSync(ap, fs.readFileSync(ap, 'utf8').replace('`../css/${name}`', '`../css/${name}?v=' + V + '`'));
}
let html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
html = html
  .replace('<title>용기내 챌린지: 지구 지킴이의 모험</title>', '<title>용기내 챌린지: 지구 지킴이의 모험 (미리보기)</title>\n  <meta name="claude:search" content="초등학생이 학교에서 개인 텀블러를 사용한 날을 기록하는 16비트 픽셀 RPG 모바일 웹앱 미리보기입니다. 텀블러 캐릭터가 모험 지도를 걸어 일차별 미션을 열고, 실천 기록·친구 응원·학급 정원 성장·인증서와 교사 관리실을 체험할 수 있습니다.">\n  <link rel="stylesheet" href="./css/demo.css">\n  <script src="./sql-asm.js"></script>')
  .replace('<script type="module" src="./js/app.js"></script>', `<script type="module" src="./demo-shim.js?v=${V}"></script>\n  <script type="module" src="./js/app.js?v=${V}"></script>`)
  .replace('href="./css/demo.css"', `href="./css/demo.css?v=${V}"`);
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log('demo built:', walk(out).length, 'files');
