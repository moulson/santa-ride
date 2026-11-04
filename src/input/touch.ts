export class TouchKeyInput {
  private pointers = new Map<number, number>();
  private keys = new Set<string>();
  onLongPress: (() => void) | null = null;
  private pressTimer = 0;

  constructor(target: HTMLElement) {
    const side = (x: number) => (x < window.innerWidth / 2 ? -1 : 1);
    target.addEventListener("pointerdown", (e) => {
      this.pointers.set(e.pointerId, side(e.clientX));
      clearTimeout(this.pressTimer);
      this.pressTimer = window.setTimeout(() => this.onLongPress?.(), 800);
    });
    target.addEventListener("pointermove", (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, side(e.clientX));
    });
    const up = (e: PointerEvent) => { this.pointers.delete(e.pointerId); clearTimeout(this.pressTimer); };
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
    window.addEventListener("keydown", (e) => this.keys.add(e.key.toLowerCase()));
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => { this.keys.clear(); this.pointers.clear(); });
  }

  get touching(): boolean { return this.pointers.size > 0; }

  value(): number {
    let v = 0;
    for (const s of this.pointers.values()) v += s;
    if (this.keys.has("a") || this.keys.has("arrowleft")) v -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) v += 1;
    return Math.max(-1, Math.min(1, v));
  }
}