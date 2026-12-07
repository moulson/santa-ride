const BEST_KEY = "santags_best_m";

function readBest(): number {
  try {
    const n = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function writeBest(m: number) {
  try {
    localStorage.setItem(BEST_KEY, String(Math.max(0, Math.floor(m))));
  } catch {
    /* private mode */
  }
}

/** Flat HUD + Game Over overlay matching the start-screen type. */
export class GameHud {
  private scoreEl: HTMLDivElement;
  private overlay: HTMLDivElement;
  private finalEl: HTMLDivElement;
  private bestEl: HTMLDivElement;
  private retryBtn: HTMLButtonElement;
  private onRetry: () => void;

  constructor(onRetry: () => void) {
    this.onRetry = onRetry;

    this.scoreEl = document.createElement("div");
    this.scoreEl.id = "hudScore";
    this.scoreEl.setAttribute("aria-live", "polite");
    this.scoreEl.hidden = true;
    document.body.appendChild(this.scoreEl);

    this.overlay = document.createElement("div");
    this.overlay.id = "gameOver";
    this.overlay.hidden = true;
    this.overlay.innerHTML = `
      <div class="goInner">
        <div class="goTitle"><span class="goT1">Game</span><span class="goT2">Over</span></div>
        <div class="goStats">
          <div class="goRow"><span class="goLabel">Distance</span><span class="goValue" id="goFinal">0 m</span></div>
          <div class="goRow"><span class="goLabel">Best</span><span class="goValue" id="goBest">0 m</span></div>
        </div>
        <button type="button" id="goRetry" class="goRetry">Retry</button>
      </div>`;
    document.body.appendChild(this.overlay);
    this.finalEl = this.overlay.querySelector("#goFinal") as HTMLDivElement;
    this.bestEl = this.overlay.querySelector("#goBest") as HTMLDivElement;
    this.retryBtn = this.overlay.querySelector("#goRetry") as HTMLButtonElement;
    this.retryBtn.addEventListener("pointerup", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.hideGameOver();
      this.onRetry();
    });
  }

  showScore() {
    this.scoreEl.hidden = false;
  }

  hideScore() {
    this.scoreEl.hidden = true;
  }

  setScore(metres: number) {
    this.scoreEl.textContent = `${Math.max(0, Math.floor(metres))} m`;
  }

  showGameOver(metres: number) {
    const score = Math.max(0, Math.floor(metres));
    const prev = readBest();
    const best = Math.max(prev, score);
    writeBest(best);
    this.finalEl.textContent = `${score} m`;
    this.bestEl.textContent = `${best} m`;
    this.hideScore();
    this.overlay.hidden = false;
  }

  hideGameOver() {
    this.overlay.hidden = true;
  }

  get best() {
    return readBest();
  }
}
