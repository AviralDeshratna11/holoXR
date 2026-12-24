// Copies MediaPipe's person masks off the graphics chip as small 8-bit images.
// MediaPipe's own read-back asks for a float format that some chips refuse, so the
// mask is first drawn into an ordinary RGBA image, which every chip can return.
const VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; uniform sampler2D t; uniform vec2 s; out vec4 o; void main(){ o = vec4(texture(t, gl_FragCoord.xy / s).r); }`;

export class MaskReader {
  constructor(canvas) { this.canvas = canvas; this.out = []; }
  setup(gl) {
    this.gl = gl;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = this.prog = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    this.size = gl.getUniformLocation(p, 's'); this.vao = gl.createVertexArray();
    this.fbo = gl.createFramebuffer(); this.tex = gl.createTexture(); this.w = 0;
  }
  // mask: an MPMask that has a WebGL texture; i: which person.
  read(mask, i) {
    const gl = this.canvas.getContext('webgl2'); if (!gl) return null;
    if (this.gl !== gl) this.setup(gl);
    const k = Math.min(1, 320 / Math.max(mask.width, mask.height)), w = Math.round(mask.width * k), h = Math.round(mask.height * k);
    const src = mask.getAsWebGLTexture();
    // MediaPipe shares this context, so put back everything we touch.
    const G = (n) => gl.getParameter(n), was = { prog: G(gl.CURRENT_PROGRAM), vao: G(gl.VERTEX_ARRAY_BINDING), fbo: G(gl.FRAMEBUFFER_BINDING), act: G(gl.ACTIVE_TEXTURE), vp: G(gl.VIEWPORT), pbo: G(gl.PIXEL_PACK_BUFFER_BINDING), blend: gl.isEnabled(gl.BLEND), depth: gl.isEnabled(gl.DEPTH_TEST), cull: gl.isEnabled(gl.CULL_FACE), sc: gl.isEnabled(gl.SCISSOR_TEST) };
    gl.activeTexture(gl.TEXTURE0); const tex0 = G(gl.TEXTURE_BINDING_2D);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    if (this.w !== w || this.h !== h) {
      this.w = w; this.h = h; gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0); this.rgba = new Uint8Array(w * h * 4); this.out = [];
    }
    for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST]) gl.disable(c);
    gl.viewport(0, 0, w, h); gl.useProgram(this.prog); gl.bindVertexArray(this.vao); gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform2f(this.size, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, this.rgba);
    gl.bindTexture(gl.TEXTURE_2D, tex0); gl.activeTexture(was.act); gl.useProgram(was.prog); gl.bindVertexArray(was.vao); gl.bindFramebuffer(gl.FRAMEBUFFER, was.fbo);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, was.pbo); gl.viewport(...was.vp);
    for (const [c, on] of [[gl.BLEND, was.blend], [gl.DEPTH_TEST, was.depth], [gl.CULL_FACE, was.cull], [gl.SCISSOR_TEST, was.sc]]) if (on) gl.enable(c);
    const b = (this.out[i] ||= new Uint8Array(w * h)); for (let q = 0; q < b.length; q++) b[q] = this.rgba[q * 4];
    return { w, h, data: b };
  }
}
