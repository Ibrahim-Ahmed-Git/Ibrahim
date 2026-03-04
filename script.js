const PIECE_SYMBOLS = {
  wp: "♙", wr: "♖", wn: "♘", wb: "♗", wq: "♕", wk: "♔",
  bp: "♟", br: "♜", bn: "♞", bb: "♝", bq: "♛", bk: "♚",
};

const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const turnEl = document.getElementById("turn-indicator");
const moveListEl = document.getElementById("move-list");
const soundCheckbox = document.getElementById("sound-enabled");

let state = createInitialState();
let selected = null;
let legalTargets = [];
let flipped = false;

function createInitialState() {
  return {
    board: [
      ["br", "bn", "bb", "bq", "bk", "bb", "bn", "br"],
      ["bp", "bp", "bp", "bp", "bp", "bp", "bp", "bp"],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      ["wp", "wp", "wp", "wp", "wp", "wp", "wp", "wp"],
      ["wr", "wn", "wb", "wq", "wk", "wb", "wn", "wr"],
    ],
    turn: "w",
    castling: { wk: true, wq: true, bk: true, bq: true },
    enPassant: null,
    halfmove: 0,
    fullmove: 1,
    moveHistory: [],
    positions: [],
    gameOver: false,
  };
}

function drawBoard() {
  boardEl.innerHTML = "";
  const coords = [...Array(8).keys()];
  const rows = flipped ? coords : [...coords].reverse();
  const cols = flipped ? [...coords].reverse() : coords;

  for (const rView of rows) {
    for (const cView of cols) {
      const r = 7 - rView;
      const c = cView;
      const btn = document.createElement("button");
      btn.className = `square ${(rView + cView) % 2 === 0 ? "light" : "dark"}`;
      btn.dataset.r = String(r);
      btn.dataset.c = String(c);
      const piece = state.board[r][c];
      if (piece) btn.textContent = PIECE_SYMBOLS[piece];

      if (selected && selected.r === r && selected.c === c) btn.classList.add("selected");
      const target = legalTargets.find((m) => m.to.r === r && m.to.c === c);
      if (target) btn.classList.add(target.captured ? "capture" : "move");

      const kingPos = findKing(state.board, state.turn);
      if (kingPos && kingPos.r === r && kingPos.c === c && isInCheck(state.board, state.turn)) {
        btn.classList.add("in-check");
      }
      boardEl.appendChild(btn);
    }
  }

  statusEl.textContent = getStatusText();
  turnEl.textContent = `Turn: ${state.turn === "w" ? "White" : "Black"}`;
  renderMoveList();
}

function getStatusText() {
  if (!state.gameOver) {
    if (isInCheck(state.board, state.turn)) return `${state.turn === "w" ? "White" : "Black"} is in check`;
    return `${state.turn === "w" ? "White" : "Black"} to move`;
  }
  const moves = getAllLegalMoves(state.board, state.turn);
  if (moves.length === 0 && isInCheck(state.board, state.turn)) {
    return `Checkmate! ${state.turn === "w" ? "Black" : "White"} wins.`;
  }
  return "Draw.";
}

function renderMoveList() {
  moveListEl.innerHTML = "";
  state.moveHistory.forEach((entry, i) => {
    const li = document.createElement("li");
    li.textContent = `${Math.floor(i / 2) + 1}${i % 2 === 0 ? "." : "..."} ${entry.notation}`;
    moveListEl.appendChild(li);
  });
}

boardEl.addEventListener("click", (e) => {
  if (state.gameOver) return;
  const square = e.target.closest(".square");
  if (!square) return;
  const r = Number(square.dataset.r);
  const c = Number(square.dataset.c);
  const piece = state.board[r][c];

  if (selected) {
    const chosen = legalTargets.find((m) => m.to.r === r && m.to.c === c);
    if (chosen) {
      makeMove(chosen);
      selected = null;
      legalTargets = [];
      drawBoard();
      return;
    }
  }

  if (piece && piece[0] === state.turn) {
    selected = { r, c };
    legalTargets = getAllLegalMoves(state.board, state.turn).filter((m) => m.from.r === r && m.from.c === c);
  } else {
    selected = null;
    legalTargets = [];
  }
  drawBoard();
});

document.getElementById("new-game").addEventListener("click", () => {
  state = createInitialState();
  selected = null;
  legalTargets = [];
  playTone("start");
  drawBoard();
});

document.getElementById("flip-board").addEventListener("click", () => {
  flipped = !flipped;
  drawBoard();
});

document.getElementById("undo-move").addEventListener("click", () => {
  if (state.moveHistory.length === 0) return;
  const snap = state.positions.pop();
  if (!snap) return;
  Object.assign(state, JSON.parse(snap));
  selected = null;
  legalTargets = [];
  playTone("undo");
  drawBoard();
});

function makeMove(move) {
  state.positions.push(JSON.stringify(structuredClone(state)));
  const piece = state.board[move.from.r][move.from.c];
  const target = state.board[move.to.r][move.to.c];
  state.board[move.from.r][move.from.c] = null;

  if (move.enPassantCapture) state.board[move.enPassantCapture.r][move.enPassantCapture.c] = null;
  if (move.castle) {
    const rookFrom = move.castle === "k" ? 7 : 0;
    const rookTo = move.castle === "k" ? 5 : 3;
    state.board[move.to.r][rookTo] = state.board[move.to.r][rookFrom];
    state.board[move.to.r][rookFrom] = null;
  }

  if (move.promotion) {
    showPromotionDialog(piece[0]).then((promoteTo) => {
      state.board[move.to.r][move.to.c] = `${piece[0]}${promoteTo}`;
      finalizeMove(move, piece, target, `${algebra(move.from)}${algebra(move.to)}=${promoteTo.toUpperCase()}`);
    });
    return;
  }

  state.board[move.to.r][move.to.c] = piece;
  finalizeMove(move, piece, target, `${algebra(move.from)}${algebra(move.to)}`);
}

function finalizeMove(move, piece, target, notation) {
  updateCastlingRights(piece, move.from);
  if (target) updateCastlingRights(target, move.to, true);

  state.enPassant = null;
  if (piece[1] === "p" && Math.abs(move.to.r - move.from.r) === 2) {
    state.enPassant = { r: (move.to.r + move.from.r) / 2, c: move.from.c };
  }

  state.halfmove = piece[1] === "p" || target || move.enPassantCapture ? 0 : state.halfmove + 1;
  if (state.turn === "b") state.fullmove += 1;

  state.turn = state.turn === "w" ? "b" : "w";
  const nextMoves = getAllLegalMoves(state.board, state.turn);
  state.gameOver = nextMoves.length === 0 || state.halfmove >= 100;

  let suffix = "";
  if (nextMoves.length === 0) suffix = isInCheck(state.board, state.turn) ? "#" : "=";
  else if (isInCheck(state.board, state.turn)) suffix = "+";

  state.moveHistory.push({ notation: notation + suffix });
  playTone(nextMoves.length === 0 ? "gameover" : target || move.enPassantCapture ? "capture" : "move");
  drawBoard();
}

function updateCastlingRights(piece, square, captured = false) {
  const [color, type] = piece;
  const isWhite = color === "w";
  if (type === "k") {
    state.castling[`${color}k`] = false;
    state.castling[`${color}q`] = false;
  }
  if (type === "r") {
    if ((isWhite && square.r === 7 && square.c === 7) || (!isWhite && square.r === 0 && square.c === 7)) {
      state.castling[`${color}k`] = false;
    }
    if ((isWhite && square.r === 7 && square.c === 0) || (!isWhite && square.r === 0 && square.c === 0)) {
      state.castling[`${color}q`] = false;
    }
  }
  if (captured && type === "r") {
    // capture already handles by color/type of target piece
  }
}

function getAllLegalMoves(board, color) {
  const pseudo = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece[0] !== color) continue;
      pseudo.push(...getPseudoMoves(board, { r, c }, piece));
    }
  }
  return pseudo.filter((move) => {
    const test = applyMove(board, move);
    return !isInCheck(test, color);
  });
}

function getPseudoMoves(board, from, piece) {
  const color = piece[0];
  const type = piece[1];
  const dir = color === "w" ? -1 : 1;
  const moves = [];

  const push = (r, c, opt = {}) => {
    if (r < 0 || r > 7 || c < 0 || c > 7) return;
    const target = board[r][c];
    if (target && target[0] === color) return;
    moves.push({ from, to: { r, c }, captured: target, ...opt });
  };

  if (type === "p") {
    const one = from.r + dir;
    if (inBounds(one, from.c) && !board[one][from.c]) {
      const promo = one === 0 || one === 7;
      push(one, from.c, promo ? { promotion: true } : {});
      const startRank = color === "w" ? 6 : 1;
      const two = from.r + dir * 2;
      if (from.r === startRank && !board[two][from.c]) push(two, from.c);
    }
    for (const dc of [-1, 1]) {
      const tr = from.r + dir;
      const tc = from.c + dc;
      if (!inBounds(tr, tc)) continue;
      const target = board[tr][tc];
      if (target && target[0] !== color) {
        const promo = tr === 0 || tr === 7;
        push(tr, tc, promo ? { promotion: true } : {});
      }
      if (state.enPassant && state.enPassant.r === tr && state.enPassant.c === tc) {
        moves.push({ from, to: { r: tr, c: tc }, enPassantCapture: { r: from.r, c: tc }, captured: `${color === "w" ? "b" : "w"}p` });
      }
    }
  }

  if (type === "n") {
    [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]].forEach(([dr, dc]) => push(from.r + dr, from.c + dc));
  }

  if (type === "b" || type === "r" || type === "q") {
    const dirs = [];
    if (type !== "b") dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
    if (type !== "r") dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
    for (const [dr, dc] of dirs) {
      let r = from.r + dr;
      let c = from.c + dc;
      while (inBounds(r, c)) {
        const target = board[r][c];
        if (!target) moves.push({ from, to: { r, c } });
        else {
          if (target[0] !== color) moves.push({ from, to: { r, c }, captured: target });
          break;
        }
        r += dr;
        c += dc;
      }
    }
  }

  if (type === "k") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr || dc) push(from.r + dr, from.c + dc);
      }
    }
    const homeR = color === "w" ? 7 : 0;
    if (from.r === homeR && from.c === 4 && !isInCheck(board, color)) {
      if (state.castling[`${color}k`] && !board[homeR][5] && !board[homeR][6]) {
        if (!isSquareAttacked(board, { r: homeR, c: 5 }, opposite(color)) && !isSquareAttacked(board, { r: homeR, c: 6 }, opposite(color))) {
          moves.push({ from, to: { r: homeR, c: 6 }, castle: "k" });
        }
      }
      if (state.castling[`${color}q`] && !board[homeR][1] && !board[homeR][2] && !board[homeR][3]) {
        if (!isSquareAttacked(board, { r: homeR, c: 3 }, opposite(color)) && !isSquareAttacked(board, { r: homeR, c: 2 }, opposite(color))) {
          moves.push({ from, to: { r: homeR, c: 2 }, castle: "q" });
        }
      }
    }
  }

  return moves;
}

function applyMove(board, move) {
  const clone = board.map((row) => [...row]);
  const piece = clone[move.from.r][move.from.c];
  clone[move.from.r][move.from.c] = null;
  if (move.enPassantCapture) clone[move.enPassantCapture.r][move.enPassantCapture.c] = null;
  clone[move.to.r][move.to.c] = move.promotion ? `${piece[0]}q` : piece;
  if (move.castle) {
    const rookFrom = move.castle === "k" ? 7 : 0;
    const rookTo = move.castle === "k" ? 5 : 3;
    clone[move.to.r][rookTo] = clone[move.to.r][rookFrom];
    clone[move.to.r][rookFrom] = null;
  }
  return clone;
}

function findKing(board, color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] === `${color}k`) return { r, c };
    }
  }
  return null;
}

function isInCheck(board, color) {
  const king = findKing(board, color);
  if (!king) return false;
  return isSquareAttacked(board, king, opposite(color));
}

function isSquareAttacked(board, square, byColor) {
  const dir = byColor === "w" ? -1 : 1;
  for (const dc of [-1, 1]) {
    const r = square.r - dir;
    const c = square.c + dc;
    if (inBounds(r, c) && board[r][c] === `${byColor}p`) return true;
  }

  const knightSteps = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  for (const [dr, dc] of knightSteps) {
    const r = square.r + dr;
    const c = square.c + dc;
    if (inBounds(r, c) && board[r][c] === `${byColor}n`) return true;
  }

  const rays = [
    [1, 0, ["r", "q"]], [-1, 0, ["r", "q"]], [0, 1, ["r", "q"]], [0, -1, ["r", "q"]],
    [1, 1, ["b", "q"]], [1, -1, ["b", "q"]], [-1, 1, ["b", "q"]], [-1, -1, ["b", "q"]],
  ];

  for (const [dr, dc, types] of rays) {
    let r = square.r + dr;
    let c = square.c + dc;
    let dist = 1;
    while (inBounds(r, c)) {
      const piece = board[r][c];
      if (piece) {
        if (piece[0] === byColor && (types.includes(piece[1]) || (piece[1] === "k" && dist === 1))) return true;
        break;
      }
      r += dr;
      c += dc;
      dist += 1;
    }
  }
  return false;
}

function showPromotionDialog(color) {
  return new Promise((resolve) => {
    const tpl = document.getElementById("promotion-template");
    const node = tpl.content.firstElementChild.cloneNode(true);
    const holder = node.querySelector(".promotion-options");
    ["q", "r", "b", "n"].forEach((type) => {
      const btn = document.createElement("button");
      btn.className = "promo-btn";
      btn.textContent = PIECE_SYMBOLS[`${color}${type}`];
      btn.addEventListener("click", () => {
        node.remove();
        resolve(type);
      });
      holder.appendChild(btn);
    });
    document.body.appendChild(node);
  });
}

function playTone(kind) {
  if (!soundCheckbox.checked) return;
  const context = playTone.ctx || (playTone.ctx = new (window.AudioContext || window.webkitAudioContext)());
  const now = context.currentTime;
  const sequence = {
    move: [440, 550],
    capture: [320, 220],
    gameover: [220, 170, 130],
    start: [392, 523, 659],
    undo: [500, 440],
  }[kind] || [440];

  sequence.forEach((freq, i) => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + i * 0.09);
    gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.09 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.08);
    osc.connect(gain).connect(context.destination);
    osc.start(now + i * 0.09);
    osc.stop(now + i * 0.09 + 0.09);
  });
}

function algebra({ r, c }) {
  return `${files[c]}${8 - r}`;
}

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function opposite(color) {
  return color === "w" ? "b" : "w";
}

drawBoard();
