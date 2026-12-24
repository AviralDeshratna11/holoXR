// Draws a world exactly as the projector must throw it onto the floor for one pair of eyes.
import * as THREE from 'three';
import { eyeMatrices } from './projection.js';
export const NEAR = 0.05, FAR = 14;
const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
export class Pass { // one full-screen draw
  constructor(frag, uniforms) { this.u = uniforms; this.s = new THREE.Scene(); this.m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false }); const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.m); q.frustumCulled = false; this.s.add(q); this.c = new THREE.Camera(); }
  draw(r, target) { r.setRenderTarget(target); r.render(this.s, this.c); }
}
// Shared by every world: where on the floor, and how deep, each picture point lies.
export const REACH = `
uniform sampler2D tCol, tDep; uniform vec3 eye; uniform vec2 area; uniform float time;
float depthAt(vec2 uv){ float z=texture2D(tDep,uv).r; return ${NEAR.toFixed(3)}*${FAR.toFixed(1)}/(${FAR.toFixed(1)}-z*${(FAR - NEAR).toFixed(3)}); }
vec3 pointAt(vec2 uv){ vec3 f=vec3((uv-.5)*area,0.); return eye+(f-eye)*(depthAt(uv)/eye.z); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.31,289.17)))*43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+7.1; a*=.5; } return s; }
`;
export class Play {
  constructor(renderer, w = 3.2, h = 2, px = 1600) {
    this.r = renderer; this.w = w; this.h = h; const H = Math.round((px * h) / w);
    const d = new THREE.DepthTexture(px, H, THREE.UnsignedIntType);
    this.a = new THREE.WebGLRenderTarget(px, H, { type: THREE.HalfFloatType, samples: 4, depthTexture: d });
    this.b = new THREE.WebGLRenderTarget(px, H, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.b.texture.anisotropy = 8;
    this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = false; this.cam.matrixWorldAutoUpdate = false; this.eye = [0, -0.6, 1.6];
    this.base = { tCol: { value: this.a.texture }, tDep: { value: d }, eye: { value: new THREE.Vector3() }, area: { value: new THREE.Vector2(w, h) }, time: { value: 0 } };
  }
  get texture() { return this.b.texture; }
  // eye: where the viewer's eyes are, floor metres. For several viewers use a high, central point.
  render(world, eye, time) {
    const { r, cam } = this, { P, V } = eyeMatrices(eye, this.w, this.h, NEAR, FAR); this.eye = eye; cam.projectionMatrix.fromArray(P); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.matrixWorldInverse.fromArray(V); cam.matrixWorld.copy(cam.matrixWorldInverse).invert(); cam.position.set(...eye);
    this.base.eye.value.set(...eye); this.base.time.value = time; world.pass ||= new Pass(REACH + world.frag, { ...this.base, ...world.uniforms });
    const old = r.getRenderTarget(), ac = r.autoClear, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setClearColor(world.clear || 0x000000, 1); r.autoClear = true; r.setRenderTarget(this.a); r.render(world.scene, cam); world.pass.draw(r, this.b); r.setRenderTarget(old); r.autoClear = ac; r.setClearColor(cc, ca);
  }
}
