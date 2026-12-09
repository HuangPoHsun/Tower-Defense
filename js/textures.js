import * as THREE from 'three';

function makeCanvas(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d'), size };
}

function toTex(canvas, isColor = true, repeat = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

export function createGrassTextures(baseHex = '#4b7f3a', accentHex = '#3c6b2d') {
  const { canvas, ctx, size } = makeCanvas(256);
  const bump = makeCanvas(256);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bump.ctx.fillStyle = '#808080';
  bump.ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 60; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 10 + Math.random() * 24;
    ctx.fillStyle = Math.random() > 0.5 ? accentHex : 'rgba(130, 175, 95, 0.25)';
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 3 + Math.random() * 6;
    const shade = Math.random();
    ctx.strokeStyle = shade > 0.6 ? 'rgba(165, 210, 115, 0.45)' : 'rgba(30, 55, 20, 0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 3, y - len);
    ctx.stroke();

    bump.ctx.fillStyle = shade > 0.5 ? '#b8b8b8' : '#555555';
    bump.ctx.fillRect(x, y, 2, 3);
  }

  return { map: toTex(canvas, true), bumpMap: toTex(bump.canvas, false) };
}

export function createCobbleTextures(baseHex = '#9c8b75', stoneHex = '#b8a995') {
  const { canvas, ctx, size } = makeCanvas(256);
  const bump = makeCanvas(256);

  ctx.fillStyle = '#5c5246';
  ctx.fillRect(0, 0, size, size);
  bump.ctx.fillStyle = '#2a2a2a';
  bump.ctx.fillRect(0, 0, size, size);

  const rows = 4;
  const cols = 4;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cellW * 0.45);
    for (let c = -1; c <= cols; c++) {
      const x = c * cellW + offset + 3;
      const y = r * cellH + 3;
      const w = cellW - 6;
      const h = cellH - 6;
      const tone = Math.random();
      ctx.fillStyle = tone > 0.6 ? stoneHex : tone > 0.25 ? baseHex : '#8a7a65';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      ctx.fill();

      bump.ctx.fillStyle = tone > 0.5 ? '#dcdcdc' : '#b5b5b5';
      bump.ctx.beginPath();
      bump.ctx.roundRect(x, y, w, h, 8);
      bump.ctx.fill();
    }
  }

  for (let i = 0; i < 1200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  return { map: toTex(canvas, true), bumpMap: toTex(bump.canvas, false) };
}

export function createStoneTextures(baseHex = '#7c848c') {
  const { canvas, ctx, size } = makeCanvas(256);
  const bump = makeCanvas(256);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bump.ctx.fillStyle = '#808080';
  bump.ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const s = 1 + Math.random() * 4;
    const light = Math.random() > 0.5;
    ctx.fillStyle = light ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, y, s, s);
    bump.ctx.fillStyle = light ? '#b0b0b0' : '#4a4a4a';
    bump.ctx.fillRect(x, y, s, s);
  }

  return { map: toTex(canvas, true), bumpMap: toTex(bump.canvas, false) };
}

export function createWoodTexture(baseHex = '#6b4423') {
  const { canvas, ctx, size } = makeCanvas(128);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 90; i++) {
    const x = Math.random() * size;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(40, 20, 5, 0.25)' : 'rgba(150, 100, 55, 0.2)';
    ctx.fillRect(x, 0, 1 + Math.random() * 3, size);
  }
  return toTex(canvas, true);
}

export function createLeafTextures(baseHex = '#2d6a32', highlightHex = '#4f9a48') {
  const { canvas, ctx, size } = makeCanvas(128);
  const bump = makeCanvas(128);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bump.ctx.fillStyle = '#707070';
  bump.ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 240; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 4 + Math.random() * 8;
    const bright = Math.random() > 0.45;
    ctx.fillStyle = bright ? highlightHex : 'rgba(18, 48, 20, 0.55)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.65, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();

    bump.ctx.fillStyle = bright ? '#c8c8c8' : '#484848';
    bump.ctx.beginPath();
    bump.ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
    bump.ctx.fill();
  }

  return { map: toTex(canvas, true), bumpMap: toTex(bump.canvas, false) };
}

export function createRoofTileTextures(baseHex = '#9e2a2b', highlightHex = '#b93839') {
  const { canvas, ctx, size } = makeCanvas(256);
  const bump = makeCanvas(256);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bump.ctx.fillStyle = '#404040';
  bump.ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 8;
  const w = size / cols;
  const h = size / rows;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (w * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * w + offset;
      const y = r * h;
      ctx.fillStyle = Math.random() > 0.45 ? highlightHex : baseHex;
      ctx.beginPath();
      ctx.roundRect(x + 1, y + 1, w - 2, h - 2, [2, 2, 10, 10]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(40, 10, 10, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      bump.ctx.fillStyle = '#c8c8c8';
      bump.ctx.beginPath();
      bump.ctx.roundRect(x + 1, y + 1, w - 2, h - 2, [2, 2, 10, 10]);
      bump.ctx.fill();
    }
  }

  return { map: toTex(canvas, true, 2), bumpMap: toTex(bump.canvas, false, 2) };
}

export function createCloudTexture() {
  const { canvas, ctx, size } = makeCanvas(128);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 6 + Math.random() * 14;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(226, 232, 240, 0.35)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTex(canvas, true);
}
