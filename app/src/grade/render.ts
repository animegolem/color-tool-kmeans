// The recolouring on the GPU, in WebGL2: one full-screen triangle, the picture as a texture. From the regrade spike,
// with transparency kept and room for every palette colour. One renderer draws the after picture and the thumbnails.
import { COLOURS_MAX } from '../source.ts';
import { assert } from './grade.ts';
import { SOFTNESS } from './regrade.ts';

const VS = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;
uniform sampler2D src;
uniform vec3 C[${COLOURS_MAX}];
uniform vec3 OFF[${COLOURS_MAX}];
uniform int K;
uniform float invS2;
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 x) { return mix(12.92 * x, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x)); }
vec3 toLab(vec3 c) {
  vec3 lin = toLin(c);
  vec3 lms = vec3(
    dot(lin, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(lin, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
    dot(lin, vec3(0.0883024619, 0.2817188376, 0.6299787005)));
  lms = sign(lms) * pow(abs(lms), vec3(1.0 / 3.0));
  return vec3(
    dot(lms, vec3(0.2104542553, 0.793617785, -0.0040720468)),
    dot(lms, vec3(1.9779984951, -2.428592205, 0.4505937099)),
    dot(lms, vec3(0.0259040371, 0.7827717662, -0.808675766)));
}
vec3 fromLab(vec3 p) {
  vec3 lms = vec3(
    p.x + 0.3963377774 * p.y + 0.2158037573 * p.z,
    p.x - 0.1055613458 * p.y - 0.0638541728 * p.z,
    p.x - 0.0894841775 * p.y - 1.291485548 * p.z);
  lms = lms * lms * lms;
  vec3 lin = vec3(
    dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(lms, vec3(-0.0041960863, -0.7034186147, 1.707614701)));
  return toSrgb(clamp(lin, 0.0, 1.0));
}
void main() {
  vec4 t = texture(src, uv);
  if (K == 0) { o = t; return; }
  vec3 p = toLab(t.rgb);
  float dmin = 1e9;
  for (int j = 0; j < ${COLOURS_MAX}; j++) {
    if (j >= K) break;
    vec3 d = p - C[j]; dmin = min(dmin, dot(d, d));
  }
  vec3 shift = vec3(0.0); float wsum = 0.0;
  for (int j = 0; j < ${COLOURS_MAX}; j++) {
    if (j >= K) break;
    vec3 d = p - C[j];
    float w = exp(-(dot(d, d) - dmin) * invS2);
    shift += w * OFF[j]; wsum += w;
  }
  o = vec4(fromLab(p + shift / wsum), t.a);
}`;

export type Renderer = ReturnType<typeof createRenderer>;

/** Throws if WebGL2 is missing or too small; the page says so instead of showing an after picture. */
export function createRenderer(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    preserveDrawingBuffer: true,
    premultipliedAlpha: false,
  }) as WebGL2RenderingContext | null;
  if (!gl) throw new Error('this browser has no WebGL2');
  const room = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number;
  assert(
    room >= 2 * COLOURS_MAX + 4,
    `the GPU has room for ${room} uniforms, ${2 * COLOURS_MAX + 4} are needed`
  );
  const shader = (type: number, text: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(prog) ?? 'program');
  gl.useProgram(prog);
  gl.bindVertexArray(gl.createVertexArray());
  const U = Object.fromEntries(
    ['src', 'C', 'OFF', 'K', 'invS2'].map((n) => [
      n,
      gl.getUniformLocation(prog, n),
    ])
  );
  gl.uniform1i(U.src, 0);
  gl.uniform1f(U.invS2, 1 / (SOFTNESS * SOFTNESS));
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  let source: ImageBitmap | null = null;

  return {
    /** Draw the picture at this size with these centres and offsets. K = 0 draws it unchanged. */
    draw(
      bitmap: ImageBitmap,
      width: number,
      height: number,
      C: Float32Array,
      OFF: Float32Array
    ) {
      if (bitmap !== source) {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          bitmap
        );
        source = bitmap;
      }
      const K = C.length / 3;
      assert(K <= COLOURS_MAX && OFF.length === C.length, `bad centres: ${K}`);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      if (K > 0) {
        gl.uniform3fv(U.C, C);
        gl.uniform3fv(U.OFF, OFF);
      }
      gl.uniform1i(U.K, K);
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    lost: () => gl.isContextLost(),
  };
}
