import type { Score } from '../../../shared/types.js';

export interface HudPlayerInfo {
  name: string;
  color: string;
  initials: string;
}

export interface HudConfig {
  container: HTMLElement;
  onTogglePause: () => void;
}

export interface HudState {
  leftPlayer: HudPlayerInfo;
  rightPlayer: HudPlayerInfo;
  score: Score;
  paused: boolean;
  rallyState: string;
}

/**
 * Pure DOM + CSS broadcast HUD overlay (not rendered in WebGL canvas so it stays crisp on TVs).
 */
export class ArenaHud {
  private root: HTMLDivElement;
  private leftAvatarEl: HTMLDivElement;
  private leftNameEl: HTMLSpanElement;
  private leftServeEl: HTMLSpanElement;
  private rightAvatarEl: HTMLDivElement;
  private rightNameEl: HTMLSpanElement;
  private rightServeEl: HTMLSpanElement;
  private scoreTextEl: HTMLSpanElement;
  private pauseBtn: HTMLButtonElement;
  private chevronBtn: HTMLButtonElement;
  private rallyLabelEl: HTMLSpanElement;
  private rallyExpanded = false;

  constructor(config: HudConfig) {
    this.root = document.createElement('div');
    this.root.className = 'arena-hud-layer';

    // Top centre scoreboard: two avatar circles, points (0 to 11), server indicator
    const board = document.createElement('div');
    board.className = 'arena-scoreboard glass-panel';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'arena-sb-player';
    this.leftAvatarEl = document.createElement('div');
    this.leftAvatarEl.className = 'arena-avatar';
    this.leftNameEl = document.createElement('span');
    this.leftNameEl.className = 'arena-sb-name';
    this.leftServeEl = document.createElement('span');
    this.leftServeEl.className = 'arena-serve-dot';
    this.leftServeEl.title = 'Serving';
    leftGroup.append(this.leftAvatarEl, this.leftNameEl, this.leftServeEl);

    this.scoreTextEl = document.createElement('span');
    this.scoreTextEl.className = 'arena-sb-points display-font';
    this.scoreTextEl.textContent = '0 - 0';

    const rightGroup = document.createElement('div');
    rightGroup.className = 'arena-sb-player arena-sb-player-right';
    this.rightServeEl = document.createElement('span');
    this.rightServeEl.className = 'arena-serve-dot';
    this.rightServeEl.title = 'Serving';
    this.rightNameEl = document.createElement('span');
    this.rightNameEl.className = 'arena-sb-name';
    this.rightAvatarEl = document.createElement('div');
    this.rightAvatarEl.className = 'arena-avatar';
    rightGroup.append(this.rightServeEl, this.rightNameEl, this.rightAvatarEl);

    board.append(leftGroup, this.scoreTextEl, rightGroup);

    // Top right: pause button
    this.pauseBtn = document.createElement('button');
    this.pauseBtn.className = 'arena-pause-btn glass-panel';
    this.pauseBtn.type = 'button';
    this.pauseBtn.setAttribute('aria-label', 'Pause match');
    this.pauseBtn.textContent = '⏸';
    this.pauseBtn.addEventListener('click', config.onTogglePause);

    // Bottom centre: small chevron for rally state
    const bottomWrap = document.createElement('div');
    bottomWrap.className = 'arena-rally-wrap';

    this.rallyLabelEl = document.createElement('span');
    this.rallyLabelEl.className = 'arena-rally-pill glass-panel';

    this.chevronBtn = document.createElement('button');
    this.chevronBtn.className = 'arena-chevron-btn glass-panel';
    this.chevronBtn.type = 'button';
    this.chevronBtn.setAttribute('aria-label', 'Toggle rally status');
    this.chevronBtn.textContent = '⌃';
    this.chevronBtn.addEventListener('click', () => {
      this.rallyExpanded = !this.rallyExpanded;
      this.chevronBtn.textContent = this.rallyExpanded ? '⌄' : '⌃';
      this.rallyLabelEl.classList.toggle('visible', this.rallyExpanded);
    });

    bottomWrap.append(this.rallyLabelEl, this.chevronBtn);
    this.root.append(board, this.pauseBtn, bottomWrap);
    config.container.appendChild(this.root);
  }

  public update(state: HudState): void {
    this.leftAvatarEl.textContent = state.leftPlayer.initials;
    this.leftAvatarEl.style.borderColor = state.leftPlayer.color;
    this.leftAvatarEl.style.color = state.leftPlayer.color;
    this.leftNameEl.textContent = state.leftPlayer.name;
    this.leftServeEl.classList.toggle('active', state.score.server === 'near');

    this.rightAvatarEl.textContent = state.rightPlayer.initials;
    this.rightAvatarEl.style.borderColor = state.rightPlayer.color;
    this.rightAvatarEl.style.color = state.rightPlayer.color;
    this.rightNameEl.textContent = state.rightPlayer.name;
    this.rightServeEl.classList.toggle('active', state.score.server === 'far');

    const p0 = state.score.points[0] ?? 0;
    const p1 = state.score.points[1] ?? 0;
    this.scoreTextEl.textContent = `${p0} - ${p1}`;

    this.pauseBtn.textContent = state.paused ? '▶' : '⏸';
    this.rallyLabelEl.textContent = state.rallyState;
  }

  public dispose(): void {
    this.root.remove();
  }
}
