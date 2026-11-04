export class DebugOverlay {
  private el: HTMLDivElement | null = null;

  constructor() {
    if (new URLSearchParams(location.search).get("debug") !== "1") return;
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;top:env(safe-area-inset-top,0);left:0;padding:6px 8px;background:rgba(0,0,0,.55);color:#0f0;font:12px/1.35 monospace;white-space:pre;pointer-events:none;z-index:10";
    document.body.appendChild(el);
    this.el = el;
  }

  set(lines: Record<string, string | number>) {
    if (!this.el) return;
    this.el.textContent = Object.entries(lines).map(([k, v]) => `${k}: ${v}`).join("\n");
  }
}