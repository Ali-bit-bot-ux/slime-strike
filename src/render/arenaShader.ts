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
varying vec3 vWorld;
flat varying float vLook;
`

export const ARENA_VERTEX_MAIN = /* glsl */ `
vPaint = aPaint;
vRect = aRect;
vLocal = aLocal;
vU = normalize(normalMatrix * aU);
vV = normalize(normalMatrix * aV);
vLook = aLook;
vWorld = position;
`

export const ARENA_FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uPaint;
uniform sampler2D uAO;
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
varying vec3 vWorld;
flat varying float vLook;
float gWet = 0.0;
vec3 gPaintNormal = vec3(0.0);

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
/** Линия сетки толщиной w метров со сглаживанием по пикселю. */
float gridLine(float x, float period, float w) {
  float d = abs(fract(x / period - 0.5) - 0.5) * period;
  float aa = fwidth(x);
  return 1.0 - smoothstep(w - aa, w + aa, d);
}
float stripe(float x, float period) {
  float d = abs(fract(x / period) - 0.5) * period - period * 0.25;
  float aa = fwidth(x) + 0.001;
  return smoothstep(-aa, aa, d);
}

vec3 clothColor(vec3 base, vec3 line, vec2 m) {
  float s = stripe(m.x, 2.0) + stripe(m.y, 2.0);
  return mix(base, line, s * 0.5) * (0.97 + 0.03 * vnoise(m * 14.0));
}
vec3 waferColor(vec3 base, vec3 line, vec2 m) {
  float g = max(gridLine(m.x, 0.5, 0.035), gridLine(m.y, 0.5, 0.035));
  return mix(base * (0.94 + 0.1 * vnoise(m * 5.0)), line, g);
}
vec3 chocoColor(vec3 base, vec3 line, vec2 m) {
  vec2 cell = vec2(1.0, 0.75);
  vec2 f = abs(fract(m / cell) - 0.5) * cell * 2.0;
  float bevel = max(smoothstep(cell.x - 0.24, cell.x - 0.2, f.x), smoothstep(cell.y - 0.24, cell.y - 0.2, f.y));
  float groove = max(gridLine(m.x, cell.x, 0.025), gridLine(m.y, cell.y, 0.025));
  return mix(mix(base * 1.14, base * 0.9, bevel), line, groove);
}
vec3 sugarColor(vec3 base, vec3 line, vec2 m) {
  float grain = vnoise(m * 38.0) * 0.6 + vnoise(m * 17.0) * 0.4;
  return mix(base, line, smoothstep(0.56, 0.72, grain) * 0.7);
}
vec3 boardColor(vec3 base, vec3 line, vec2 m) {
  float plank = gridLine(m.y, 0.75, 0.02);
  float rings = vnoise(vec2(m.x * 1.3, m.y * 9.0 + floor(m.y / 0.75) * 17.0));
  return mix(mix(base, line, smoothstep(0.55, 0.75, rings) * 0.45), line * 0.7, plank);
}
vec3 cookieColor(vec3 base, vec3 line, vec2 m) {
  vec2 cell = floor(m * 2.2);
  vec2 off = vec2(hash21(cell), hash21(cell + 9.1)) * 0.5 + 0.25;
  float chip = 1.0 - smoothstep(0.13, 0.17, length(fract(m * 2.2) - off));
  chip *= step(0.35, hash21(cell + 3.7));
  return mix(base * (0.93 + 0.12 * vnoise(m * 7.0)), line, chip);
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
  vec3 c = clothColor(uBase[0], uLine[0], m);
  if (look == 1) c = waferColor(uBase[1], uLine[1], m);
  if (look == 2) c = chocoColor(uBase[2], uLine[2], m);
  if (look == 3) c = sugarColor(uBase[3], uLine[3], m);
  if (look == 4) c = boardColor(uBase[4], uLine[4], m);
  if (look == 5) c = cookieColor(uBase[5], uLine[5], m);
  // Чернильная кромка по краям граней.
  vec2 e = min(m, vLocal.zw - m);
  float edge = min(e.x, e.y);
  float aa = fwidth(edge);
  float ink = 1.0 - smoothstep(0.03 - aa, 0.03 + aa, edge);

  if (vRect.z > vRect.x) {
    vec2 warp = vec2(vnoise(vWorld.xz * 5.0 + vWorld.y * 7.0), vnoise(vWorld.zx * 5.0 - vWorld.y * 5.0)) - 0.5;
    vec2 p = vPaint + warp * 1.1;
    vec2 l = paintAt(p + vec2(-0.8, 0.0));
    vec2 r = paintAt(p + vec2(0.8, 0.0));
    vec2 d = paintAt(p + vec2(0.0, -0.8));
    vec2 u = paintAt(p + vec2(0.0, 0.8));
    vec2 mid = paintAt(p);
    vec2 s = (l + r + d + u + mid * 2.0) / 6.0;
    float cover = s.r + s.g;
    float w = clamp(fwidth(cover) * 0.8, 0.02, 0.4);
    float wet = smoothstep(0.5 - w, 0.5 + w, cover);
    float side = s.g - s.r;
    float w2 = clamp(fwidth(side), 0.03, 0.5);
    vec3 paint = mix(uTeamA, uTeamB, smoothstep(-w2, w2, side));
    // Тёмный ободок: клякса выглядит нарисованной.
    float rim = 1.0 - smoothstep(0.56, 0.74, cover);
    float seam = 1.0 - smoothstep(0.1, 0.32, abs(side));
    paint *= 1.0 - 0.3 * max(rim, seam);
    paint *= 0.95 + 0.1 * vnoise(vWorld.xz * 1.7 + vWorld.y);
    c = mix(c, paint, wet);
    gWet = wet;
    float hl = min(l.r + l.g, 1.0) + abs(l.g - l.r) * 0.6;
    float hr = min(r.r + r.g, 1.0) + abs(r.g - r.r) * 0.6;
    float hd = min(d.r + d.g, 1.0) + abs(d.g - d.r) * 0.6;
    float hu = min(u.r + u.g, 1.0) + abs(u.g - u.r) * 0.6;
    vec2 lump = vec2(vnoise(vWorld.xz * 3.1 + 5.0) - 0.5, vnoise(vWorld.zx * 3.1 + 1.0) - 0.5);
    gPaintNormal = (vU * ((hl - hr) * 0.55 + lump.x * 0.35) + vV * ((hd - hu) * 0.55 + lump.y * 0.35)) * wet;
    float ao = texture2D(uAO, clamp(vPaint, vRect.xy + 2.0, vRect.zw - 2.0) / uAtlas).r;
    c *= mix(vec3(0.5, 0.36, 0.42), vec3(1.0), ao);
  }
  c = mix(c, uInk, ink);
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
