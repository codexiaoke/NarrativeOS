import { useEffect, useRef } from 'react';

const vertexSource = `
  attribute vec2 position;
  void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const fragmentSource = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
  #else
    precision mediump float;
  #endif
  uniform vec2 resolution;
  uniform float time;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
  }
  float field(vec2 p) {
    float result = 0.0, weight = 0.5;
    for (int i = 0; i < 3; i++) {
      result += weight * noise(p);
      p = mat2(1.6, -1.2, 1.2, 1.6) * p + 4.3;
      weight *= 0.5;
    }
    return result;
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / resolution;
    vec2 p = (gl_FragCoord.xy - resolution * 0.5) / min(resolution.x, resolution.y);
    float t = time * 0.22;
    vec2 flow = vec2(field(p * 1.15 + vec2(t * 0.24, -t * 0.18)),
                     field(p * 1.15 + vec2(5.2 - t * 0.2, 3.1 + t * 0.22)));
    float silk = field(p * 0.8 + flow * 1.2 + vec2(t * 0.12, -t * 0.08));
    float fold = 0.5 + 0.5 * sin(p.x * 6.2 + p.y * 4.8 + silk * 6.0 - t);
    float undertone = 0.5 + 0.5 * sin(p.x * -3.5 + p.y * 5.0 + silk * 4.0 + t * 0.6);
    float body = pow(fold, 3.0);
    float edge = pow(fold, 54.0);
    float light = 0.55 + 0.45 * field(p * 0.8 + flow + 2.0);
    vec3 color = vec3(0.027, 0.043, 0.066);
    color += vec3(0.055, 0.27, 0.38) * body * light;
    color += vec3(0.025, 0.11, 0.19) * pow(undertone, 3.0);
    color += vec3(0.27, 0.56, 0.67) * edge * light * 0.85;
    color += vec3(0.02, 0.05, 0.09) * (1.0 - fold);
    color *= 0.78 + 0.22 * smoothstep(0.0, 0.65, length(uv - 0.5));
    color += (hash(gl_FragCoord.xy) - 0.5) * 0.012;
    gl_FragColor = vec4(color, 1.0);
  }
`;

export function AuthBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
    // The CSS light field remains visible when WebGL is unavailable.
    if (!canvas || !gl) return;
    const shaders: WebGLShader[] = [];
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
    };
    const vertex = compile(gl.VERTEX_SHADER, vertexSource);
    const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    const buffer = gl.createBuffer();
    const dispose = () => {
      if (buffer) gl.deleteBuffer(buffer);
      if (program) gl.deleteProgram(program);
      shaders.forEach(shader => gl.deleteShader(shader));
    };
    if (!vertex || !fragment || !program || !buffer) { dispose(); return; }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { dispose(); return; }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const resolution = gl.getUniformLocation(program, 'resolution');
    const time = gl.getUniformLocation(program, 'time');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let elapsed = 0;
    let previous = 0;
    let lastDraw = 0;
    let contextLost = false;

    function draw() {
      if (!gl || !canvas || contextLost) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(resolution, canvas.width, canvas.height);
      gl.uniform1f(time, elapsed);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    function animate(now: number) {
      elapsed += previous ? Math.min((now - previous) / 1000, .05) : 0;
      previous = now;
      // Soft gradients need fewer pixels and frames than foreground controls.
      if (now - lastDraw >= 1000 / 30) { draw(); lastDraw = now; }
      frame = window.requestAnimationFrame(animate);
    }
    function syncAnimation() {
      window.cancelAnimationFrame(frame);
      previous = 0;
      draw();
      if (!motion.matches && !document.hidden && !contextLost) frame = window.requestAnimationFrame(animate);
    }
    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const scale = Math.min(1, Math.sqrt(900_000 / Math.max(1, rect.width * rect.height)));
      canvas.width = Math.max(1, Math.round(rect.width * scale));
      canvas.height = Math.max(1, Math.round(rect.height * scale));
      syncAnimation();
    }
    function loseContext() {
      contextLost = true;
      window.cancelAnimationFrame(frame);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    motion.addEventListener('change', syncAnimation);
    document.addEventListener('visibilitychange', syncAnimation);
    canvas.addEventListener('webglcontextlost', loseContext);
    resize();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', syncAnimation);
      document.removeEventListener('visibilitychange', syncAnimation);
      canvas.removeEventListener('webglcontextlost', loseContext);
      dispose();
    };
  }, []);

  return <canvas ref={canvasRef} className="auth-backdrop" aria-hidden="true" />;
}
