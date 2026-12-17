import type { MedalDesign } from '../../lib/medals';
import { ART, type Side } from './art';
import { edge } from './shape';

/**
 * G-18: a small WebGL drawing of one medal: a thick disc in the medal's shape, its two sides raised by the maps in
 * art.ts, lit by a made-up photo studio. No library. Null where the phone can't do it, so the caller shows a still.
 */
export interface MedalRenderer {
  set(design: MedalDesign, front: Side, back: Side): void;
  /** Turned left and right, and tipped, in radians. */
  draw(yaw: number, pitch: number): void;
  dispose(): void;
}

const THICK = 0.085;      // half the thickness, where the radius is 1
const BEVEL = 0.035;

const VERTEX = `
attribute vec3 at; attribute vec3 out_; attribute vec2 uv; attribute float face;
uniform mat3 turn; uniform float aspect;
varying vec3 normal; varying vec3 where_; varying vec2 on; varying float side; varying vec3 tangent; varying vec3 up;
void main() {
  vec3 p = turn * at;
  normal = turn * out_; where_ = p; on = uv; side = face;
  tangent = turn * vec3(face == 2.0 ? -1.0 : 1.0, 0.0, 0.0);
  up = turn * vec3(0.0, 1.0, 0.0);
  float far = 4.6 - p.z;
  gl_Position = vec4(p.x * 3.95 / aspect, p.y * 3.95, (far - 3.0) / 3.2 * far, far);
}`;

const FRAGMENT = `
precision highp float;
uniform sampler2D frontColour, frontRelief, backColour, backRelief; uniform vec3 metal; uniform vec3 deep;
varying vec3 normal; varying vec3 where_; varying vec2 on; varying float side; varying vec3 tangent; varying vec3 up;

// The studio: a soft box high on the left, a tall strip on the right, a low glow, and a dark floor to give it edges.
vec3 studio(vec3 r, float blur) {
  float sky = smoothstep(-0.55, 0.9, r.y);
  vec3 light = mix(vec3(0.075, 0.07, 0.08), vec3(0.66, 0.68, 0.72), sky * sky);
  float box = smoothstep(0.62 - blur, 0.80 + blur, dot(r, normalize(vec3(-0.50, 0.62, 0.62))));
  float strip = smoothstep(0.16 + blur, 0.05, abs(r.x - 0.56 - r.y * 0.12)) * smoothstep(-0.75, -0.1, r.y) * step(0.0, r.z);
  float low = smoothstep(0.70 - blur, 0.95 + blur, dot(r, normalize(vec3(0.15, -0.80, 0.55))));
  return light + vec3(1.55, 1.50, 1.42) * box + vec3(0.95, 1.0, 1.08) * strip + vec3(0.42, 0.34, 0.26) * low;
}

void main() {
  vec3 n = normalize(normal); vec3 v = normalize(vec3(0.0, 0.0, 4.6) - where_);
  vec3 colour = metal; float enamel = 0.0; float shade = 1.0; float blur = 0.10;
  if (side > 0.5) {
    vec4 relief = side < 1.5 ? texture2D(frontRelief, on) : texture2D(backRelief, on);
    colour = (side < 1.5 ? texture2D(frontColour, on) : texture2D(backColour, on)).rgb;
    vec2 slope = (relief.rg - 0.5) * 2.0 * (4.4 - 2.6 * relief.b);
    n = normalize(n + normalize(tangent) * slope.x + normalize(up) * slope.y);
    enamel = relief.b; shade = relief.a;
  } else if (side < -0.5) {
    // The edge of a coin: fine ridges all the way round.
    float ridge = sin(on.x * 520.0);
    n = normalize(n + normalize(cross(n, up) + 0.0001) * ridge * 0.35);
    colour = mix(deep, metal, 0.6 + 0.4 * ridge); blur = 0.16;
  }
  colour = colour * colour;                                  // to linear light
  float facing = clamp(dot(n, v), 0.0, 1.0);
  vec3 r = reflect(-v, n);
  float edgeOn = pow(1.0 - facing, 5.0);
  vec3 asMetal = studio(r, blur) * mix(colour, vec3(1.0), edgeOn * 0.7) * 1.18 + colour * 0.10;
  float lit = 0.42 + 0.62 * clamp(dot(n, normalize(vec3(-0.45, 0.65, 0.75))), 0.0, 1.0);
  vec3 asEnamel = colour * lit * 1.12 + studio(r, 0.03) * (0.035 + 0.5 * edgeOn);
  vec3 c = mix(asMetal, asEnamel, enamel) * mix(0.45, 1.0, shade);
  c = c * (1.0 + c * 0.18) / (1.0 + c * 0.62);               // rolls the brightest parts off gently
  gl_FragColor = vec4(sqrt(clamp(c * 1.18, 0.0, 1.0)), 1.0);
}`;

/** x y z, outward x y z, u v, face: 1 front, 2 back, 0 the sloped rim, -1 the edge. */
function build(design: MedalDesign): Float32Array {
  const STEPS = 240;
  const out: number[] = [];
  const at = (i: number) => {
    const a = (i / STEPS) * 2 * Math.PI;
    const r = edge(design.shape, a);
    return { x: r * Math.cos(a), y: r * Math.sin(a), along: i / STEPS };
  };
  const outward = (i: number) => {
    const before = at(i - 0.5); const after = at(i + 0.5);
    const dx = after.y - before.y; const dy = before.x - after.x;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };
  const inner = 1 - BEVEL;
  const flat = (i: number, z: 1 | -1) => { const p = at(i); return [p.x * inner, p.y * inner, z * THICK, 0, 0, z, 0.5 + z * p.x * inner * 0.5, 0.5 - p.y * inner * 0.5, z > 0 ? 1 : 2]; };
  for (let i = 0; i < STEPS; i += 1) {
    const [a, b] = [at(i), at(i + 1)];
    const [na, nb] = [outward(i), outward(i + 1)];
    out.push(0, 0, THICK, 0, 0, 1, 0.5, 0.5, 1, ...flat(i, 1), ...flat(i + 1, 1));
    out.push(0, 0, -THICK, 0, 0, -1, 0.5, 0.5, 2, ...flat(i + 1, -1), ...flat(i, -1));
    for (const z of [1, -1] as const) {
      const rim = (p: typeof a, n: typeof na, outer: boolean) => (outer
        ? [p.x, p.y, z * (THICK - BEVEL * 0.8), n.x * 0.85, n.y * 0.85, z * 0.5, 0, 0, 0] : [p.x * inner, p.y * inner, z * THICK, n.x * 0.35, n.y * 0.35, z, 0, 0, 0]);
      const quad = [rim(a, na, false), rim(a, na, true), rim(b, nb, true), rim(a, na, false), rim(b, nb, true), rim(b, nb, false)];
      out.push(...(z > 0 ? quad : quad.reverse()).flat());
    }
    const wall = (p: typeof a, n: typeof na, z: number) => [p.x, p.y, z * (THICK - BEVEL * 0.8), n.x, n.y, 0, p.along, 0, -1];
    out.push(...wall(a, na, 1), ...wall(a, na, -1), ...wall(b, nb, -1), ...wall(a, na, 1), ...wall(b, nb, -1), ...wall(b, nb, 1));
  }
  return new Float32Array(out);
}

const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const METAL: Record<MedalDesign['metal'], [string, string]> = { gold: ['#f3c766', '#b97f22'], silver: ['#dfe3e8', '#8f959e'], bronze: ['#d99a6c', '#8a4c28'], graphite: ['#80868f', '#3a3e45'] };

export function createRenderer(canvas: HTMLCanvasElement): MedalRenderer | null {
  const options: WebGLContextAttributes = { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' };
  let gl: WebGLRenderingContext | null = null;
  try { gl = canvas.getContext('webgl', options); } catch { /* Blocked or not there. */ }
  if (!gl) return null;
  const g = gl;
  const program = g.createProgram()!;
  for (const [type, source] of [[g.VERTEX_SHADER, VERTEX], [g.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = g.createShader(type)!;
    g.shaderSource(shader, source); g.compileShader(shader); g.attachShader(program, shader);
    if (!g.getShaderParameter(shader, g.COMPILE_STATUS)) { if (import.meta.env.DEV) console.error(g.getShaderInfoLog(shader)); return null; }
  }
  g.linkProgram(program);
  if (!g.getProgramParameter(program, g.LINK_STATUS)) return null;
  g.useProgram(program);
  g.enable(g.DEPTH_TEST);
  const buffer = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, buffer);
  const stride = 9 * 4;
  for (const [name, size, from] of [['at', 3, 0], ['out_', 3, 3], ['uv', 2, 6], ['face', 1, 8]] as const) {
    const place = g.getAttribLocation(program, name);
    g.enableVertexAttribArray(place); g.vertexAttribPointer(place, size, g.FLOAT, false, stride, from * 4);
  }
  const uniform = (name: string) => g.getUniformLocation(program, name);
  const [turn, aspect, metal, deep] = [uniform('turn'), uniform('aspect'), uniform('metal'), uniform('deep')];
  const textures = ['frontColour', 'frontRelief', 'backColour', 'backRelief'].map((name, i) => {
    const texture = g.createTexture();
    g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, texture);
    g.uniform1i(uniform(name), i);
    for (const [key, value] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR]] as const) {
      g.texParameteri(g.TEXTURE_2D, key, value);
    }
    return texture;
  });
  // Sharp enough when the medal is drawn small, where the browser has WebGL 1 rules about sizes: scale to a power of two.
  const POWER = 1024;
  const scaled = (source: HTMLCanvasElement) => {
    const to = document.createElement('canvas'); to.width = to.height = POWER;
    to.getContext('2d')!.drawImage(source, 0, 0, POWER, POWER);
    return to;
  };
  let vertices = 0;
  return {
    set(design, front, back) {
      const shape = build(design);
      vertices = shape.length / 9;
      g.bufferData(g.ARRAY_BUFFER, shape, g.STATIC_DRAW);
      [front, back].forEach((side, i) => {
        g.activeTexture(g.TEXTURE0 + i * 2); g.bindTexture(g.TEXTURE_2D, textures[i * 2]!);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, scaled(side.colour));
        g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
        g.activeTexture(g.TEXTURE1 + i * 2); g.bindTexture(g.TEXTURE_2D, textures[i * 2 + 1]!);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, ART, ART, 0, g.RGBA, g.UNSIGNED_BYTE, side.relief);
      });
      g.uniform3fv(metal, light(METAL[design.metal][0]));
      g.uniform3fv(deep, light(METAL[design.metal][1]));
    },
    draw(yaw, pitch) {
      g.viewport(0, 0, canvas.width, canvas.height);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
      const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
      // Turn, then tip towards you. Column by column.
      g.uniformMatrix3fv(turn, false, [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]);
      g.uniform1f(aspect, canvas.width / canvas.height);
      g.drawArrays(g.TRIANGLES, 0, vertices);
    },
    dispose() {
      textures.forEach((t) => g.deleteTexture(t));
      g.deleteBuffer(buffer); g.deleteProgram(program);
      g.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
