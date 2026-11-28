export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A sprite sheet plus its named sub-images (Kenney / Starling XML TextureAtlas format). */
export class Atlas {
  constructor(
    readonly image: HTMLImageElement,
    private readonly frames: ReadonlyMap<string, Frame>,
  ) {}

  frame(name: string): Frame {
    const f = this.frames.get(name);
    if (!f) throw new Error(`Atlas has no frame "${name}"`);
    return f;
  }

  draw(ctx: CanvasRenderingContext2D, name: string, dx: number, dy: number, dw?: number, dh?: number): void {
    const f = this.frame(name);
    ctx.drawImage(this.image, f.x, f.y, f.w, f.h, dx, dy, dw ?? f.w, dh ?? f.h);
  }
}

export async function loadAtlas(xmlUrl: string): Promise<Atlas> {
  const response = await fetch(xmlUrl);
  if (!response.ok) throw new Error(`Failed to load ${xmlUrl}: ${response.status}`);
  const doc = new DOMParser().parseFromString(await response.text(), 'application/xml');
  const root = doc.querySelector('TextureAtlas');
  if (!root) throw new Error(`${xmlUrl} is not a TextureAtlas`);

  const frames = new Map<string, Frame>();
  for (const el of root.querySelectorAll('SubTexture')) {
    const num = (attr: string): number => Number(el.getAttribute(attr));
    frames.set(el.getAttribute('name')!.replace(/\.png$/, ''), { x: num('x'), y: num('y'), w: num('width'), h: num('height') });
  }
  const imageUrl = new URL(root.getAttribute('imagePath')!, new URL(xmlUrl, location.href)).href;
  return new Atlas(await loadImage(imageUrl), frames);
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image ${url}`));
    img.src = url;
  });
}
