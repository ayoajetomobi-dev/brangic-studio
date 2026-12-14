/* Comput motion: plays the 0s and 1s of one finished picture on the GPU, so half a million marks move in real time.
 * Nothing is recomputed per frame: every mark keeps its place and only grows or shrinks to nothing.
 *   build    the marks arrive in a random order, then hold
 *   density  a wave of density travels across the artwork; it crosses exactly once per loop, so the loop has no seam
 *   diffuse  The Orb's centre thins out to its Centre density and fills back in
 */
const ComputMotion = (() => {
  const VS = `#version 300 es
precision highp float;
in vec2 aQ; in vec2 aPos; in vec2 aHalf; in vec3 aSU; in vec4 aCol;
uniform vec2 uSize, uR; uniform vec4 uBox; uniform float uPx, uT, uLow; uniform int uType, uDown, uAlt;
out vec2 vP; flat out vec2 vH; flat out float vR; flat out vec3 vC;
void main(){
  float pill = aSU.x, u = aSU.y, s;
  if (uType == 0) {
    float q = min(1., uT / 0.8), e = q < .5 ? 2. * q * q : 1. - 2. * (1. - q) * (1. - q);
    s = smoothstep(u * .92, u * .92 + .08, e);
  } else if (uType == 2) {
    float q = uT < .5 ? 2. * uT : 2. - 2. * uT, e = q < .5 ? 2. * q * q : 1. - 2. * (1. - q) * (1. - q), w = min(.02, aSU.z);
    s = 1. - smoothstep(aSU.z - w, aSU.z + w, e);   // aSU.z: how far through the thinning this mark goes (2 = never)
  } else {
    vec2 c = (aPos - uBox.xy) / uBox.zw;
    float k = (uDown == 1 ? c.y : c.x) - uT + (uAlt == 1 ? pill * .5 : 0.);
    float d = uLow + (1. - uLow) * (.5 + .5 * cos(6.283185307 * k));
    float w = max(.002, min(.12, min(u, 1. - u)));   // at density d, the share d of the marks is there; each one grows in gently
    s = smoothstep(u - w, u + w, d);
  }
  vR = (pill > .5 ? uR.y : uR.x) * s; vH = aHalf * s; vC = aCol.rgb;
  float hl = length(vH), pad = uPx; vec2 ax = hl > 1e-5 ? vH / hl : vec2(1., 0.);
  vP = ax * aQ.x * (hl + vR + pad) + vec2(-ax.y, ax.x) * aQ.y * (vR + pad);
  vec2 o = (aPos + vP) / uSize * 2. - 1.;
  gl_Position = s <= .02 ? vec4(2., 2., 0., 1.) : vec4(o.x, -o.y, 0., 1.);
}`;
  const FS = `#version 300 es
precision highp float;
in vec2 vP; flat in vec2 vH; flat in float vR; flat in vec3 vC;
uniform float uPx; out vec4 o;
void main(){
  float hh = dot(vH, vH), t = hh > 0. ? clamp(dot(vP, vH) / hh, -1., 1.) : 0.;
  float a = clamp(.5 + (vR - length(vP - vH * t)) / uPx, 0., 1.) * min(1., 2. * vR / uPx);   // a mark thinner than a pixel stays lighter, not fatter
  if (a <= 0.) discard;
  o = vec4(vC * a, a);
}`;
  const rgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); const v = parseInt(h, 16); return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]; };
  function create(canvas) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const P = gl.createProgram(); gl.attachShader(P, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(P, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(P);
    if (!gl.getProgramParameter(P, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(P));
    const U = {}; for (const n of ['uSize', 'uR', 'uBox', 'uPx', 'uT', 'uLow', 'uType', 'uDown', 'uAlt']) U[n] = gl.getUniformLocation(P, n);
    const vao = gl.createVertexArray(), quad = gl.createBuffer(), inst = gl.createBuffer(), cols = gl.createBuffer();
    gl.bindVertexArray(vao);
    const attr = (name, buf, size, type, norm, stride, off, div) => { const l = gl.getAttribLocation(P, name); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, type, norm, stride, off); gl.vertexAttribDivisor(l, div); };
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    attr('aQ', quad, 2, gl.FLOAT, false, 0, 0, 0);
    attr('aPos', inst, 2, gl.FLOAT, false, 28, 0, 1); attr('aHalf', inst, 2, gl.FLOAT, false, 28, 8, 1); attr('aSU', inst, 3, gl.FLOAT, false, 28, 16, 1);
    attr('aCol', cols, 4, gl.UNSIGNED_BYTE, true, 0, 0, 1);
    let R = null, n = 0, box = null;
    // r: a finished result; rand: one number 0…1 per mark (the order it arrives in)
    // leaves: for 'diffuse', when each one goes
    function load(r, rand, colours, bounds, leaves) {
      const A = new Float32Array(r.n * 7), C = new Uint8Array(r.n * 4); n = 0;
      for (let i = 0; i < r.n; i++) {
        const s = r.shape[i]; if (s !== 0 && s !== 1) continue;
        A.set([r.x[i], r.y[i], s ? r.ux[i] * r.half[i] : 0, s ? r.uy[i] * r.half[i] : 0, s, rand[i], leaves ? leaves[i] : 2], 7 * n);
        C.set(colours.subarray(4 * i, 4 * i + 4), 4 * n); n++;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, A.subarray(0, 7 * n), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, cols); gl.bufferData(gl.ARRAY_BUFFER, C.subarray(0, 4 * n), gl.STATIC_DRAW);
      R = r; box = bounds;
    }
    // t: 0…1 through the loop; m: { type: 'build' | 'density' | 'diffuse', down, alternate, low }
    function render(t, m, pw, ph, bg) {
      if (!R) return;
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      gl.viewport(0, 0, pw, ph);
      if (bg === 'none') gl.clearColor(0, 0, 0, 0); else gl.clearColor(...rgb(bg), 1);
      gl.clear(gl.COLOR_BUFFER_BIT); if (!n) return;
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(P); gl.bindVertexArray(vao);
      gl.uniform2f(U.uSize, R.width, R.height); gl.uniform2f(U.uR, R.rad, R.lw / 2); gl.uniform4f(U.uBox, box.x, box.y, box.w || 1, box.h || 1);
      gl.uniform1f(U.uPx, R.width / pw); gl.uniform1f(U.uT, t); gl.uniform1f(U.uLow, m.low);
      gl.uniform1i(U.uType, { build: 0, density: 1, diffuse: 2 }[m.type]); gl.uniform1i(U.uDown, m.down ? 1 : 0); gl.uniform1i(U.uAlt, m.alternate ? 1 : 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    return { load, render, maxSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) };
  }
  return { create };
})();
