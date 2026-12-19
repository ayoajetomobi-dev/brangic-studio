/* The orb as a globe: half of it rising from the bottom of the frame, turning like a planet, its bloom
 * breathing. White stipple on night; the dots and the cloud mottling are fixed to the surface, so they
 * travel with the spin and squeeze at the limb, which is what makes it read as 3D.
 *
 *   const g = Globe(canvas, { spin: 24, pulse: 4 });   // seconds per turn, seconds per breath
 *   g.frame(t)                                          // draw time t (seconds); used by the exporter
 *   g.start() / g.stop()                                // run on requestAnimationFrame
 *   opts.place(W, H) -> [cx, cy, R] (GL pixels, y up); opts.breath(t) -> 0..1 replaces the timed pulse
 */
(function () {
  const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

  // the surface: stipple dots (3D Worley, so each dot is a point on the sphere) over a mottled tone
  const SURFACE = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform vec2 res; uniform vec3 orb; uniform float rot, tilt, cells, pulse;
uniform vec3 bg, ink;

float h13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float s = 0., a = .5; for (int k = 0; k < 4; k++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
float worley(vec3 p){ vec3 i = floor(p), f = fract(p); float d = 9.;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z), q = g + h33(i + g) - f; d = min(d, dot(q, q)); }
  return sqrt(d); }

void main(){
  vec2 px = uv * res, d = (px - orb.xy) / orb.z;
  float r2 = dot(d, d), edge = orb.z * (1. - sqrt(r2));                    // px inside the limb
  if (r2 > 1.08) { o = vec4(bg, 1.); return; }
  vec3 n = vec3(d, sqrt(max(0., 1. - r2)));
  float ct = cos(tilt), st = sin(tilt), cr = cos(rot), sr = sin(rot);
  vec3 q = vec3(n.x, n.y * ct - n.z * st, n.y * st + n.z * ct);           // tip the axis towards us
  vec3 s = vec3(q.x * cr + q.z * sr, q.y, -q.x * sr + q.z * cr);          // spin

  // tone (how much of the surface is lit): a bright limb, a darker heart, clouds that turn with it
  float limb = pow(1. - n.z, 2.4);
  vec3 w = s * 2.2 + .9 * vec3(fbm(s * 1.7 + 3.1), fbm(s * 1.7 + 7.7), fbm(s * 1.7 + 11.3));   // warped, so the mottling reads as land
  float cloud = fbm(w) - .5, fine = fbm(s * 9.) - .5;
  float tone = .17 + .80 * limb + .48 * cloud * (1. - .8 * limb) + .10 * fine + .06 * pulse * limb;
  tone = clamp(tone, .02, .97);

  // dots: a surface point is lit when a random point lies within rho of it (coverage = tone)
  float rho = pow(-log(1. - tone) * .2387, 1. / 3.);
  float f1 = worley(s * cells), aa = fwidth(f1);
  float lit = 1. - smoothstep(rho - aa, rho + aa, f1);
  lit = mix(lit, tone, smoothstep(.35, 1., aa));                          // where dots get smaller than a pixel, their average
  float a = clamp(edge + .5, 0., 1.);                                     // one-pixel limb
  o = vec4(mix(bg, ink, lit * a), 1.);
}`;

  const DOWN = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 texel; uniform vec3 bg; uniform float thr;
void main(){ vec3 c = vec3(0.); for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) c += texture(src, uv + (vec2(x, y) - 1.5) * texel).rgb;
  o = vec4(max(c / 16. - bg - thr, 0.), 1.); }`;   // only light above the threshold blooms, averaged

  const BLUR = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 dir;
void main(){ const float w[7] = float[7](.1964, .1748, .1225, .0677, .0294, .0100, .0027);
  vec3 c = texture(src, uv).rgb * w[0]; for (int i = 1; i < 7; i++) { c += (texture(src, uv + dir * float(i)).rgb + texture(src, uv - dir * float(i)).rgb) * w[i]; }
  o = vec4(c, 1.); }`;

  const COMP = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D base, b1, b2; uniform float bloom;
void main(){ vec3 c = texture(base, uv).rgb + bloom * (.55 * texture(b1, uv).rgb + 1.1 * texture(b2, uv).rgb);
  c = mix(c, 1. - (1. - .82) * exp(-(c - .82) / (1. - .82)), step(.82, c));    // soft knee into white
  o = vec4(c, 1.); }`;

  function Globe(canvas, opt = {}) {
    const o = Object.assign({ spin: 24, pulse: 4, tilt: 0.38, cells: 430, bloom: [0.5, 1.4], thr: 0.42, bg: [10, 13, 17], ink: [242, 243, 240],
      place: (W, H) => [W / 2, -0.207 * H, 0.834 * H] }, opt);     // the reference: centre 0.207 H below the frame, radius 0.834 H
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available');
    const half = gl.getExtension('EXT_color_buffer_float') ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];

    function program(fs) {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      const u = {}; return { p, u: n => (u[n] ??= gl.getUniformLocation(p, n)) };
    }
    const P = { surface: program(SURFACE), down: program(DOWN), blur: program(BLUR), comp: program(COMP) };
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    function target(w, h) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, half[0], w, h, 0, gl.RGBA, half[1], null);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f, w, h };
    }
    let T = null;
    function size() {
      const W = canvas.width, H = canvas.height;
      if (T && T.W === W && T.H === H) return;
      const q = (k) => [Math.max(1, Math.round(W / k)), Math.max(1, Math.round(H / k))];
      T = { W, H, base: target(W, H), a1: target(...q(4)), c1: target(...q(4)), a2: target(...q(16)), c2: target(...q(16)) };
    }
    function pass(prog, out, uni) {
      gl.useProgram(prog.p); gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.f : null);
      gl.viewport(0, 0, out ? out.w : T.W, out ? out.h : T.H);
      let unit = 0;
      for (const [k, v] of Object.entries(uni)) {
        const l = prog.u(k);
        if (v && v.t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.t); gl.uniform1i(l, unit++); }
        else if (typeof v === 'number') gl.uniform1f(l, v);
        else if (v.length === 2) gl.uniform2f(l, ...v); else gl.uniform3f(l, ...v);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const c3 = (c) => c.map((v) => v / 255);

    function frame(t) {
      size();
      const { W, H } = T, [cx, cy, R] = o.place(W, H);
      const breath = o.breath ? o.breath(t) : 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / o.pulse);   // or driven, e.g. by a voice
      pass(P.surface, T.base, { res: [W, H], orb: [cx, cy, R], rot: (2 * Math.PI * t) / o.spin, tilt: o.tilt,
        cells: o.cells, pulse: breath, bg: c3(o.bg), ink: c3(o.ink) });
      pass(P.down, T.a1, { src: T.base, texel: [1 / W, 1 / H], bg: c3(o.bg), thr: o.thr });
      pass(P.blur, T.c1, { src: T.a1, dir: [1 / T.a1.w, 0] }); pass(P.blur, T.a1, { src: T.c1, dir: [0, 1 / T.a1.h] });
      pass(P.down, T.a2, { src: T.a1, texel: [1 / T.a1.w, 1 / T.a1.h], bg: [0, 0, 0], thr: 0 });
      for (let i = 0; i < 2; i++) { pass(P.blur, T.c2, { src: T.a2, dir: [1.6 / T.a2.w, 0] }); pass(P.blur, T.a2, { src: T.c2, dir: [0, 1.6 / T.a2.h] }); }
      pass(P.comp, null, { base: T.base, b1: T.a1, b2: T.a2, bloom: o.bloom[0] + (o.bloom[1] - o.bloom[0]) * breath });
    }

    let raf = 0, t0 = 0;
    const loop = (now) => { frame((now - t0) / 1000); raf = requestAnimationFrame(loop); };
    return {
      frame, opt: o,
      start() { if (!raf) { t0 = performance.now(); raf = requestAnimationFrame(loop); } },
      stop() { cancelAnimationFrame(raf); raf = 0; },
    };
  }
  window.Globe = Globe;
})();
