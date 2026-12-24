// Opens the device camera and copies frames, mirrored if needed, into a canvas.
export class CameraFeed {
  constructor() {
    this.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.mirror = true; this.stream = null; this.last = -1;
  }
  async open(facing = 'user') {
    this.close();
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera support', 'NotSupportedError');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    const got = this.stream.getVideoTracks()[0].getSettings().facingMode;
    this.facing = facing; this.mirror = (got || facing) !== 'environment';
    this.size();
    return this;
  }
  size() {
    const { videoWidth: w, videoHeight: h } = this.video, k = Math.min(1, 1280 / Math.max(w, h));
    this.canvas.width = Math.round(w * k); this.canvas.height = Math.round(h * k);
  }
  // Copies the newest frame. Returns false when there is no new one.
  grab() {
    const v = this.video;
    if (!this.stream || v.readyState < 2 || v.currentTime === this.last) return false;
    this.last = v.currentTime;
    const { width: w, height: h } = this.canvas;
    if (Math.abs(v.videoWidth / v.videoHeight - w / h) > 0.02) { this.size(); this.onresize?.(); }
    this.ctx.setTransform(this.mirror ? -1 : 1, 0, 0, 1, this.mirror ? this.canvas.width : 0, 0);
    this.ctx.drawImage(v, 0, 0, this.canvas.width, this.canvas.height);
    return true;
  }
  close() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.last = -1; }
}
