import { useEffect, useRef } from "react";

interface HeroShaderCanvasProps {
  paused?: boolean;
}

const VERTEX_SHADER = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res.xy) / min(u_res.x, u_res.y);

  vec2 m = (u_mouse - 0.5) * 0.45;
  float t = u_time * 0.22;

  vec2 q = vec2(
    fbm(p * 1.45 + vec2(t * 0.6, -t * 0.35)),
    fbm(p * 1.45 + vec2(-t * 0.4, t * 0.5) + vec2(5.2, 1.3))
  );

  vec2 r = vec2(
    fbm(p * 1.85 + 2.4 * q + vec2(1.7, 9.2) + t * 0.35 + m * 0.8),
    fbm(p * 1.85 + 2.4 * q + vec2(8.3, 2.8) - t * 0.30 - m * 0.6)
  );

  float field = fbm(p * 1.4 + 2.1 * r);

  // Volumetric horizon energy ribbons
  float waveA = exp(-abs(p.y - 0.16 + sin(p.x * 2.4 + t * 1.6 + q.x * 2.2) * 0.16) * 5.2);
  float waveB = exp(-abs(p.y + 0.05 + cos(p.x * 1.8 - t * 1.2 + r.y * 2.0) * 0.18) * 6.4);

  // Subtle pointer caustic beacon
  float mouseDist = length((uv - u_mouse) * vec2(u_res.x / max(u_res.y, 1.0), 1.0));
  float beacon = exp(-mouseDist * mouseDist * 7.5);

  // Palette: deep obsidian -> electric cobalt -> glacial cyan -> warm gold glint
  vec3 obsidian = vec3(0.019, 0.027, 0.043);
  vec3 cobalt   = vec3(0.045, 0.235, 0.560);
  vec3 cyan     = vec3(0.220, 0.741, 0.973);
  vec3 amber    = vec3(0.961, 0.620, 0.043);

  vec3 col = obsidian;
  col += cobalt * smoothstep(0.22, 0.92, field) * 0.62;
  col += cyan * waveA * (0.28 + 0.35 * r.x);
  col += mix(cobalt, cyan, 0.65) * waveB * 0.26;
  col += amber * smoothstep(0.68, 0.98, field * waveA * 1.65) * 0.28;
  col += cyan * beacon * 0.16;

  // Fine architectural dot/grid luminance
  vec2 gridUv = gl_FragCoord.xy / 48.0;
  vec2 g = abs(fract(gridUv - 0.5) - 0.5) / fwidth(gridUv);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  col += vec3(0.32, 0.62, 0.88) * line * (0.045 + beacon * 0.09) * smoothstep(0.05, 0.7, uv.y);

  // Edge vignette into pure obsidian bottom
  float vignette = smoothstep(1.38, 0.18, length(p * vec2(0.85, 1.05)));
  float bottomFade = smoothstep(0.0, 0.36, uv.y);
  col = mix(obsidian, col, vignette * (0.25 + 0.75 * bottomFade));

  gl_FragColor = vec4(col, 1.0);
}
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function HeroShaderCanvas({ paused = false }: HeroShaderCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    if (!gl) return;

    // fwidth requires OES_standard_derivatives in WebGL1
    gl.getExtension("OES_standard_derivatives");

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fsSource = gl.getExtension("OES_standard_derivatives")
      ? `#extension GL_OES_standard_derivatives : enable\n${FRAGMENT_SHADER}`
      : FRAGMENT_SHADER.replace(
          "vec2 g = abs(fract(gridUv - 0.5) - 0.5) / fwidth(gridUv);",
          "vec2 g = abs(fract(gridUv - 0.5) - 0.5) * 32.0;"
        );
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(program, "a_pos");
    const resLoc = gl.getUniformLocation(program, "u_res");
    const timeLoc = gl.getUniformLocation(program, "u_time");
    const mouseLoc = gl.getUniformLocation(program, "u_mouse");

    gl.useProgram(program);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    let width = 0;
    let height = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(1, Math.floor(rect.width * dpr));
      const nextH = Math.max(1, Math.floor(rect.height * dpr));
      if (nextW !== width || nextH !== height) {
        width = nextW;
        height = nextH;
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
    };
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);

    let targetMouseX = 0.56;
    let targetMouseY = 0.58;
    let mouseX = targetMouseX;
    let mouseY = targetMouseY;

    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const onPointerMove = (e: PointerEvent) => {
      if (!finePointer.matches) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = 1 - (e.clientY - rect.top) / rect.height;
      if (nx >= -0.1 && nx <= 1.1 && ny >= -0.1 && ny <= 1.1) {
        targetMouseX = Math.max(0, Math.min(1, nx));
        targetMouseY = Math.max(0, Math.min(1, ny));
      }
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    let visible = true;
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.02 }
    );
    intersectionObserver.observe(canvas);

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let elapsed = 4.2;
    let lastTs = performance.now();
    let rafId = 0;

    const drawFrame = () => {
      gl.uniform2f(resLoc, width, height);
      gl.uniform1f(timeLoc, elapsed);
      gl.uniform2f(mouseLoc, mouseX, mouseY);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (visible && !pausedRef.current && !reduceMotion.matches) {
        elapsed += dt;
        mouseX += (targetMouseX - mouseX) * 0.055;
        mouseY += (targetMouseY - mouseY) * 0.055;
        drawFrame();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    // Always draw an immediate still frame so reduced-motion & paused modes look rich
    drawFrame();
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* Guaranteed rich fallback aurora underneath WebGL canvas */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(68% 58% at 50% 18%, rgba(47,140,255,0.22) 0%, rgba(14,165,233,0.09) 42%, rgba(5,7,11,0) 76%), radial-gradient(45% 40% at 78% 28%, rgba(245,158,11,0.12) 0%, rgba(5,7,11,0) 70%), #05070b",
        }}
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full opacity-95"
      />
      {/* Top hairline sheen & seamless blend into lower obsidian bands */}
      <div
        className="absolute inset-x-0 bottom-0 h-44"
        style={{
          background:
            "linear-gradient(to bottom, rgba(5,7,11,0) 0%, rgba(5,7,11,0.82) 64%, #05070b 100%)",
        }}
      />
    </div>
  );
}
