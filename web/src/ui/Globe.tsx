import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';

const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

// One sphere, solved per pixel. The height map is lit by comparing each point with its neighbours toward the light.
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D map; uniform vec2 c; uniform float R, rot, time; uniform vec3 city[8]; out vec4 o;
const float PI = 3.14159265, T = .27;
const vec2 L = normalize(vec2(-.75, .66));
vec3 world(vec2 p){ float z = sqrt(max(0., 1. - dot(p, p))); return vec3(p.x, p.y * cos(T) + z * sin(T), z * cos(T) - p.y * sin(T)); }
float land(vec2 p, float blur){
  float l = length(p); if (l > .999) p *= .999 / l;
  vec3 w = world(p); float z = sqrt(max(.02, 1. - dot(p, p)));
  vec2 uv = vec2((atan(w.x, w.z) + rot) / (2. * PI) + .5, .5 - asin(clamp(w.y, -1., 1.)) / PI);
  return textureLod(map, uv, max(0., log2(652. / R / z)) + blur).r;
}
void main(){
  vec2 p = (gl_FragCoord.xy - c) / R; float r = length(p);
  vec3 bg = vec3(1.);
  float d = max(0., r - 1.);
  vec3 col = mix(bg, vec3(.48, .24, .93), .5 * exp(-d * 24.) + .16 * exp(-d * 7.));
  float inside = smoothstep(1. + 1. / R, 1. - 1. / R, r);
  if (inside > 0.) {
    float z = sqrt(max(0., 1. - r * r)), e = .0042;
    float h = smoothstep(.3, .7, land(p, 0.));
    float line = land(p, 0.);
    float hl = smoothstep(.3, .7, land(p + L * e, 0.)), hd = smoothstep(.3, .7, land(p - L * e, 0.));
    float dim = land(p + L * .012, 2.5) * (1. - h);
    float shade = .5 + .5 * p.x;
    vec3 sea = vec3(mix(.945, .905, shade)), ground = vec3(mix(.875, .735, shade));
    vec3 s = mix(sea, ground, h);
    s += (h - hl) * .17 - max(0., h - hd) * .16;
    s -= dim * .13;
    s -= h * (1. - smoothstep(.72, .95, line)) * .10 * smoothstep(.62, .75, line);
    s = mix(s, vec3(1.), pow(1. - z, 2.6) * .92);
    for (int i = 0; i < 8; i++) {
      vec3 w = city[i]; vec3 v = vec3(w.x, w.y * cos(T) - w.z * sin(T), w.y * sin(T) + w.z * cos(T));
      if (v.z < .12) continue;
      vec2 q = p - v.xy; float k = (.55 + .45 * sin(time * 1.1 + float(i) * 2.1)) * smoothstep(.12, .4, v.z);
      float g = exp(-dot(q, q) * 9000.) + .32 * exp(-dot(q, q) * 700.)
        + .7 * exp(-abs(q.y) * 900.) * exp(-abs(q.x) * 55.) + .5 * exp(-abs(q.x) * 900.) * exp(-abs(q.y) * 70.);
      s += g * k * .75;
    }
    // The light is worked out in grey; dark becomes violet, light stays white.
    col = mix(col, mix(vec3(1.), vec3(.34, .10, .82), clamp((1. - s.r) * 1.75, 0., 1.)), inside);
  }
  o = vec4(col, 1.);
}`;

const CITIES = [[40.7, -74], [51.5, -0.1], [52.5, 13.4], [41, 29], [25.2, 55.3], [19, 72.8], [1.3, 103.8], [35.7, 139.7]];
const FPS = 30;

/** The globe fills the hero from the bottom edge of `above` down. */
export function Globe({ above }: { above: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [moving, setMoving] = useState(!reduced);
  const [state, setState] = useState<'loading' | 'on' | 'still'>('loading');
  const run = useRef(moving);
  run.current = moving;

  useEffect(() => {
    const canvas = ref.current!, hero = canvas.parentElement!;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
    let raf = 0, gone = false, seen = true, last = 0, t = 0, turn = 0, drawn = false;
    const place = () => {
      // Refs are cleared before this effect is, so a resize can still arrive while the page is being left.
      if (!above.current) return null;
      const h = hero.getBoundingClientRect(), top = Math.round(above.current.getBoundingClientRect().bottom - h.top) - 60;
      canvas.style.top = `${top}px`; canvas.style.height = `${h.height - top}px`;
      return { w: h.width, h: h.height - top };
    };
    place();
    if (!gl) { setState('still'); return; }
    const shader = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { setState('still'); return; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(prog, 'a'), 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const at = { c: u('c'), R: u('R'), rot: u('rot'), time: u('time'), city: u('city') };

    const draw = () => {
      const rot = 0.02 - t * 0.022 - turn;
      gl.uniform1f(at.rot, rot); gl.uniform1f(at.time, t);
      gl.uniform3fv(at.city, CITIES.flatMap(([la, lo]) => { const a = la! * Math.PI / 180, b = lo! * Math.PI / 180 - rot; return [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)]; }));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const resize = () => {
      const box = place();
      if (!box) return;
      const { w, h } = box, k = Math.min(devicePixelRatio, 1.75);
      canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
      const R = Math.max(w * 0.39, Math.min(330, h * 0.7));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(at.c, canvas.width / 2, canvas.height - (64 + R) * k); gl.uniform1f(at.R, R * k);
      if (drawn) draw();
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 1000 / FPS - 2) return;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!run.current || !seen) return;
      t += dt;
      turn += (scrollY * 0.0009 - turn) * Math.min(1, dt * 7); // scrolling turns the globe further, and it settles softly
      canvas.style.scale = String(1 + Math.min(1, scrollY / innerHeight) * 0.07);
      draw();
    };
    const img = new Image();
    img.src = '/globe.webp';
    img.decode().then(() => {
      if (gone) return;
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      drawn = true; resize(); setState('on'); raf = requestAnimationFrame(tick);
    }, () => !gone && setState('still'));
    const ro = new ResizeObserver(resize); ro.observe(hero);
    const io = new IntersectionObserver(([e]) => { seen = e!.isIntersecting; }); io.observe(canvas);
    const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); setState('still'); };
    canvas.addEventListener('webglcontextlost', lost);
    return () => { gone = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); canvas.removeEventListener('webglcontextlost', lost); };
  }, [above]);

  return (
    <>
      <canvas ref={ref} className={`globe ${state}`} aria-hidden="true" />
      {state === 'still' && <div className="globe-still" aria-hidden="true" style={{ top: ref.current?.style.top }} />}
      {state === 'on' && <button type="button" className="globe-btn" aria-label={moving ? 'Pause the globe' : 'Turn the globe'} onClick={() => setMoving(!moving)}>{moving ? <Pause aria-hidden /> : <Play aria-hidden />}</button>}
    </>
  );
}
