/**
 * 크로스워드 자동 배치 엔진 (v2)
 * - 후보 점수 시스템으로 최적 배치 선택
 * - 인접 셀 충돌 체크 (before/after/parallel)
 * - 통합 클루 번호 (같은 칸 = 같은 번호)
 * - 배치 실패 시 셔플 재시도 (최대 5회)
 */

class CrosswordGenerator {
  constructor(words) {
    this.words = words.map(w => w.toUpperCase());
    this.placements = [];
    this.grid = null;
    this.gridWidth = 0;
    this.gridHeight = 0;
  }

  /**
   * 크로스워드 생성 (최대 5회 재시도)
   * @returns {boolean}
   */
  generate() {
    if (this.words.length === 0) return false;

    let bestPlacements = null;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < 10; attempt++) {
      const wordOrder = attempt === 0
        ? [...this.words]
        : this._shuffle([...this.words]);

      const placements = this._tryGenerate(wordOrder);

      // 점수: 배치 수 우선, 같으면 그리드 면적이 작을수록 좋음
      const area = this._calcArea(placements);
      const score = placements.length * 10000 - area;

      if (score > bestScore) {
        bestScore = score;
        bestPlacements = placements;
      }
    }

    this.placements = bestPlacements || [];
    this._buildGrid();
    return this.placements.length > 0;
  }

  /**
   * 주어진 단어 순서로 배치 시도
   */
  _tryGenerate(wordOrder) {
    const placements = [];

    // 첫 단어: 가로 중앙 배치
    placements.push({
      word: wordOrder[0],
      row: 0,
      col: 0,
      direction: 'ACROSS',
    });

    for (let i = 1; i < wordOrder.length; i++) {
      const word = wordOrder[i];
      const candidates = this._findCandidates(word, placements);

      if (candidates.length > 0) {
        // 점수 기반 최적 후보 선택
        candidates.sort((a, b) => b.score - a.score);
        placements.push({
          word: candidates[0].word,
          row: candidates[0].row,
          col: candidates[0].col,
          direction: candidates[0].direction,
        });
      }
    }

    return placements;
  }

  /**
   * 단어의 가능한 배치 후보를 점수 포함하여 반환
   */
  _findCandidates(word, placements) {
    const candidates = [];

    for (const placed of placements) {
      const direction = placed.direction === 'ACROSS' ? 'DOWN' : 'ACROSS';

      for (let i = 0; i < word.length; i++) {
        for (let j = 0; j < placed.word.length; j++) {
          if (word[i] !== placed.word[j]) continue;

          let row, col;
          if (direction === 'DOWN') {
            row = placed.row - i;
            col = placed.col + j;
          } else {
            row = placed.row + j;
            col = placed.col - i;
          }

          if (!this._isValidPlacement(word, row, col, direction, placements)) continue;

          // 교차점 수 계산
          const intersections = this._countIntersections(word, row, col, direction, placements);

          // 그리드 크기 증가 계산
          const sizeIncrease = this._calcSizeIncrease(word, row, col, direction, placements);

          // 중심 거리 계산
          const centerDist = this._calcCenterDistance(row, col, word.length, direction, placements);

          // 점수 = 교차점×15 + 중심근접×5 - 크기증가×8
          const score = intersections * 15 + (20 - centerDist) * 5 - sizeIncrease * 8;

          candidates.push({ word, row, col, direction, score });
        }
      }
    }

    return candidates;
  }

  /**
   * 배치 유효성 검사 (인접 충돌 포함)
   */
  _isValidPlacement(word, row, col, direction, placements) {
    // 이미 배치된 모든 칸을 맵으로 구성
    const occupiedMap = new Map();
    for (const p of placements) {
      const positions = this._getPositionsOf(p);
      for (const pos of positions) {
        occupiedMap.set(`${pos.r},${pos.c}`, { letter: pos.letter, direction: p.direction });
      }
    }

    const newPositions = [];
    for (let i = 0; i < word.length; i++) {
      const r = direction === 'ACROSS' ? row : row + i;
      const c = direction === 'ACROSS' ? col + i : col;
      newPositions.push({ r, c, letter: word[i], idx: i });
    }

    for (const pos of newPositions) {
      const key = `${pos.r},${pos.c}`;
      const occupied = occupiedMap.get(key);

      if (occupied) {
        // 같은 칸에 다른 글자 → 충돌
        if (occupied.letter !== pos.letter) return false;
        // 같은 방향 단어와 겹침 → 충돌
        if (occupied.direction === direction) return false;
        // 교차점 (다른 방향, 같은 글자) → OK
        continue;
      }

      // 빈 칸: 인접 충돌 체크 (교차점이 아닌 칸에서 평행 방향 인접 금지)
      if (direction === 'ACROSS') {
        // 위/아래 칸에 글자가 있으면 안 됨 (교차점 제외)
        if (occupiedMap.has(`${pos.r - 1},${pos.c}`)) return false;
        if (occupiedMap.has(`${pos.r + 1},${pos.c}`)) return false;
      } else {
        // 좌/우 칸에 글자가 있으면 안 됨 (교차점 제외)
        if (occupiedMap.has(`${pos.r},${pos.c - 1}`)) return false;
        if (occupiedMap.has(`${pos.r},${pos.c + 1}`)) return false;
      }
    }

    // 단어 시작 직전 칸 체크
    const beforeR = direction === 'ACROSS' ? row : row - 1;
    const beforeC = direction === 'ACROSS' ? col - 1 : col;
    if (occupiedMap.has(`${beforeR},${beforeC}`)) return false;

    // 단어 끝 직후 칸 체크
    const afterR = direction === 'ACROSS' ? row : row + word.length;
    const afterC = direction === 'ACROSS' ? col + word.length : col;
    if (occupiedMap.has(`${afterR},${afterC}`)) return false;

    return true;
  }

  /**
   * 교차점 수 계산
   */
  _countIntersections(word, row, col, direction, placements) {
    const occupiedMap = new Map();
    for (const p of placements) {
      for (const pos of this._getPositionsOf(p)) {
        occupiedMap.set(`${pos.r},${pos.c}`, pos.letter);
      }
    }

    let count = 0;
    for (let i = 0; i < word.length; i++) {
      const r = direction === 'ACROSS' ? row : row + i;
      const c = direction === 'ACROSS' ? col + i : col;
      if (occupiedMap.get(`${r},${c}`) === word[i]) count++;
    }
    return count;
  }

  /**
   * 그리드 크기 증가량 계산
   */
  _calcSizeIncrease(word, row, col, direction, placements) {
    let minR = 0, maxR = 0, minC = 0, maxC = 0;
    for (const p of placements) {
      minR = Math.min(minR, p.row);
      maxR = Math.max(maxR, p.direction === 'DOWN' ? p.row + p.word.length - 1 : p.row);
      minC = Math.min(minC, p.col);
      maxC = Math.max(maxC, p.direction === 'ACROSS' ? p.col + p.word.length - 1 : p.col);
    }
    const oldArea = (maxR - minR + 1) * (maxC - minC + 1);

    const newMinR = Math.min(minR, row);
    const newMaxR = Math.max(maxR, direction === 'DOWN' ? row + word.length - 1 : row);
    const newMinC = Math.min(minC, col);
    const newMaxC = Math.max(maxC, direction === 'ACROSS' ? col + word.length - 1 : col);
    const newArea = (newMaxR - newMinR + 1) * (newMaxC - newMinC + 1);

    return newArea - oldArea;
  }

  /**
   * 중심까지 거리 계산
   */
  _calcCenterDistance(row, col, wordLen, direction, placements) {
    let sumR = 0, sumC = 0, count = 0;
    for (const p of placements) {
      const positions = this._getPositionsOf(p);
      for (const pos of positions) {
        sumR += pos.r;
        sumC += pos.c;
        count++;
      }
    }
    if (count === 0) return 0;

    const centerR = sumR / count;
    const centerC = sumC / count;

    const midR = direction === 'DOWN' ? row + wordLen / 2 : row;
    const midC = direction === 'ACROSS' ? col + wordLen / 2 : col;

    return Math.abs(midR - centerR) + Math.abs(midC - centerC);
  }

  /**
   * 배치의 모든 칸 위치 반환
   */
  _getPositionsOf(placement) {
    const { word, row, col, direction } = placement;
    const positions = [];
    for (let i = 0; i < word.length; i++) {
      positions.push({
        r: direction === 'ACROSS' ? row : row + i,
        c: direction === 'ACROSS' ? col + i : col,
        letter: word[i],
      });
    }
    return positions;
  }

  /**
   * 배치 결과로 그리드 생성
   */
  _buildGrid() {
    if (this.placements.length === 0) {
      this.grid = [];
      this.gridWidth = 0;
      this.gridHeight = 0;
      return;
    }

    let minRow = Infinity, maxRow = -Infinity, minCol = Infinity, maxCol = -Infinity;

    for (const p of this.placements) {
      minRow = Math.min(minRow, p.row);
      maxRow = Math.max(maxRow, p.direction === 'DOWN' ? p.row + p.word.length - 1 : p.row);
      minCol = Math.min(minCol, p.col);
      maxCol = Math.max(maxCol, p.direction === 'ACROSS' ? p.col + p.word.length - 1 : p.col);
    }

    this.gridHeight = maxRow - minRow + 1;
    this.gridWidth = maxCol - minCol + 1;

    const offsetRow = -minRow;
    const offsetCol = -minCol;

    this.grid = Array(this.gridHeight)
      .fill(null)
      .map(() => Array(this.gridWidth).fill(null));

    for (const p of this.placements) {
      const r = p.row + offsetRow;
      const c = p.col + offsetCol;

      for (let i = 0; i < p.word.length; i++) {
        if (p.direction === 'ACROSS') {
          this.grid[r][c + i] = p.word[i];
        } else {
          this.grid[r + i][c] = p.word[i];
        }
      }
    }

    // 좌표 정규화
    this.placements = this.placements.map(p => ({
      ...p,
      row: p.row + offsetRow,
      col: p.col + offsetCol,
    }));
  }

  /**
   * 통합 클루 번호 할당
   * - 모든 단어 시작점을 (row, col) 기준 정렬
   * - 같은 (row, col)이면 같은 번호
   */
  getPlacements() {
    // 시작 칸 기준 정렬: row 오름차순 → col 오름차순
    const sorted = [...this.placements].sort((a, b) => {
      if (a.row !== b.row) return a.row - b.row;
      return a.col - b.col;
    });

    // 통합 번호 할당
    let currentNum = 0;
    let lastKey = '';

    for (const p of sorted) {
      const key = `${p.row}-${p.col}`;
      if (key !== lastKey) {
        currentNum++;
        lastKey = key;
      }
      p.clueNum = currentNum;
    }

    return sorted;
  }

  getGrid() {
    return this.grid;
  }

  getGridSize() {
    return { width: this.gridWidth, height: this.gridHeight };
  }

  /**
   * 배치들의 그리드 면적 계산
   */
  _calcArea(placements) {
    if (placements.length === 0) return 0;
    let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
    for (const p of placements) {
      minR = Math.min(minR, p.row);
      maxR = Math.max(maxR, p.direction === 'DOWN' ? p.row + p.word.length - 1 : p.row);
      minC = Math.min(minC, p.col);
      maxC = Math.max(maxC, p.direction === 'ACROSS' ? p.col + p.word.length - 1 : p.col);
    }
    return (maxR - minR + 1) * (maxC - minC + 1);
  }

  /**
   * Fisher-Yates 셔플
   */
  _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CrosswordGenerator;
}
