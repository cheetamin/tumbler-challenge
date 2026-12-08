// 지구 지킴이 인증서 (Canvas 로 그려 PNG 저장·인쇄)
import { fmtDateLong } from './shared.js';

const load = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

function pxFrame(x, c, X, Y, W, H, s, color) {
  // 계단형 픽셀 테두리
  x.fillStyle = color;
  x.fillRect(X + s * 2, Y, W - s * 4, s);
  x.fillRect(X + s * 2, Y + H - s, W - s * 4, s);
  x.fillRect(X, Y + s * 2, s, H - s * 4);
  x.fillRect(X + W - s, Y + s * 2, s, H - s * 4);
  x.fillRect(X + s, Y + s, s, s); x.fillRect(X + W - s * 2, Y + s, s, s);
  x.fillRect(X + s, Y + H - s * 2, s, s); x.fillRect(X + W - s * 2, Y + H - s * 2, s, s);
}

function wrap(x, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const ch of para) {
      if (x.measureText(line + ch).width > maxW && line) { out.push(line); line = ch; } else line += ch;
    }
    out.push(line);
  }
  return out;
}

export async function drawCertificate(d) {
  try { await Promise.all([document.fonts.load('60px Jua'), document.fonts.load('bold 30px Galmuri11'), document.fonts.load('bold 86px Galmuri11')]); } catch { /* 글꼴 없으면 기본 글꼴 */ }
  const W = 1080, H = 1528;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.imageSmoothingEnabled = false;
  const [banner, hero, medal, leaf, sprout, tumbler, bg] = await Promise.all([
    load('/assets/frames/title_banner.png'),
    load(d.avatar === 'green' || !d.avatar ? '/assets/characters/green_medal.png' : `/assets/characters/${d.avatar}_idle.png`),
    load('/assets/icons/medal.png'), load('/assets/icons/leaf.png'), load('/assets/icons/seedling.png'), load('/assets/icons/tumbler.png'),
    load('/assets/backgrounds/celebration_podium.webp'),
  ]);
  // 바탕
  x.fillStyle = '#2f6b2c'; x.fillRect(0, 0, W, H);
  if (bg) { x.globalAlpha = 0.55; x.drawImage(bg, 0, 0, W, W); x.drawImage(bg, 0, H - W, W, W); x.globalAlpha = 1; }
  x.fillStyle = '#fff8e2'; x.fillRect(60, 60, W - 120, H - 120);
  pxFrame(x, cv, 48, 48, W - 96, H - 96, 14, '#1d4d22');
  pxFrame(x, cv, 78, 78, W - 156, H - 156, 6, '#a5dc5b');
  if (leaf) for (const [lx, ly, f] of [[92, 92, 1], [W - 172, 92, -1], [92, H - 172, 1], [W - 172, H - 172, -1]]) {
    x.save(); x.translate(lx + 40, ly + 40); x.scale(f, 1); x.drawImage(leaf, -40, -40, 80, 80); x.restore();
  }
  // 제목
  if (banner) x.drawImage(banner, (W - 700) / 2, 110, 700, 373);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = '#1d4d22';
  x.font = 'bold 76px Galmuri11, Jua';
  x.fillText('지구 지킴이', W / 2, 290);
  x.font = 'bold 54px Galmuri11, Jua';
  x.fillText('인증서', W / 2, 376);
  // 캐릭터
  if (hero) x.drawImage(hero, W / 2 - 200, 470, 360, 360);
  if (medal && d.avatar && d.avatar !== 'green') x.drawImage(medal, W / 2 + 130, 520, 150, 150);
  // 이름
  x.font = 'bold 60px Galmuri11, Jua';
  x.fillStyle = '#1d4d22';
  const who = d.showName ? d.name : (d.alias || '지구 지킴이');
  x.fillText(`${who}`, W / 2, 880);
  x.font = 'bold 30px Galmuri11, Jua';
  x.fillStyle = '#4d5e45';
  x.fillText(d.showName && d.alias ? `텀블러 친구 「${d.alias}」` : (d.className || ''), W / 2, 934);
  // 본문
  x.font = '38px Jua';
  x.fillStyle = '#23361f';
  const body = `위 어린이는 ${fmtDateLong(d.start)}부터 ${fmtDateLong(d.end)}까지 ${d.total}일 동안 「학교에서 개인 텀블러 사용하기」 모험에 참여하여, 정직하게 기록하며 지구를 아끼는 마음을 실천하였기에 이 인증서를 드립니다.`;
  wrap(x, body, W - 280).forEach((ln, i) => x.fillText(ln, W / 2, 1010 + i * 54));
  // 통계
  const by = 1230;
  for (const [i, [ico, label, val]] of [[sprout, '실천하기', `${d.yes}/${d.total}일`], [tumbler, '기록하기', `${d.recorded}/${d.total}일`]].entries()) {
    const bx = 170 + i * 380;
    x.fillStyle = '#eaf8d5'; x.fillRect(bx, by, 360, 100);
    pxFrame(x, cv, bx - 6, by - 6, 372, 112, 6, '#1d4d22');
    if (ico) x.drawImage(ico, bx + 14, by + 14, 72, 72);
    x.textAlign = 'left'; x.fillStyle = '#1d4d22'; x.font = '34px Jua';
    x.fillText(label, bx + 96, by + 50);
    x.textAlign = 'right'; x.font = '40px Jua';
    x.fillText(val, bx + 344, by + 50);
  }
  x.textAlign = 'center';
  if (d.promise) {
    x.font = 'bold 26px Galmuri11, Jua'; x.fillStyle = '#3f7a2c';
    const p = wrap(x, `나의 약속: ${d.promise}`, W - 300).slice(0, 2);
    p.forEach((ln, i) => x.fillText(ln, W / 2, 1376 + i * 36));
  }
  x.font = '30px Jua'; x.fillStyle = '#4d5e45';
  x.fillText(`${fmtDateLong(d.issued)} · ${d.title || '용기내 챌린지'}`, W / 2, H - 112);
  return cv;
}

export function downloadCanvas(cv, filename) {
  return new Promise((res) => {
    cv.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      res();
    }, 'image/png');
  });
}

export function printImages(dataUrls) {
  let area = document.getElementById('print-area');
  if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.appendChild(area); }
  area.innerHTML = '';
  for (const u of dataUrls) { const im = new Image(); im.src = u; area.appendChild(im); }
  setTimeout(() => window.print(), 300);
}
