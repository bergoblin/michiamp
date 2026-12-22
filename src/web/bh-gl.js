// The black hole of the stargazing cat's sky, drawn with WebGL 2: the light of its accretion disk is bent by its
// gravity (null geodesics of a Schwarzschild black hole, units of the Schwarzschild radius). The bending does not
// change, so it is worked out once per size, a band at a time (a "lens map" in float textures); every frame only
// reads that map, spins the disk and lights it up with the music. A short blur adds the glow. If the computer cannot
// do it (no WebGL 2 or no float textures), create() returns null and the scene shows a picture instead.
(function () {
  "use strict";

  const VS = `#version 300 es
  in vec2 p; out vec2 uv;
  void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

  // Camera: far from the black hole and a little above the disk plane, like a picture of one seen almost edge-on.
  const CAM = `
  const float INCL = 0.0524;      // 3 degrees above the disk
  // Very far away with a very narrow view (a long lens)
  const float DIST = 1000.0;
  const float HALF_H = 0.00884;   // half the view height (tangent)
  const float LIFT = 0.00119;     // the black hole sits a little below the middle
  const float RIN = 2.6, ROUT = 11.0;`;

  // Lens map: per pixel, where its ray of light crosses the disk (first and second time)
  const PRE = `#version 300 es
  precision highp float;
  in vec2 uv;
  uniform float aspect;
  layout(location = 0) out vec4 hit1;   // r, angle, Doppler factor, 1 if it hits
  layout(location = 1) out vec4 hit2;
  ${CAM}
  vec3 accel(vec3 p, float h2) { float r = length(p); return -1.5 * h2 * p / pow(r, 5.0); }
  vec4 diskHit(vec3 p, vec3 d) {
    float r = length(p.xz);
    float vs = sqrt(0.5 / r);
    vec3 vel = normalize(vec3(-p.z, 0.0, p.x)) * vs;
    float g = 1.0 / (1.0 / sqrt(1.0 - vs * vs) * (1.0 + dot(vel, d)));
    g *= sqrt(max(0.05, 1.0 - 1.0 / r));
    return vec4(r, p.x / r, p.z / r, g);   // radius, angle as cos / sin (blends without a seam), Doppler factor
  }
  void main() {
    vec3 cam = vec3(0.0, DIST * sin(INCL), -DIST * cos(INCL));
    vec3 fwd = normalize(-cam), right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd)), up = cross(fwd, right);
    float sx = (uv.x * 2.0 - 1.0) * HALF_H * aspect, sy = (uv.y * 2.0 - 1.0) * HALF_H + LIFT;
    vec3 d = normalize(fwd + right * sx + up * sy), p = cam, v = d;
    vec3 hv = cross(p, v); float h2 = dot(hv, hv);
    vec4 a = vec4(0.0), b = vec4(0.0); int hits = 0;
    for (int k = 0; k < 2000; k++) {
      float r = length(p);
      float dt = min(0.5, 0.05 * r * r);
      if (r > 6.0) dt = max(dt, 0.25 * (r - 5.0));
      // Small steps when about to cross the disk plane near the disk: where the ray crosses it is then exact,
      // so the disk has no ripples or dotted lines from the step size
      if (r < ROUT + 3.0) dt = min(dt, max(0.01, 0.5 * abs(p.y) / max(abs(v.y), 0.05)));
      vec3 acc = accel(p, h2);
      vec3 pm = p + v * dt * 0.5, vm = v + acc * dt * 0.5;
      vec3 np = p + vm * dt, nv = v + accel(pm, h2) * dt;
      if ((p.y > 0.0) != (np.y > 0.0)) {
        vec3 c = mix(p, np, p.y / (p.y - np.y));
        float rr = length(c.xz);
        if (rr > RIN && rr < ROUT) {
          if (hits == 0) a = diskHit(c, normalize(nv)); else if (hits == 1) b = diskHit(c, normalize(nv));
          hits++;
        }
      }
      p = np; v = nv;
      if (length(p) < 1.0) break;
      if (length(p) > 400.0 && dot(p, v) > 0.0) break;
    }
    hit1 = a; hit2 = b;
  }`;

  // Frame: disk, light ring and the music
  const FRAME = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D t1, t2;
  uniform float aspect, phase, flow, kick, energy, time;
  // Loop counts that come from outside (always 8 and 2): the compiler then keeps the gas code once inside its loops
  // instead of writing it out 16 times, which took many seconds the first time on Windows
  uniform int nDisk, nGas;
  ${CAM}
  float h21(vec2 q) { q = fract(q * vec2(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
  const float TAU = 6.2831853;
  // Gradient noise, periodic in x with period P: smooth, without the square grid that value noise shows
  vec2 grad(vec2 c) { float h = h21(c) * TAU; return vec2(cos(h), sin(h)); }
  float gnoise(vec2 q, float P) {
    vec2 i = floor(q), f = fract(q), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float x0 = mod(i.x, P), x1 = mod(i.x + 1.0, P);
    float a = dot(grad(vec2(x0, i.y)), f), b = dot(grad(vec2(x1, i.y)), f - vec2(1.0, 0.0));
    float c = dot(grad(vec2(x0, i.y + 1.0)), f - vec2(0.0, 1.0)), d = dot(grad(vec2(x1, i.y + 1.0)), f - 1.0);
    return clamp(0.5 + 0.75 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y), 0.0, 1.0);
  }
  // Noise that fades to its average when its cells get smaller than a pixel (fp: size of a pixel in cells).
  // Without it, fine detail breaks up into flickering dashes and stairs, worst where the disk is seen edge-on.
  float pn(vec2 q, float P, vec2 fp) { return mix(gnoise(q, P), 0.5, smoothstep(0.1, 0.3, max(fp.x, fp.y))); }
  // The gas pattern at angle a (turns), log radius lr; fp: size of a pixel in (turns, log r); seed: which copy
  float gas(float a, float lr, vec2 fp, float seed) {
    // Big clumps of gas that go round (the motion you can follow by eye) and change slowly
    float c1 = pn(vec2(a * 6.0, lr * 3.0 + time * 0.07 + seed), 6.0, fp * vec2(6.0, 3.0));
    float c2 = pn(vec2(a * 12.0 + 3.0, lr * 5.0 - time * 0.05 + seed), 12.0, fp * vec2(12.0, 5.0));
    // They push the finer gas in and out, so its threads wave, split and join instead of being plain circles
    float w = lr + (c1 - 0.5) * 0.16 + (c2 - 0.5) * 0.09;
    // Threads of plasma: thin bright crests (ridges of the noise) between darker lanes; finer ones only where they fit
    vec2 f1 = vec2(fp.x * 9.0 + fp.y * 4.0, fp.y * 17.0), f2 = vec2(fp.x * 21.0 + fp.y * 7.0, fp.y * 30.0), f3 = vec2(fp.x * 40.0, fp.y * 95.0);
    float n1 = pn(vec2(a * 9.0 + lr * 4.0, w * 17.0 + seed), 9.0, f1);
    float n2 = pn(vec2(a * 21.0 + lr * 7.0, w * 30.0 + seed), 21.0, f2 * 1.25);
    float n3 = pn(vec2(a * 40.0, w * 95.0 + seed), 40.0, f3 * 1.7);
    float ridge = 1.0 - abs(2.0 * n2 - 1.0);
    ridge = mix(0.45, ridge * ridge, 1.0 - smoothstep(0.08, 0.26, max(f2.x, f2.y)));
    float r1 = 1.0 - abs(2.0 * n1 - 1.0);
    float streak = (0.1 + 0.45 * n1 + 0.75 * r1 * r1 * r1) * (0.35 + 1.3 * ridge) * (0.7 + 0.6 * n3);
    float clump = c1 * 0.6 + c2 * 0.4;
    streak *= 0.4 + 1.5 * smoothstep(0.3, 0.8, clump);
    // Embers: tiny hot points carried by the flow, they twinkle. Scattered at random (one in five
    // cells), each a soft speck about a tenth of its cell; only where a pixel is smaller than an ember
    float emFade = 1.0 - smoothstep(0.06, 0.12, max(fp.x * 120.0, fp.y * 40.0));
    if (emFade > 0.0) {
      vec2 eq = vec2(fract(a) * 120.0, lr * 40.0 + time * 0.3 + seed), ec = floor(eq);
      float rnd = h21(ec + 0.5);
      if (rnd > 0.8) {
        vec2 d = eq - ec - (0.25 + 0.5 * vec2(h21(ec + 1.3), h21(ec + 2.7)));
        float tw = 0.6 + 0.4 * sin(time * 7.0 + rnd * 300.0);
        streak += emFade * exp(-dot(d, d) * 40.0) * (rnd - 0.8) * 5.0 * 3.0 * tw;
      }
    }
    // Gas spiralling in: bright filaments that slide towards the black hole, more of them on the beat
    float sp = pn(vec2(a * 12.0 + lr * 5.0, w * 7.0 + flow + seed), 12.0, vec2(fp.x * 12.0 + fp.y * 5.0, fp.y * 7.0));
    return streak + pow(sp, 6.0) * (1.5 + 6.0 * kick + 3.0 * energy);
  }
  const float WIND = 10.0;   // how far (radians, at the inner edge) a copy of the gas pattern turns before it is replaced
  vec4 disk(vec4 h, vec2 fp) {                           // fp: size of a pixel on the disk (turns, log r)
    if (h.x < 0.5) return vec4(0.0);                     // r = 0: the ray does not cross the disk here
    float r = h.x, g = h.w;
    float ang = atan(h.z, h.y) / TAU, lr = log(r), k = pow(RIN / r, 1.5);   // inner gas goes round faster
    // Inner gas going round faster winds any pattern into ever tighter spirals: after a while finer than a pixel
    // (dotted lines, shimmer). So two copies of the pattern take turns: each winds for a while and fades out
    // while the other (a new pattern) fades in. The motion never stops and the detail never gets too fine.
    float u = phase / WIND, c1 = floor(u), f1 = u - c1, c2 = floor(u + 0.5), f2 = u + 0.5 - c2;
    float w1 = 1.0 - abs(2.0 * f1 - 1.0);
    float gs = 0.0;
    for (int j = 0; j < nGas; j++) {
      bool one = j == 0;
      float wj = one ? w1 : 1.0 - w1, cj = one ? c1 : c2;
      if (wj < 0.002) continue;
      float sp = (one ? f1 : f2) * WIND * k;
      vec2 fq = vec2(fp.x + 1.5 * sp / TAU * fp.y, fp.y);  // the winding makes the pattern finer along the radius
      gs += wj * gas(ang - sp / TAU + h21(vec2(cj, one ? 1.7 : 5.3)), lr, fq, mod(cj, 64.0) * 7.3 + (one ? 0.0 : 3.1));
    }
    // Two blended copies have less contrast than one: give it back
    gs = 0.5 + (gs - 0.5) * (1.0 + 0.6 * w1 * (1.0 - w1) * 4.0 * 0.5);
    float t = pow(RIN / r, 0.75);
    float edge = min(1.0, (r - RIN) / 0.35) * min(1.0, (ROUT - r) / 4.0);
    float flare = 0.25 * energy + 0.6 * kick;
    float I = t * t * max(gs, 0.0) * edge * pow(g, 2.7) * (2.7 + 2.9 * flare);
    // Colour by temperature: hotter near the black hole and in the dense threads: from deep amber through gold to white
    float heat = clamp(t * 0.85 + 0.5 * (gs - 0.5) + 0.35 * (g - 1.0), 0.0, 1.25);
    vec3 c = mix(vec3(1.0, 0.39, 0.08), vec3(1.0, 0.71, 0.29), smoothstep(0.05, 0.5, heat));
    c = mix(c, vec3(1.0, 0.91, 0.76), smoothstep(0.45, 0.95, heat));
    return vec4(c * I, min(1.0, edge * (0.6 + 0.9 * t)));
  }
  // Smooth reading of the lens map: the disk is worked out at the 4 nearest map points and blended (no stairs on
  // its edges). Both crossings (t1, t2) in one go.
  // near4: the 4 points and how much of the disk one point covers, from its neighbours (angle in turns, radius in log r)
  vec2 near4(sampler2D t, ivec2 i, ivec2 m, out vec4 h00, out vec4 h10, out vec4 h01, out vec4 h11) {
    h00 = texelFetch(t, clamp(i, ivec2(0), m), 0); h10 = texelFetch(t, clamp(i + ivec2(1, 0), ivec2(0), m), 0);
    h01 = texelFetch(t, clamp(i + ivec2(0, 1), ivec2(0), m), 0); h11 = texelFetch(t, clamp(i + ivec2(1, 1), ivec2(0), m), 0);
    vec2 fp = vec2(0.0);
    fp = max(fp, step(0.5, h00.x * h10.x) * vec2(length(h10.yz - h00.yz) / TAU, abs(log(max(h10.x, 1e-3) / max(h00.x, 1e-3)))));
    fp = max(fp, step(0.5, h00.x * h01.x) * vec2(length(h01.yz - h00.yz) / TAU, abs(log(max(h01.x, 1e-3) / max(h00.x, 1e-3)))));
    fp = max(fp, step(0.5, h11.x * h10.x) * vec2(length(h11.yz - h10.yz) / TAU, abs(log(max(h11.x, 1e-3) / max(h10.x, 1e-3)))));
    fp = max(fp, step(0.5, h11.x * h01.x) * vec2(length(h11.yz - h01.yz) / TAU, abs(log(max(h11.x, 1e-3) / max(h01.x, 1e-3)))));
    return fp;
  }
  float share(vec4 w, vec2 fp, float ringK) {              // what the blend of the 4 points is multiplied by
    float ws = w.x + w.y + w.z + w.w;
    if (ws <= 0.0) return 0.0;
    // Rays that circle the black hole land far apart on the disk from one pixel to the next: alone they would
    // draw a dotted, stair-stepped ring. They fade out here; main() draws that ring smoothly instead.
    vec4 on = step(1e-6, w);
    float n = on.x + on.y + on.z + on.w, keep = (1.0 - smoothstep(0.3, 0.8, fp.y)) * (n < 1.5 ? 0.1 : 1.0);
    keep = mix(1.0, keep, ringK);                                  // elsewhere a jump is just where one image of the disk ends
    // Map points without gas next to others with it (where one image of the disk meets another) are left out of the
    // mix instead of darkening it: they drew a thin dark line
    return keep / mix(ws, 1.0, ringK);
  }
  // ringK: 1 near the edge of the shadow. front: how much of a is the near side of the disk, the part that passes in
  // front of the black hole and covers everything behind it; band: 1 where that part is on the screen (elsewhere such
  // hits are rays that went round first)
  void disks(vec2 suv, float ringK, float band, out vec4 a, out vec4 b, out float front) {
    ivec2 ts = textureSize(t1, 0);
    vec2 p = suv * vec2(ts) - 0.5, f = fract(p);
    ivec2 i = ivec2(floor(p)), m = ts - 1;
    vec4 h[8];
    vec2 fa = near4(t1, i, m, h[0], h[1], h[2], h[3]), fb = near4(t2, i, m, h[4], h[5], h[6], h[7]);
    vec4 wf = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
    vec4 wa = wf * step(0.5, vec4(h[0].x, h[1].x, h[2].x, h[3].x)), wb = wf * step(0.5, vec4(h[4].x, h[5].x, h[6].x, h[7].x));
    vec4 nearSide = wa * step(vec4(h[0].z, h[1].z, h[2].z, h[3].z), vec4(0.0));
    front = band * (nearSide.x + nearSide.y + nearSide.z + nearSide.w) / max(wa.x + wa.y + wa.z + wa.w, 1e-6);
    // Where one image of the disk ends and another starts, the jump between them is not the size of a pixel
    vec2 ga = fa.y > 0.3 && ringK < 0.5 ? vec2(0.004, 0.012) : fa, gb = fb.y > 0.3 && ringK < 0.5 ? vec2(0.004, 0.012) : fb;
    a = vec4(0.0); b = vec4(0.0);
    for (int n = 0; n < nDisk; n++) {
      bool first = n < 4;
      float w = first ? wa[n] : wb[n - 4];
      if (w <= 0.0) continue;                                      // no gas here (most of the screen)
      vec4 c = w * disk(h[n], first ? ga : gb);
      if (first) a += c; else b += c;
    }
    a *= share(wa, fa, ringK * (1.0 - front)); b *= share(wb, fb, ringK);
  }
  void main() {
    vec2 hc = vec2(0.5, 0.5 - LIFT / (2.0 * HALF_H));
    vec2 qs = (uv - hc) * vec2(aspect, 1.0);
    float rcu = 2.5981 / DIST / (2.0 * HALF_H);                   // shadow radius on screen (screen heights)
    float rr = length(qs) / rcu;
    // Right at the edge of the shadow the disk's light comes from rays that went round the black hole: from one
    // pixel to the next they land far apart (dots and steps). That thin band is left to the smooth ring below.
    // (inside the shadow only the near part of the disk, in front of it, is seen: that stays)
    float edgeK = 1.0 - smoothstep(0.965, 0.99, rr) * (1.0 - smoothstep(1.03, 1.08, rr));
    // Inside the shadow only the near part of the disk shows, across the middle; anything else is a stray ray
    edgeK *= 1.0 - (1.0 - smoothstep(0.98, 1.0, rr)) * max(smoothstep(0.21, 0.25, -qs.y / rcu), smoothstep(-0.01, 0.01, qs.y / rcu));
    float ringK = 1.0 - smoothstep(1.12, 1.25, rr);
    vec4 a, b;
    float nearK, yr = qs.y / rcu, band = smoothstep(-0.225, -0.195, yr) * (1.0 - smoothstep(-0.035, 0.0, yr));
    disks(uv, ringK, band, a, b, nearK);
    a *= mix(edgeK, 1.0, nearK); b *= edgeK;
    vec3 col = a.rgb + (1.0 - a.a) * b.rgb;
    // Photon ring: light that went round the black hole (nearly) on the photon orbit, seen at the critical
    // impact parameter 3*sqrt(3)/2: a thin, smooth circle, brighter on the side where the gas comes towards us
    vec2 qc = qs * 2.0 * HALF_H;
    float rad = length(qc), rc = 2.5981 / DIST, pw = max(fwidth(rad), 1e-7);
    float side = 1.0 - 0.75 * qc.x / max(rad, 1e-7);
    float ring = exp(-pow((rad - rc) / (pw * 0.85), 2.0)) + 0.35 * exp(-pow((rad - rc * 1.012) / (pw * 3.0), 2.0));
    col += (1.0 - a.a * nearK) * vec3(1.0, 0.82, 0.6) * ring * side * (0.45 + 0.5 * energy + 0.5 * kick);
    o = vec4(col, 1.0);
  }`;

  // Glow: bright parts, at a quarter of the size, blurred
  const BRIGHT = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o; uniform sampler2D s; uniform vec2 px;
  void main() {
    vec3 c = vec3(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(s, uv + vec2(float(x), float(y)) * px).rgb;
    c /= 9.0;
    o = vec4(max(c - 0.5, 0.0), 1.0);
  }`;
  const BLUR = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o; uniform sampler2D s; uniform vec2 dir;
  void main() {
    float w[7] = float[7](0.1996, 0.1760, 0.1210, 0.0648, 0.0270, 0.0088, 0.0022);
    vec3 c = texture(s, uv).rgb * w[0];
    for (int i = 1; i < 7; i++) { c += texture(s, uv + dir * float(i)).rgb * w[i]; c += texture(s, uv - dir * float(i)).rgb * w[i]; }
    o = vec4(c, 1.0);
  }`;
  const FINAL = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o; uniform sampler2D s, b1, b2; uniform float bloom, expo, fade; uniform vec4 hole;   // hole: center, radius (screen heights), aspect
  void main() {
    // The glow stays out of the shadow, which must be black
    float rr = length((uv - hole.xy) * vec2(hole.w, 1.0)) / hole.z;
    vec3 c = texture(s, uv).rgb + (texture(b1, uv).rgb * 0.55 + texture(b2, uv).rgb * 0.75) * bloom * mix(0.07, 1.0, smoothstep(0.95, 1.4, rr));
    // Film-like response on the brightness, not on each colour: bright gas keeps its colour and its detail, and only
    // the hottest turns white
    float L = max(c.r, max(c.g, c.b)) + 1e-5, x = L * expo * 0.62;
    float y = x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14);
    c = mix(c / L, vec3(1.0, 0.97, 0.92), 0.6 * smoothstep(1.2, 6.0, x)) * min(y, 1.0);
    o = vec4(clamp(c, 0.0, 1.0) * fade, 1.0);
  }`;

  function create(canvas) {
    let gl;
    try { gl = canvas.getContext("webgl2", { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" }); } catch (e) { gl = null; }
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;

    // The programs are compiled in the background. The first time ever (nothing saved yet by the browser) it can take
    // seconds, and asking for the result too early would freeze everything until it is ready.
    const par = gl.getExtension("KHR_parallel_shader_compile");
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const start = fs => {
      const p = gl.createProgram();
      gl.attachShader(p, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(p, 0, "p"); gl.linkProgram(p);
      return p;
    };
    const pending = { pre: start(PRE), frame: start(FRAME), bright: start(BRIGHT), blur: start(BLUR), fin: start(FINAL) };
    let P = null, failed = false;
    function prepared() {
      if (P || failed) return !!P;
      const names = Object.keys(pending);
      if (par && !names.every(k => gl.getProgramParameter(pending[k], par.COMPLETION_STATUS_KHR))) return false;
      const done = {};
      for (const k of names) {
        const p = pending[k], u = {};
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { failed = true; console.error("black hole: " + k + " " + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join(" ") + gl.getProgramInfoLog(p)); return false; }
        const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i), name = info.name.replace(/\[0\]$/, ""); u[name] = gl.getUniformLocation(p, info.name); }
        done[k] = { p, u };
      }
      P = done;
      return true;
    }

    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const tex = (w, h, fmt, filt) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const fbo = texs => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
      gl.drawBuffers(texs.map((t, i) => gl.COLOR_ATTACHMENT0 + i));
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      return ok ? f : null;
    };

    let R = null;   // resources for the current size
    function free() {
      if (!R) return;
      for (const t of R.texs) gl.deleteTexture(t);
      for (const f of R.fbos) gl.deleteFramebuffer(f);
      R = null;
    }
    function setup(W, H) {
      free();
      const w = W, h = H;
      const qw = Math.max(16, w >> 2), qh = Math.max(9, h >> 2);
      const mapF = gl.NEAREST;                                       // the lens map has the detail of the picture
      const m1 = tex(w, h, gl.RGBA32F, mapF), m2 = tex(w, h, gl.RGBA32F, mapF);
      const sc = tex(w, h, gl.RGBA16F, gl.LINEAR), b1 = tex(qw, qh, gl.RGBA16F, gl.LINEAR), b2 = tex(qw, qh, gl.RGBA16F, gl.LINEAR), b3 = tex(qw, qh, gl.RGBA16F, gl.LINEAR);
      const fPre = fbo([m1, m2]), fSc = fbo([sc]), fB1 = fbo([b1]), fB2 = fbo([b2]), fB3 = fbo([b3]);
      R = { W, H, w, h, qw, qh, m1, m2, sc, b1, b2, b3, fPre, fSc, fB1, fB2, fB3, band: 0, bands: 12,
            texs: [m1, m2, sc, b1, b2, b3], fbos: [fPre, fSc, fB1, fB2, fB3].filter(Boolean) };
      if (!fPre || !fSc || !fB1 || !fB2 || !fB3) { free(); return false; }
      return true;
    }
    const quad = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
    const bindTex = (u, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u, unit); };

    // Draws one frame: true, or null while it is still getting ready, or false if it cannot.
    // m: { phase, flow, kick, energy, time }
    function draw(m) {
      const W = canvas.width, H = canvas.height;
      if (!W || !H) return false;
      if (!prepared()) return failed ? false : null;
      if (!R || R.W !== W || R.H !== H) { if (!setup(W, H)) return false; }
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      // Lens map, a band per frame (so a slow graphics chip never freezes)
      if (R.band < R.bands) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, R.fPre);
        gl.viewport(0, 0, R.w, R.h);
        gl.enable(gl.SCISSOR_TEST);
        const y0 = Math.floor(R.h * R.band / R.bands), y1 = Math.floor(R.h * (R.band + 1) / R.bands);
        gl.scissor(0, y0, R.w, y1 - y0);
        gl.useProgram(P.pre.p); gl.uniform1f(P.pre.u.aspect, W / H);
        quad();
        gl.disable(gl.SCISSOR_TEST);
        R.band++;
      }
      const aspect = W / H;
      // Scene
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fSc); gl.viewport(0, 0, R.w, R.h);
      const f = P.frame; gl.useProgram(f.p);
      bindTex(f.u.t1, 0, R.m1); bindTex(f.u.t2, 1, R.m2);
      gl.uniform1i(f.u.nDisk, 8); gl.uniform1i(f.u.nGas, 2);
      gl.uniform1f(f.u.aspect, aspect); gl.uniform1f(f.u.phase, m.phase); gl.uniform1f(f.u.flow, m.flow);
      gl.uniform1f(f.u.kick, m.kick); gl.uniform1f(f.u.energy, m.energy); gl.uniform1f(f.u.time, m.time);
      quad();
      // Glow
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fB1); gl.viewport(0, 0, R.qw, R.qh);
      gl.useProgram(P.bright.p); bindTex(P.bright.u.s, 0, R.sc); gl.uniform2f(P.bright.u.px, 1 / R.w, 1 / R.h); quad();
      const blur = (from, to, dx, dy) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.useProgram(P.blur.p); bindTex(P.blur.u.s, 0, from); gl.uniform2f(P.blur.u.dir, dx, dy); quad(); };
      blur(R.b1, R.fB2, 1.5 / R.qw, 0); blur(R.b2, R.fB3, 0, 1.5 / R.qh);      // small glow in b3
      blur(R.b3, R.fB2, 4 / R.qw, 0); blur(R.b2, R.fB1, 0, 4 / R.qh);          // wide glow in b1
      // To the screen
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      const fi = P.fin; gl.useProgram(fi.p);
      bindTex(fi.u.s, 0, R.sc); bindTex(fi.u.b1, 1, R.b3); bindTex(fi.u.b2, 2, R.b1);
      gl.uniform1f(fi.u.bloom, 0.95 + 0.6 * m.kick); gl.uniform1f(fi.u.expo, 1.45 + 0.15 * m.kick);
      const HH = 0.00884;                                            // HALF_H, LIFT and the shadow of the shaders
      gl.uniform4f(fi.u.hole, 0.5, 0.5 - 0.00119 / (2 * HH), 2.5981 / 1000 / (2 * HH), aspect);
      gl.uniform1f(fi.u.fade, Math.min(1, R.band / R.bands));
      quad();
      return true;
    }
    return { draw, ready: () => !!R && R.band >= R.bands, lost: () => gl.isContextLost() };
  }

  window.MichiBlackHole = { create };
})();
