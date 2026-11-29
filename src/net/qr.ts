import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';

/** A QR code for `text` on a canvas, `cell` px per module, with the white quiet zone scanners need. */
export function qrCanvas(text: string, cell = 6): HTMLCanvasElement {
  const qr = qrcode(0, 'L');
  qr.addData(text);
  qr.make();
  const margin = 4 * cell;
  const size = qr.getModuleCount() * cell + 2 * margin;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.translate(margin, margin);
  qr.renderTo2dContext(ctx, cell);
  return canvas;
}

/** The parts of the Shape Detection API used here (Chrome on Android/macOS; not in Safari). */
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
declare const BarcodeDetector: { new (options: { formats: string[] }): BarcodeDetectorLike } | undefined;

/**
 * Reads QR codes from the back camera into a <video>. Needs a secure context (https) and a tap
 * first on iOS. Uses the browser's own detector where there is one, jsQR otherwise.
 */
export class QrScanner {
  private stream: MediaStream | null = null;
  private running = false;

  constructor(private readonly video: HTMLVideoElement) {
    video.playsInline = true;
    video.muted = true;
  }

  /** Scans until `onCode` returns true for a code (or `stop` is called). */
  async start(onCode: (text: string) => boolean): Promise<void> {
    if (!('mediaDevices' in navigator)) {
      throw new Error('No camera access here: the page must be opened over https');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.running = true;

    const detector = typeof BarcodeDetector === 'undefined' ? null : new BarcodeDetector({ formats: ['qr_code'] });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const read = async (): Promise<string | null> => {
      if (detector) return (await detector.detect(this.video))[0]?.rawValue ?? null;
      canvas.width = this.video.videoWidth;
      canvas.height = this.video.videoHeight;
      ctx.drawImage(this.video, 0, 0);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return jsQR(image.data, image.width, image.height)?.data ?? null;
    };
    const loop = async (): Promise<void> => {
      if (!this.running) return;
      if (this.video.readyState >= this.video.HAVE_ENOUGH_DATA && this.video.videoWidth > 0) {
        const text = await read().catch(() => null);
        if (text && this.running && onCode(text)) return this.stop();
      }
      requestAnimationFrame(() => void loop());
    };
    requestAnimationFrame(() => void loop());
  }

  stop(): void {
    this.running = false;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.video.srcObject = null;
  }
}
