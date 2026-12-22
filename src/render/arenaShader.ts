/** Вершинная часть: передаём координаты атласа краски и локальные метры грани. */
export const ARENA_VERTEX_PARS = /* glsl */ `
attribute vec2 aPaint;
attribute vec4 aRect;
attribute vec4 aLocal;
attribute vec3 aU;
attribute vec3 aV;
attribute float aLook;
varying vec2 vPaint;
varying vec4 vRect;
varying vec4 vLocal;
varying vec3 vU;
varying vec3 vV;
flat varying float vLook;
`

export const ARENA_VERTEX_MAIN = /* glsl */ `
vPaint = aPaint;
vRect = aRect;
vLocal = aLocal;
vU = normalize(normalMatrix * aU);
vV = normalize(normalMatrix * aV);
vLook = aLook;
`

export const ARENA_FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uPaint;
uniform sampler2D uAO;
uniform sampler2D uNoise;
uniform vec2 uAtlas;
uniform vec3 uTeamA;
uniform vec3 uTeamB;
uniform vec3 uInk;
uniform vec3 uBase[6];
uniform vec3 uLine[6];
uniform vec3 uSunView;
varying vec2 vPaint;
varying vec4 vRect;
varying vec4 vLocal;
varying vec3 vU;
varying vec3 vV;
flat varying float vLook;
float gWet = 0.0;
vec3 gPaintNormal = vec3(0.0);

/** Готовый шум из текстуры: вчетверо дешевле вычисления. px — размер пикселя в метрах. */
vec4 noise(vec2 m, float freq, float px) {
  return textureLod(uNoise, m * freq / 256.0, log2(max(px * freq, 0.001)));
}
/** Линия сетки толщиной w метров. Сглаживание передаётся снаружи, чтобы ветвления были настоящими. */
float gridLine(float x, float period, float w, float aa) {
  float d = abs(fract(x / period - 0.5) - 0.5) * period;
  return 1.0 - smoothstep(w - aa, w + aa, d);
}
float stripe(float x, float period, float aa) {
  float d = abs(fract(x / period) - 0.5) * period - period * 0.25;
  return smoothstep(-aa, aa, d);
}

vec3 clothColor(vec2 m, vec2 fw, float px) {
  float s = stripe(m.x, 2.0, fw.x) + stripe(m.y, 2.0, fw.y);
  return mix(uBase[0], uLine[0], s * 0.5) * (0.97 + 0.03 * noise(m, 14.0, px).r);
}
vec3 waferColor(vec2 m, vec2 fw, float px) {
  float g = max(gridLine(m.x, 0.5, 0.035, fw.x), gridLine(m.y, 0.5, 0.035, fw.y));
  return mix(uBase[1] * (0.94 + 0.1 * noise(m, 5.0, px).r), uLine[1], g);
}
vec3 chocoColor(vec2 m, vec2 fw) {
  vec2 cell = vec2(1.0, 0.75);
  vec2 f = abs(fract(m / cell) - 0.5) * cell * 2.0;
  float bevel = max(smoothstep(cell.x - 0.24, cell.x - 0.2, f.x), smoothstep(cell.y - 0.24, cell.y - 0.2, f.y));
  float groove = max(gridLine(m.x, cell.x, 0.025, fw.x), gridLine(m.y, cell.y, 0.025, fw.y));
  return mix(uBase[2] * mix(1.14, 0.9, bevel), uLine[2], groove);
}
vec3 sugarColor(vec2 m, float px) {
  float grain = noise(m, 38.0, px).r * 0.6 + noise(m, 17.0, px).g * 0.4;
  return mix(uBase[3], uLine[3], smoothstep(0.54, 0.7, grain) * 0.7);
}
vec3 boardColor(vec2 m, vec2 fw, float px) {
  float plank = gridLine(m.y, 0.75, 0.02, fw.y);
  float rings = noise(vec2(m.x * 0.15, m.y + floor(m.y / 0.75) * 2.3), 9.0, px).r;
  return mix(mix(uBase[4], uLine[4], smoothstep(0.52, 0.72, rings) * 0.45), uLine[4] * 0.7, plank);
}
vec3 cookieColor(vec2 m, float px) {
  vec2 cell = floor(m * 2.2);
  vec4 r = textureLod(uNoise, (cell * 7.0 + 0.5) / 256.0, 0.0);
  float chip = 1.0 - smoothstep(0.13, 0.17, length(fract(m * 2.2) - r.rg * 0.5 - 0.25));
  return mix(uBase[5] * (0.93 + 0.12 * noise(m, 7.0, px).r), uLine[5], chip * step(0.35, r.b));
}

vec2 paintAt(vec2 p) {
  return texture2D(uPaint, clamp(p, vRect.xy + 0.5, vRect.zw - 0.5) / uAtlas).rg;
}
`

/** Заменяет чтение обычной текстуры: рисунок поверхности, затем краска сверху. */
export const ARENA_MAP_FRAGMENT = /* glsl */ `
{
  int look = int(vLook + 0.5);
  vec2 m = vLocal.xy;
  vec2 fw = fwidth(m) + 0.0005;
  float px = max(fw.x, fw.y);
  vec3 c;
  if (look == 0) c = clothColor(m, fw, px);
  else if (look == 1) c = waferColor(m, fw, px);
  else if (look == 2) c = chocoColor(m, fw);
  else if (look == 3) c = sugarColor(m, px);
  else if (look == 4) c = boardColor(m, fw, px);
  else c = cookieColor(m, px);

  if (vRect.z > vRect.x) {
    vec2 p = vPaint + (noise(m, 5.0, px).ba - 0.5) * 1.5;
    vec2 t00 = paintAt(p + vec2(-0.7, -0.7));
    vec2 t10 = paintAt(p + vec2(0.7, -0.7));
    vec2 t01 = paintAt(p + vec2(-0.7, 0.7));
    vec2 t11 = paintAt(p + vec2(0.7, 0.7));
    vec2 s = (t00 + t10 + t01 + t11) * 0.25;
    float cover = s.r + s.g;
    if (cover > 0.02) {
      // Восемь клеток на метр: отсюда ширина сглаживания края.
      float w = clamp(px * 5.0, 0.03, 0.4);
      float wet = smoothstep(0.5 - w, 0.5 + w, cover);
      float side = s.g - s.r;
      vec4 lump = noise(m, 3.1, px);
      vec3 paint = mix(uTeamA, uTeamB, smoothstep(-w, w, side));
      // Тёмный ободок: клякса выглядит нарисованной.
      float rim = 1.0 - smoothstep(0.56, 0.74, cover);
      float seam = 1.0 - smoothstep(0.1, 0.32, abs(side));
      paint *= (1.0 - 0.3 * max(rim, seam)) * (0.95 + 0.1 * lump.b);
      c = mix(c, paint, wet);
      gWet = wet;
      // Высота валика по краю кляксы: разность соседних выборок.
      vec4 h = vec4(t00.r + t00.g, t10.r + t10.g, t01.r + t01.g, t11.r + t11.g)
        + abs(vec4(t00.g - t00.r, t10.g - t10.r, t01.g - t01.r, t11.g - t11.r)) * 0.6;
      vec2 slope = vec2(h.x + h.z - h.y - h.w, h.x + h.y - h.z - h.w) * 0.32;
      gPaintNormal = (vU * (slope.x + (lump.r - 0.5) * 0.4) + vV * (slope.y + (lump.g - 0.5) * 0.4)) * wet;
    }
    float ao = texture2D(uAO, clamp(vPaint, vRect.xy + 2.0, vRect.zw - 2.0) / uAtlas).r;
    c *= mix(vec3(0.62, 0.5, 0.56), vec3(1.0), ao);
  }
  // Чернильная кромка по краям граней.
  vec2 e = min(m, vLocal.zw - m);
  c = mix(uInk, c, smoothstep(0.03 - px, 0.03 + px, min(e.x, e.y)));
  diffuseColor.rgb = c;
}
`

export const ARENA_NORMAL_FRAGMENT = /* glsl */ `
#include <normal_fragment_maps>
normal = normalize(normal + gPaintNormal);
`

/** Мокрый блеск: резкий блик солнца и мягкий отсвет у края взгляда. */
export const ARENA_GLOSS_FRAGMENT = /* glsl */ `
{
  vec3 v = normalize(vViewPosition);
  vec3 h = normalize(uSunView + v);
  float sp = pow(max(dot(normal, h), 0.0), 70.0);
  float fr = pow(1.0 - max(dot(normal, v), 0.0), 3.0);
  outgoingLight += gWet * (smoothstep(0.25, 0.5, sp) * 0.55 + fr * 0.22) * vec3(1.0, 0.96, 0.9);
}
#include <opaque_fragment>
`
