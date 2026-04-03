/**
 * 크로스워드 게임 — 플랫폼 임베드 모듈
 *
 * 변경 이력:
 *   v3 (모듈화) — 결과 화면 제거, 데이터 외부 주입, postMessage API 정리
 *
 * 플랫폼 연동 (postMessage):
 *   플랫폼 → 게임:
 *     START_GAME   { stageData: {...}, settings?: { clueLang } }
 *     PAUSE_GAME
 *     RESUME_GAME
 *   게임 → 플랫폼:
 *     GAME_READY
 *     GAME_COMPLETE  { score, stars, correctCount, totalCount, timeSpent, details }
 *     GAME_EXIT
 *
 * 독립 실행 (폴백):
 *     ?stage=L1-U01-S1  +  data/stages.json 로컬 파일
 */

// ─── 사운드 ───

function playCorrect() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = ctx.currentTime + i * 0.13;
      gain.gain.setValueAtTime(0.28, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.start(t); osc.stop(t + 0.28);
    });
  } catch(e) {}
}

function playWrong() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(100, ctx.currentTime + 0.35);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.35);
  } catch(e) {}
}

function playHint() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1100, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.3);
  } catch(e) {}
}

// ─── 게임 클래스 ───

class CrosswordGame {
  constructor() {
    this.stage = null;
    this.words = [];
    this.generator = null;
    this.grid = null;
    this.placements = [];
    this.userAnswers = {};
    this.hintedWords = new Set();
    this.hintedCells = new Set();
    this.hintCount = 0;
    this.completedWords = new Set();
    this.errorCells = new Set();
    this.startTime = null;
    this.timerInterval = null;
    this.timerPaused = false;
    this.pausedElapsed = 0;
    this.selectedWordId = null;
    this.cursorKey = null;
    this.langKo = false;
    this._platformReady = false;
    this._eventsAttached = false;
  }

  /**
   * 게임 시작 — 스테이지 데이터를 직접 받아서 초기화
   * @param {Object} stageData - { id, words: [{ lemma, definition, meaning_ko?, meaning_ja?, pos, hint }] }
   * @param {Object} [settings] - { clueLang: 'en'|'ko' }
   */
  start(stageData, settings = {}) {
    if (!stageData || !stageData.words || stageData.words.length === 0) {
      console.error('CrosswordGame.start(): stageData.words is required');
      return;
    }

    if (settings.clueLang === 'ko') this.langKo = true;

    // 상태 리셋
    this.stage = stageData;
    this.words = stageData.words.map(w => w.lemma);
    this.userAnswers = {};
    this.hintedWords = new Set();
    this.hintedCells = new Set();
    this.hintCount = 0;
    this.completedWords = new Set();
    this.errorCells = new Set();
    this.selectedWordId = null;
    this.cursorKey = null;

    this.generator = new CrosswordGenerator(this.words);
    this.generator.generate();
    this.grid = this.generator.getGrid();
    this.placements = this.generator.getPlacements();

    if (!this._eventsAttached) {
      this._attachEventListeners();
      this._eventsAttached = true;
    }

    // 씬 전환: 페이드 아웃 → 렌더 → 페이드 인
    const main = document.querySelector('.main');
    const isFirstLoad = !this._hasStartedBefore;
    this._hasStartedBefore = true;

    if (main && !isFirstLoad) {
      main.style.transition = 'opacity 0.25s ease';
      main.style.opacity = '0';
      setTimeout(() => {
        this._renderUI();
        this._startTimer();
        this._autoSelectLowest();
        setTimeout(() => { main.style.opacity = '1'; }, 30);
      }, 260);
    } else {
      this._renderUI();
      this._startTimer();
      this._autoSelectLowest();
    }

    // 버튼 활성화
    const cb = document.getElementById('checkBtn');
    if (cb) cb.disabled = false;
    const hb = document.getElementById('hintBtn');
    if (hb) hb.disabled = false;

    console.log(`[Crossword] Started: ${stageData.id || 'custom'}, Words: ${this.placements.length}`);
  }

  /**
   * 하위 호환용 — stageId + 로컬 JSON으로 초기화
   * (독립 실행 또는 디버그용)
   */
  async init(stageId) {
    try {
      const response = await fetch('data/stages.json');
      const data = await response.json();
      const stage = data.stages.find(s => s.id === stageId);
      if (!stage) {
        console.warn(`Stage not found: ${stageId}`);
        return;
      }
      this.start(stage);
    } catch (e) {
      console.error('Error loading game:', e);
    }
  }

  // ─── 자동 선택: 제일 아래 단어 ───

  _autoSelectLowest() {
    if (this.placements.length === 0) return;
    const lowest = this.placements.reduce((prev, curr) => {
      const prevBottom = prev.row + (prev.direction === 'DOWN' ? prev.word.length - 1 : 0);
      const currBottom = curr.row + (curr.direction === 'DOWN' ? curr.word.length - 1 : 0);
      return currBottom > prevBottom ? curr : prev;
    });
    const lowestClueId = `${lowest.direction.charAt(0)}-${lowest.clueNum}`;
    this._selectWord(lowestClueId, lowest);
  }

  // ─── 렌더링 ───

  _renderUI() {
    this._renderGrid();
    this._renderClues();
    this._updateProgress();
  }

  _renderGrid() {
    const gridEl = document.getElementById('grid');
    gridEl.innerHTML = '';

    const { width, height } = this.generator.getGridSize();
    gridEl.style.gridTemplateColumns = `repeat(${width}, var(--cell))`;

    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const cellEl = document.createElement('div');
        const letter = this.grid[r]?.[c];

        if (letter === null || letter === undefined) {
          cellEl.className = 'cell';
        } else {
          cellEl.className = 'cell open';
          cellEl.tabIndex = 0;
          cellEl.dataset.row = r;
          cellEl.dataset.col = c;

          const cellKey = `${r}-${c}`;

          if (this.errorCells && this.errorCells.has(cellKey)) {
            cellEl.classList.add('error');
          } else if (this.completedWords.size > 0) {
            const placement = this.placements.find(p =>
              (p.direction === 'ACROSS' && p.row === r && p.col <= c && c < p.col + p.word.length) ||
              (p.direction === 'DOWN' && p.col === c && p.row <= r && r < p.row + p.word.length)
            );
            if (placement && this.completedWords.has(placement.word)) {
              cellEl.classList.add('correct');
            }
          }

          const startPlacement = this.placements.find(p => p.row === r && p.col === c);
          if (startPlacement) {
            const numEl = document.createElement('span');
            numEl.className = 'cell-num';
            numEl.textContent = startPlacement.clueNum;
            cellEl.appendChild(numEl);
          }

          if (this.userAnswers[cellKey]) {
            const letterEl = document.createElement('span');
            letterEl.className = 'cell-letter';
            if (this.hintedCells.has(cellKey)) {
              letterEl.classList.add('is-hint');
            }
            letterEl.textContent = this.userAnswers[cellKey].toUpperCase();
            cellEl.appendChild(letterEl);
          }

          cellEl.addEventListener('click', (e) => this._onCellClick(r, c, e));
        }

        gridEl.appendChild(cellEl);
      }
    }

    if (this.cursorKey) {
      const [cr, cc] = this.cursorKey.split('-').map(Number);
      const el = document.querySelector(`[data-row="${cr}"][data-col="${cc}"]`);
      if (el) el.focus({ preventScroll: true });
    }
  }

  _renderClues() {
    const acrossEl = document.getElementById('acrossClues');
    const downEl = document.getElementById('downClues');

    acrossEl.innerHTML = '';
    downEl.innerHTML = '';

    for (const placement of this.placements) {
      const word = placement.word;
      const wordDef = this.stage.words.find(w => w.lemma.toUpperCase() === word);
      const clueId = `${placement.direction.charAt(0)}-${placement.clueNum}`;

      const clueEl = document.createElement('div');
      clueEl.className = 'clue-item';
      clueEl.dataset.clueId = clueId;

      if (this.selectedWordId === clueId) clueEl.classList.add('active');
      if (this.completedWords.has(word)) clueEl.classList.add('done');

      const numBadge = document.createElement('div');
      numBadge.className = 'clue-num-badge';
      numBadge.textContent = placement.clueNum;

      const bodyEl = document.createElement('div');

      const textEl = document.createElement('div');
      textEl.className = 'clue-text';
      if (this.langKo && (wordDef.meaning_ko || wordDef.meaning_ja)) {
        textEl.textContent = wordDef.meaning_ko || wordDef.meaning_ja;
      } else {
        textEl.textContent = wordDef.definition;
      }

      const blanksEl = document.createElement('div');
      blanksEl.className = 'clue-blanks';

      for (let i = 0; i < word.length; i++) {
        const blankEl = document.createElement('span');
        blankEl.className = 'blank';

        const cellKey = this._getCellKey(placement, i);
        const letterInUserAnswer = this.userAnswers[cellKey];

        if (letterInUserAnswer) {
          blankEl.textContent = letterInUserAnswer.toUpperCase();
          if (this.completedWords.has(word)) {
            blankEl.classList.add('filled');
          } else if (this.hintedCells.has(cellKey)) {
            blankEl.classList.add('hinted');
          } else {
            blankEl.classList.add('typed');
          }
        }

        blanksEl.appendChild(blankEl);
      }

      bodyEl.appendChild(textEl);
      bodyEl.appendChild(blanksEl);

      clueEl.appendChild(numBadge);
      clueEl.appendChild(bodyEl);

      clueEl.addEventListener('click', () => this._selectWord(clueId, placement));

      if (placement.direction === 'ACROSS') {
        acrossEl.appendChild(clueEl);
      } else {
        downEl.appendChild(clueEl);
      }
    }
  }

  // ─── 셀 / 단어 선택 ───

  _focusCell(el) {
    if (!el) return;
    this.cursorKey = `${el.dataset.row}-${el.dataset.col}`;
    el.focus({ preventScroll: true });
  }

  _selectWord(clueId, placement) {
    this.selectedWordId = clueId;
    this._updateGridHighlight();
    this._renderClues();

    const activeClue = document.querySelector(`[data-clue-id="${clueId}"]`);
    if (activeClue) {
      activeClue.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    const firstEmptyCell = this._findFirstEmptyCell(placement);
    this._focusCell(firstEmptyCell);
  }

  _updateGridHighlight() {
    const cells = document.querySelectorAll('.cell.open');
    cells.forEach(cell => {
      cell.classList.remove('in-word');
      if (!this.selectedWordId) return;

      const r = parseInt(cell.dataset.row);
      const c = parseInt(cell.dataset.col);

      const matches = this.placements.filter(p => {
        if (p.direction === 'ACROSS') {
          return p.row === r && p.col <= c && c < p.col + p.word.length;
        } else {
          return p.col === c && p.row <= r && r < p.row + p.word.length;
        }
      });

      for (const placement of matches) {
        const clueId = `${placement.direction.charAt(0)}-${placement.clueNum}`;
        if (clueId === this.selectedWordId) {
          cell.classList.add('in-word');
          break;
        }
      }
    });
  }

  _onCellClick(row, col, e) {
    e.stopPropagation();

    const matches = this.placements.filter(p => {
      if (p.direction === 'ACROSS') {
        return p.row === row && p.col <= col && col < p.col + p.word.length;
      } else {
        return p.col === col && p.row <= row && row < p.row + p.word.length;
      }
    });

    if (matches.length === 0) return;

    if (this.selectedWordId && matches.length > 1) {
      const currentIdx = matches.findIndex(p =>
        `${p.direction.charAt(0)}-${p.clueNum}` === this.selectedWordId
      );
      if (currentIdx !== -1) {
        const next = matches[(currentIdx + 1) % matches.length];
        const clueId = `${next.direction.charAt(0)}-${next.clueNum}`;
        this._selectWord(clueId, next);
        return;
      }
    }

    const placement = matches[0];
    const clueId = `${placement.direction.charAt(0)}-${placement.clueNum}`;
    this._selectWord(clueId, placement);
  }

  // ─── 유틸리티 ───

  _getCellKey(placement, i) {
    if (placement.direction === 'ACROSS') {
      return `${placement.row}-${placement.col + i}`;
    } else {
      return `${placement.row + i}-${placement.col}`;
    }
  }

  _findFirstEmptyCell(placement) {
    for (let i = 0; i < placement.word.length; i++) {
      const cellKey = this._getCellKey(placement, i);
      if (!this.userAnswers[cellKey]) {
        const [r, c] = cellKey.split('-').map(Number);
        return document.querySelector(`[data-row="${r}"][data-col="${c}"]`);
      }
    }
    return null;
  }

  _getSelectedPlacement() {
    if (!this.selectedWordId) return null;
    const [direction, clueNum] = this.selectedWordId.split('-');
    const directionFull = direction === 'A' ? 'ACROSS' : 'DOWN';
    const num = parseInt(clueNum);
    return this.placements.find(p =>
      p.direction === directionFull && p.clueNum === num
    );
  }

  _findCrossPlacement(row, col, currentPlacement) {
    const crossDir = currentPlacement.direction === 'ACROSS' ? 'DOWN' : 'ACROSS';
    return this.placements.find(p =>
      p.direction === crossDir &&
      (crossDir === 'ACROSS'
        ? p.row === row && p.col <= col && col < p.col + p.word.length
        : p.col === col && p.row <= row && row < p.row + p.word.length)
    );
  }

  // ─── 이벤트 처리 ───

  _attachEventListeners() {
    document.addEventListener('keydown', (e) => this._onKeyDown(e));

    const hintBtn = document.getElementById('hintBtn');
    if (hintBtn) hintBtn.addEventListener('click', () => this._onHint());

    const checkBtn = document.getElementById('checkBtn');
    if (checkBtn) checkBtn.addEventListener('click', () => this._onCheck());

    const langBtn = document.getElementById('langBtn');
    if (langBtn) langBtn.addEventListener('click', () => this._onToggleLang());

    // 모바일 온스크린 키보드
    const keyboard = document.getElementById('keyboard');
    const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    if (keyboard && isTouchDevice) {
      keyboard.style.display = 'flex';
    }
    if (keyboard) {
      keyboard.addEventListener('click', (e) => {
        const key = e.target.closest('.kb-key');
        if (!key) return;
        const value = key.dataset.key;
        if (!value) return;
        const placement = this._getSelectedPlacement();
        if (!placement) return;

        if (value === 'BACKSPACE') {
          this._deleteLetterInWord(placement);
        } else if (value === 'ENTER') {
          this._onCheck();
        } else if (/^[A-Z]$/.test(value)) {
          this._inputLetterInWord(placement, value);
        }
      });
    }

    // postMessage 리스너 — 플랫폼에서 START_GAME으로 데이터 직접 주입
    window.addEventListener('message', (e) => {
      if (e.data?.type === 'START_GAME') {
        const { stageData, settings } = e.data.payload || {};
        if (stageData) {
          this._platformReady = true;
          this.start(stageData, settings || {});
        }
      }
      if (e.data?.type === 'PAUSE_GAME') this._pauseTimer();
      if (e.data?.type === 'RESUME_GAME') this._resumeTimer();
    });
  }

  _onKeyDown(e) {
    if (!this.selectedWordId) return;
    const placement = this._getSelectedPlacement();
    if (!placement) return;

    if (/^[a-zA-Z]$/.test(e.key)) {
      e.preventDefault();
      this._inputLetterInWord(placement, e.key.toUpperCase());
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      this._deleteLetterInWord(placement);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      this._jumpToNextClue();
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      this._moveCursor(placement, e.key);
    }
  }

  // ─── 입력 / 삭제 ───

  _inputLetterInWord(placement, letter) {
    const activeCell = document.activeElement;
    let r, c;
    if (activeCell && activeCell.dataset.row) {
      r = parseInt(activeCell.dataset.row);
      c = parseInt(activeCell.dataset.col);
    } else {
      const firstCell = this._findFirstEmptyCell(placement);
      if (!firstCell) return;
      r = parseInt(firstCell.dataset.row);
      c = parseInt(firstCell.dataset.col);
    }

    const cellKey = `${r}-${c}`;
    this.userAnswers[cellKey] = letter;

    this._renderGrid();
    this._renderClues();
    this._updateProgress();

    const currentIdx = placement.direction === 'ACROSS'
      ? c - placement.col
      : r - placement.row;

    this._moveCursorToNext(placement, currentIdx);
    this._autoCheckWord(placement);

    const crossPlacement = this._findCrossPlacement(r, c, placement);
    if (crossPlacement) this._autoCheckWord(crossPlacement);
  }

  _deleteLetterInWord(placement) {
    const activeCell = document.activeElement;
    if (!activeCell || !activeCell.dataset.row) return;

    const r = parseInt(activeCell.dataset.row);
    const c = parseInt(activeCell.dataset.col);
    const cellKey = `${r}-${c}`;

    if (this.userAnswers[cellKey]) {
      delete this.userAnswers[cellKey];
      this.hintedCells.delete(cellKey);
      this._renderGrid();
      this._renderClues();
      this._updateProgress();
    } else {
      const currentIdx = placement.direction === 'ACROSS'
        ? c - placement.col
        : r - placement.row;
      if (currentIdx > 0) {
        const prevKey = this._getCellKey(placement, currentIdx - 1);
        delete this.userAnswers[prevKey];
        this.hintedCells.delete(prevKey);
        this._renderGrid();
        this._renderClues();
        this._moveCursorToPrev(placement, currentIdx - 1);
      }
    }
  }

  // ─── 커서 이동 ───

  _moveCursorToNext(placement, currentIdx) {
    if (currentIdx + 1 < placement.word.length) {
      const nextKey = this._getCellKey(placement, currentIdx + 1);
      const [r, c] = nextKey.split('-').map(Number);
      this._focusCell(document.querySelector(`[data-row="${r}"][data-col="${c}"]`));
    }
  }

  _moveCursorToPrev(placement, currentIdx) {
    if (currentIdx >= 0) {
      const prevKey = this._getCellKey(placement, currentIdx);
      const [r, c] = prevKey.split('-').map(Number);
      this._focusCell(document.querySelector(`[data-row="${r}"][data-col="${c}"]`));
    }
  }

  _moveCursor(placement, key) {
    const activeCell = document.activeElement;
    if (!activeCell || !activeCell.dataset.row) return;

    const r = parseInt(activeCell.dataset.row);
    const c = parseInt(activeCell.dataset.col);
    let nextR = r, nextC = c;

    if (placement.direction === 'ACROSS') {
      if (['ArrowLeft', 'ArrowUp'].includes(key)) {
        nextC = Math.max(placement.col, c - 1);
      } else {
        nextC = Math.min(placement.col + placement.word.length - 1, c + 1);
      }
    } else {
      if (['ArrowUp', 'ArrowLeft'].includes(key)) {
        nextR = Math.max(placement.row, r - 1);
      } else {
        nextR = Math.min(placement.row + placement.word.length - 1, r + 1);
      }
    }

    this._focusCell(document.querySelector(`[data-row="${nextR}"][data-col="${nextC}"]`));
  }

  _jumpToNextClue() {
    const currentIdx = this.placements.findIndex(p =>
      `${p.direction.charAt(0)}-${p.clueNum}` === this.selectedWordId
    );
    if (currentIdx >= 0 && currentIdx < this.placements.length - 1) {
      const nextPlacement = this.placements[currentIdx + 1];
      const nextClueId = `${nextPlacement.direction.charAt(0)}-${nextPlacement.clueNum}`;
      this._selectWord(nextClueId, nextPlacement);
    }
  }

  _jumpToNextIncomplete(currentPlacement) {
    const currentIdx = this.placements.indexOf(currentPlacement);
    const total = this.placements.length;
    for (let offset = 1; offset < total; offset++) {
      const next = this.placements[(currentIdx + offset) % total];
      if (!this.completedWords.has(next.word)) {
        const clueId = `${next.direction.charAt(0)}-${next.clueNum}`;
        this._selectWord(clueId, next);
        return;
      }
    }
  }

  // ─── 힌트 ───

  _onHint() {
    const placement = this._getSelectedPlacement();
    if (!placement) return;
    if (this.completedWords.has(placement.word)) return;

    let revealed = false;
    for (let i = 0; i < placement.word.length; i++) {
      const cellKey = this._getCellKey(placement, i);
      const current = this.userAnswers[cellKey];
      if (!current || current.toUpperCase() !== placement.word[i]) {
        this.userAnswers[cellKey] = placement.word[i];
        this.hintedCells.add(cellKey);
        this.hintCount++;
        revealed = true;
        break;
      }
    }

    if (!revealed) return;

    this.hintedWords.add(placement.word);
    playHint();
    this._renderGrid();
    this._renderClues();
    this._updateProgress();

    const nextEmpty = this._findFirstEmptyCell(placement);
    if (nextEmpty) this._focusCell(nextEmpty);

  }

  // ─── 채점 ───

  _checkWord(placement) {
    if (this.completedWords.has(placement.word)) return;

    const errorKeys = [];
    let correct = true;

    for (let i = 0; i < placement.word.length; i++) {
      const cellKey = this._getCellKey(placement, i);
      const userLetter = this.userAnswers[cellKey];
      if (!userLetter || userLetter.toUpperCase() !== placement.word[i]) {
        correct = false;
        errorKeys.push(cellKey);
      }
    }

    if (correct) {
      playCorrect();
      this.completedWords.add(placement.word);
      this._renderGrid();
      this._renderClues();
      this._updateProgress();
      this._celebrateWord(placement);

      if (this.completedWords.size < this.placements.length) {
        setTimeout(() => this._jumpToNextIncomplete(placement), 300);
      }
    } else {
      playWrong();
      errorKeys.forEach(k => this.errorCells.add(k));
      this._renderGrid();
      this._renderClues();
      setTimeout(() => {
        errorKeys.forEach(k => this.errorCells.delete(k));
        this._renderGrid();
      }, 800);
    }
  }

  _onCheck() {
    // 모든 칸이 채워졌으면 전체 판정
    if (this._isAllFilled()) {
      this._checkAll();
      return;
    }

    // 아니면 현재 선택된 단어만 체크
    const placement = this._getSelectedPlacement();
    if (!placement) return;
    this._checkWord(placement);
  }

  _isAllFilled() {
    for (const p of this.placements) {
      if (this.completedWords.has(p.word)) continue;
      for (let i = 0; i < p.word.length; i++) {
        if (!this.userAnswers[this._getCellKey(p, i)]) return false;
      }
    }
    return true;
  }

  _checkAll() {
    const unchecked = this.placements.filter(p => !this.completedWords.has(p.word));
    let delay = 0;
    for (const p of unchecked) {
      setTimeout(() => {
        this._checkWord(p);
        // 마지막 단어 체크 후 전체 완료 확인
        if (this.completedWords.size === this.placements.length) {
          setTimeout(() => this._onGameComplete(), 600);
        }
      }, delay);
      delay += 250;
    }
  }

  _celebrateWord(placement) {
    const clueId = `${placement.direction.charAt(0)}-${placement.clueNum}`;
    const clueEl = document.querySelector(`[data-clue-id="${clueId}"]`);
    if (clueEl) {
      clueEl.classList.add('celebrate');
      setTimeout(() => clueEl.classList.remove('celebrate'), 700);
    }

    for (let i = 0; i < placement.word.length; i++) {
      const cellKey = this._getCellKey(placement, i);
      const [r, c] = cellKey.split('-').map(Number);
      const cellEl = document.querySelector(`[data-row="${r}"][data-col="${c}"]`);
      if (cellEl) {
        cellEl.style.animationDelay = `${i * 55}ms`;
        cellEl.classList.add('celebrate');
      }
    }
  }

  // ─── 게임 완료 — 결과 오버레이 없음, postMessage만 발신 ───

  _onGameComplete() {
    clearInterval(this.timerInterval);

    const cb = document.getElementById('checkBtn');
    if (cb) cb.disabled = true;
    const hb = document.getElementById('hintBtn');
    if (hb) hb.disabled = true;

    // 점수 산출
    const totalLetters = this.placements.reduce((sum, p) => sum + p.word.length, 0);
    const hintedLetterCount = this.hintedCells.size;
    const score = Math.round(((totalLetters - hintedLetterCount) / totalLetters) * 100);
    const stars = score >= 95 ? 3 : score >= 80 ? 2 : score >= 60 ? 1 : 0;

    // 소요시간
    const elapsed = Math.floor((Date.now() - this.startTime - this.pausedElapsed) / 1000);

    const result = {
      score,
      stars,
      correctCount: this.placements.length,
      totalCount: this.placements.length,
      timeSpent: elapsed,
      details: {
        hintCount: this.hintCount,
        hintedWords: [...this.hintedWords],
      }
    };

    console.log('[Crossword] Game complete:', result);

    // 플랫폼에 결과 전송
    window.parent.postMessage({
      type: 'GAME_COMPLETE',
      payload: result
    }, '*');
  }

  // ─── 언어 토글 ───

  _onToggleLang() {
    this.langKo = !this.langKo;
    const btn = document.getElementById('langBtn');
    if (btn) {
      btn.textContent = this.langKo ? 'English' : '한국어';
      btn.classList.toggle('active', this.langKo);
    }
    this._renderClues();
  }

  // ─── 진행도 / 타이머 ───

  _updateProgress() {
    const totalWords = this.placements.length;
    const doneWords = this.completedWords.size;

    const done = document.getElementById('progressDone');
    const total = document.getElementById('progressTotal');
    const fill = document.getElementById('progressFill');

    if (done) done.textContent = doneWords;
    if (total) total.textContent = totalWords;
    if (fill) fill.style.width = `${totalWords > 0 ? (doneWords / totalWords) * 100 : 0}%`;
  }

  _startTimer() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.startTime = Date.now();
    this.pausedElapsed = 0;
    this.timerPaused = false;

    this.timerInterval = setInterval(() => {
      if (this.timerPaused) return;
      const elapsed = Math.floor((Date.now() - this.startTime - this.pausedElapsed) / 1000);
      const minutes = Math.floor(elapsed / 60);
      const seconds = elapsed % 60;
      const timerEl = document.getElementById('timer');
      if (timerEl) {
        timerEl.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
      }
    }, 100);
  }

  _pauseTimer() {
    if (!this.timerPaused) {
      this.timerPaused = true;
      this._pauseStart = Date.now();
    }
  }

  _resumeTimer() {
    if (this.timerPaused) {
      this.pausedElapsed += Date.now() - this._pauseStart;
      this.timerPaused = false;
    }
  }
}

// ─── 초기화 ───

document.addEventListener('DOMContentLoaded', () => {
  const game = new CrosswordGame();
  window.game = game;

  // GAME_READY 발신 — 플랫폼에 준비 완료 알림
  const readyInterval = setInterval(() => {
    window.parent.postMessage({ type: 'GAME_READY' }, '*');
  }, 200);

  window.addEventListener('message', (e) => {
    if (e.data?.type === 'START_GAME') clearInterval(readyInterval);
  });

  // 5초 후 자동 중단 (독립 실행 시)
  setTimeout(() => clearInterval(readyInterval), 5000);

  // 폴백: postMessage가 안 오면 URL 파라미터 + 로컬 JSON으로 초기화
  setTimeout(() => {
    if (!game._platformReady && !game.stage) {
      const params = new URLSearchParams(window.location.search);
      const stageId = params.get('stage') || 'L1-U01-S1';
      game.init(stageId);
    }
  }, 500);
});
