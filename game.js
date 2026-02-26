(() => {
  "use strict";

  const VERSION = "v1.0.0";
  console.log(`[DoodlePocket] ${VERSION}`);

  const STORAGE_KEYS = {
    best: "dj_best_score",
    hasPlayed: "dj_has_played",
    muted: "dj_muted",
    controlPref: "dj_control_pref"
  };

  const CONFIG = {
    gravity: 2400,
    jumpVelocity: -1020,
    maxFall: 1750,
    moveSpeed: 360,
    playerWidth: 34,
    playerHeight: 40,
    platformWidth: 78,
    platformHeight: 14,
    cameraRatio: 0.4,
    scoreScale: 0.12,
    bufferTop: 260,
    bufferBottom: 280
  };

  const canvas = document.getElementById("gameCanvas");
  if (!canvas) {
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }

  const ui = {
    scoreLabel: document.getElementById("scoreLabel"),
    bestLabel: document.getElementById("bestLabel"),
    pauseBtn: document.getElementById("pauseBtn"),
    hint: document.getElementById("hint"),
    touchControls: document.getElementById("touchControls"),
    leftControl: document.getElementById("leftControl"),
    rightControl: document.getElementById("rightControl"),
    startOverlay: document.getElementById("startOverlay"),
    playBtn: document.getElementById("playBtn"),
    startInstructions: document.getElementById("startInstructions"),
    startSoundBtn: document.getElementById("startSoundBtn"),
    startControlsBtn: document.getElementById("startControlsBtn"),
    pauseOverlay: document.getElementById("pauseOverlay"),
    resumeBtn: document.getElementById("resumeBtn"),
    pauseSoundBtn: document.getElementById("pauseSoundBtn"),
    pauseControlsBtn: document.getElementById("pauseControlsBtn"),
    pauseRestartBtn: document.getElementById("pauseRestartBtn"),
    gameOverOverlay: document.getElementById("gameOverOverlay"),
    finalScore: document.getElementById("finalScore"),
    bestScore: document.getElementById("bestScore"),
    restartBtn: document.getElementById("restartBtn")
  };

  const player = {
    x: 0,
    y: 0,
    w: CONFIG.playerWidth,
    h: CONFIG.playerHeight,
    vx: 0,
    vy: 0
  };

  const state = {
    mode: "start",
    score: 0,
    scrollDistance: 0,
    best: Math.max(0, Math.floor(readNumber(STORAGE_KEYS.best, 0))),
    muted: readBool(STORAGE_KEYS.muted, true),
    hasPlayed: readBool(STORAGE_KEYS.hasPlayed, false),
    controlPref: readText(STORAGE_KEYS.controlPref, "auto"),
    controlMode: "touch",
    tiltSupported: typeof window.DeviceOrientationEvent !== "undefined",
    tiltEnabled: false,
    tiltGamma: 0,
    orientationAttached: false
  };

  if (state.controlPref !== "touch" && state.controlPref !== "auto") {
    state.controlPref = "auto";
  }

  const touchState = {
    left: false,
    right: false,
    keyboardLeft: false,
    keyboardRight: false
  };

  const audio = {
    context: null,

    ensureContext() {
      if (state.muted) {
        return null;
      }
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) {
        return null;
      }
      if (!this.context) {
        this.context = new AudioContextCtor();
      }
      if (this.context.state === "suspended") {
        this.context.resume().catch(() => {});
      }
      return this.context;
    },

    beep(freq, duration, type, peak) {
      const context = this.ensureContext();
      if (!context) {
        return;
      }
      const osc = context.createOscillator();
      const gain = context.createGain();
      const now = context.currentTime;

      osc.type = type;
      osc.frequency.value = freq;

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(context.destination);

      osc.start(now);
      osc.stop(now + duration + 0.03);
    },

    jump() {
      this.beep(620, 0.07, "triangle", 0.045);
    },

    over() {
      this.beep(260, 0.16, "sawtooth", 0.05);
      window.setTimeout(() => {
        this.beep(180, 0.2, "sine", 0.04);
      }, 105);
    }
  };

  let worldWidth = 0;
  let worldHeight = 0;
  let platforms = [];
  let hintUntil = 0;
  let lastFrameTime = 0;
  let isStarting = false;
  let showFirstRunHint = !state.hasPlayed;
  let hudScoreCache = -1;
  let hudBestCache = -1;

  const orientationNeedsPermission =
    state.tiltSupported &&
    typeof window.DeviceOrientationEvent.requestPermission === "function";

  if (state.tiltSupported && !orientationNeedsPermission) {
    attachOrientationListener();
    state.tiltEnabled = true;
  }

  document.addEventListener(
    "touchmove",
    (event) => {
      event.preventDefault();
    },
    { passive: false }
  );

  document.addEventListener(
    "gesturestart",
    (event) => {
      event.preventDefault();
    },
    { passive: false }
  );

  bindInput();
  updateSoundButtons();
  updateControlMode();
  ui.startInstructions.classList.toggle("hidden", state.hasPlayed);
  setMode("start");
  resizeCanvas();
  render(0);
  requestAnimationFrame(frame);

  function bindInput() {
    ui.playBtn.addEventListener("click", () => {
      startGame();
    });

    ui.pauseBtn.addEventListener("click", () => {
      if (state.mode === "running") {
        setMode("paused");
      }
    });

    ui.resumeBtn.addEventListener("click", () => {
      if (state.mode === "paused") {
        setMode("running");
      }
    });

    ui.pauseRestartBtn.addEventListener("click", () => {
      startGame();
    });

    ui.restartBtn.addEventListener("click", () => {
      startGame();
    });

    ui.startSoundBtn.addEventListener("click", () => {
      setMuted(!state.muted);
    });

    ui.pauseSoundBtn.addEventListener("click", () => {
      setMuted(!state.muted);
    });

    ui.startControlsBtn.addEventListener("click", async () => {
      await toggleControlPreference();
    });

    ui.pauseControlsBtn.addEventListener("click", async () => {
      await toggleControlPreference();
    });

    bindHoldButton(ui.leftControl, "left");
    bindHoldButton(ui.rightControl, "right");

    window.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
        touchState.keyboardLeft = true;
      }
      if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
        touchState.keyboardRight = true;
      }
      if (event.key === " ") {
        event.preventDefault();
        if (state.mode === "running") {
          setMode("paused");
        } else if (state.mode === "paused") {
          setMode("running");
        }
      }
    });

    window.addEventListener("keyup", (event) => {
      if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
        touchState.keyboardLeft = false;
      }
      if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
        touchState.keyboardRight = false;
      }
    });

    window.addEventListener("resize", () => {
      resizeCanvas();
    });

    window.addEventListener("orientationchange", () => {
      window.setTimeout(resizeCanvas, 120);
    });
  }

  function bindHoldButton(button, key) {
    button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });

    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      touchState[key] = true;
      button.classList.add("active");
    });

    const release = (event) => {
      if (event) {
        event.preventDefault();
      }
      touchState[key] = false;
      button.classList.remove("active");
    };

    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("pointerleave", (event) => {
      if (event.buttons === 0) {
        release(event);
      }
    });
  }

  async function startGame() {
    if (isStarting) {
      return;
    }
    isStarting = true;

    if (state.controlPref === "auto") {
      await tryEnableTiltFromGesture();
      updateControlMode();
    }

    if (!state.muted) {
      audio.ensureContext();
    }

    resetGameWorld();

    if (showFirstRunHint) {
      hintUntil = performance.now() + 3400;
      showFirstRunHint = false;
    } else {
      hintUntil = 0;
    }

    if (!state.hasPlayed) {
      state.hasPlayed = true;
      writeBool(STORAGE_KEYS.hasPlayed, true);
      ui.startInstructions.classList.add("hidden");
    }

    setMode("running");
    isStarting = false;
  }

  function resetGameWorld() {
    platforms = [];
    state.score = 0;
    state.scrollDistance = 0;

    const floorY = worldHeight - 80;
    player.w = CONFIG.playerWidth;
    player.h = CONFIG.playerHeight;
    player.x = worldWidth * 0.5 - player.w * 0.5;
    player.y = floorY - player.h - 2;
    player.vx = 0;
    player.vy = CONFIG.jumpVelocity;

    const starterWidth = CONFIG.platformWidth + 22;
    platforms.push({
      x: clamp(player.x - 10, 8, worldWidth - starterWidth - 8),
      y: floorY,
      w: starterWidth,
      h: CONFIG.platformHeight,
      moving: false,
      vx: 0
    });

    let y = floorY - spacingForDifficulty();
    while (y > -CONFIG.bufferTop) {
      platforms.push(makePlatform(y));
      y -= spacingForDifficulty();
    }

    ensurePlatformCoverage();
    updateHud(true);
  }

  function makePlatform(y) {
    const difficulty = difficultyFactor();
    const width = clamp(
      CONFIG.platformWidth + rand(-10, 14),
      58,
      108
    );
    const movingChance = 0.08 + difficulty * 0.3;
    const moving = Math.random() < movingChance;
    const speed = (58 + difficulty * 120) * (Math.random() < 0.5 ? -1 : 1);

    return {
      x: rand(8, Math.max(9, worldWidth - width - 8)),
      y,
      w: width,
      h: CONFIG.platformHeight,
      moving,
      vx: moving ? speed : 0
    };
  }

  function spacingForDifficulty() {
    const difficulty = difficultyFactor();
    const min = 64 + difficulty * 42;
    const max = 96 + difficulty * 76;
    return rand(min, max);
  }

  function difficultyFactor() {
    return clamp(state.score / 1500, 0, 1);
  }

  function ensurePlatformCoverage() {
    if (!platforms.length) {
      return;
    }

    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < platforms.length; i += 1) {
      minY = Math.min(minY, platforms[i].y);
      maxY = Math.max(maxY, platforms[i].y);
    }

    while (minY > -CONFIG.bufferTop) {
      const y = minY - spacingForDifficulty();
      platforms.push(makePlatform(y));
      minY = y;
    }

    while (maxY < worldHeight + CONFIG.bufferBottom) {
      const y = maxY + spacingForDifficulty();
      const p = makePlatform(y);
      p.moving = false;
      p.vx = 0;
      platforms.push(p);
      maxY = y;
    }
  }

  function update(dt) {
    if (state.mode !== "running") {
      return;
    }

    updateMovingPlatforms(dt);

    const dir = horizontalInput();
    player.vx = dir * CONFIG.moveSpeed;
    player.x += player.vx * dt;

    if (player.x > worldWidth) {
      player.x = -player.w;
    } else if (player.x + player.w < 0) {
      player.x = worldWidth;
    }

    const previousY = player.y;
    player.vy = Math.min(player.vy + CONFIG.gravity * dt, CONFIG.maxFall);
    player.y += player.vy * dt;

    if (player.vy > 0) {
      resolvePlatformCollision(previousY);
    }

    const cameraLine = worldHeight * CONFIG.cameraRatio;
    if (player.y < cameraLine) {
      const shift = cameraLine - player.y;
      player.y = cameraLine;

      for (let i = 0; i < platforms.length; i += 1) {
        platforms[i].y += shift;
      }

      state.scrollDistance += shift;
      state.score = Math.max(0, Math.floor(state.scrollDistance * CONFIG.scoreScale));
    }

    platforms = platforms.filter((p) => p.y < worldHeight + CONFIG.bufferBottom);
    ensurePlatformCoverage();

    if (player.y > worldHeight + 90) {
      onGameOver();
      return;
    }

    updateHud(false);
  }

  function updateMovingPlatforms(dt) {
    for (let i = 0; i < platforms.length; i += 1) {
      const p = platforms[i];
      if (!p.moving) {
        continue;
      }

      p.x += p.vx * dt;

      if (p.x <= 6) {
        p.x = 6;
        p.vx = Math.abs(p.vx);
      } else if (p.x + p.w >= worldWidth - 6) {
        p.x = worldWidth - p.w - 6;
        p.vx = -Math.abs(p.vx);
      }
    }
  }

  function resolvePlatformCollision(previousY) {
    const previousBottom = previousY + player.h;
    const currentBottom = player.y + player.h;

    for (let i = 0; i < platforms.length; i += 1) {
      const p = platforms[i];

      if (previousBottom > p.y || currentBottom < p.y) {
        continue;
      }

      if (player.x + player.w <= p.x || player.x >= p.x + p.w) {
        continue;
      }

      player.y = p.y - player.h;
      player.vy = CONFIG.jumpVelocity;
      audio.jump();
      break;
    }
  }

  function horizontalInput() {
    const touchDir =
      (touchState.right || touchState.keyboardRight ? 1 : 0) -
      (touchState.left || touchState.keyboardLeft ? 1 : 0);

    if (state.controlMode === "touch") {
      return touchDir;
    }

    const gamma = clamp(state.tiltGamma, -35, 35);
    if (Math.abs(gamma) < 2) {
      return touchDir;
    }
    return clamp(gamma / 22, -1, 1);
  }

  function onGameOver() {
    setMode("gameover");

    if (state.score > state.best) {
      state.best = state.score;
      writeNumber(STORAGE_KEYS.best, state.best);
    }

    ui.finalScore.textContent = `Score: ${state.score}`;
    ui.bestScore.textContent = `Best: ${state.best}`;
    updateHud(true);
    audio.over();
  }

  function frame(time) {
    if (!lastFrameTime) {
      lastFrameTime = time;
    }

    const dt = Math.min((time - lastFrameTime) / 1000, 1 / 30);
    lastFrameTime = time;

    update(dt);
    render(time);
    updateHint(time);

    requestAnimationFrame(frame);
  }

  function render(time) {
    drawBackground(time);
    drawPlatforms();
    drawPlayer();
  }

  function drawBackground(time) {
    const sky = ctx.createLinearGradient(0, 0, 0, worldHeight);
    sky.addColorStop(0, "#63d1ff");
    sky.addColorStop(1, "#ecfcff");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, worldWidth, worldHeight);

    const wave = time * 0.001;
    ctx.fillStyle = "rgba(255, 255, 255, 0.34)";

    for (let i = 0; i < 16; i += 1) {
      const driftX = Math.sin(wave + i * 0.7) * 16;
      const x = ((i * 157 + state.scrollDistance * 0.25) % (worldWidth + 140)) - 70 + driftX;
      const y = ((i * 131 + state.scrollDistance * 0.45) % (worldHeight + 180)) - 90;
      const r = 1.5 + (i % 4) * 0.9;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlatforms() {
    for (let i = 0; i < platforms.length; i += 1) {
      const p = platforms[i];
      ctx.fillStyle = p.moving ? "#ff9a62" : "#2fa66f";
      fillRoundRect(p.x, p.y, p.w, p.h, 6);

      ctx.fillStyle = p.moving ? "#ffd2b7" : "#9be6bf";
      fillRoundRect(p.x + 4, p.y + 2, p.w - 8, Math.max(3, p.h * 0.35), 4);
    }
  }

  function drawPlayer() {
    fillRoundRect(player.x, player.y, player.w, player.h, 10, "#ffd865");
    fillRoundRect(player.x + 5, player.y + 7, player.w - 10, 8, 4, "#fff3bc");

    ctx.fillStyle = "#2e2c20";
    const eyeY = player.y + 17;
    ctx.beginPath();
    ctx.arc(player.x + 10, eyeY, 2, 0, Math.PI * 2);
    ctx.arc(player.x + player.w - 10, eyeY, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function fillRoundRect(x, y, w, h, radius, color) {
    if (color) {
      ctx.fillStyle = color;
    }
    const r = Math.min(radius, w * 0.5, h * 0.5);

    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
  }

  function updateHint(now) {
    const show = state.mode === "running" && now < hintUntil;
    ui.hint.classList.toggle("hidden", !show);
  }

  function setMode(mode) {
    state.mode = mode;

    ui.startOverlay.classList.toggle("hidden", mode !== "start");
    ui.pauseOverlay.classList.toggle("hidden", mode !== "paused");
    ui.gameOverOverlay.classList.toggle("hidden", mode !== "gameover");

    const allowPause = mode === "running";
    ui.pauseBtn.disabled = !allowPause;
    ui.pauseBtn.classList.toggle("hidden", mode === "start" || mode === "gameover");

    if (mode !== "running") {
      touchState.left = false;
      touchState.right = false;
      ui.leftControl.classList.remove("active");
      ui.rightControl.classList.remove("active");
    }
  }

  function setMuted(nextMuted) {
    state.muted = nextMuted;
    writeBool(STORAGE_KEYS.muted, nextMuted);
    updateSoundButtons();

    if (!nextMuted) {
      audio.ensureContext();
    }
  }

  function updateSoundButtons() {
    const label = state.muted ? "Sound: Off" : "Sound: On";
    ui.startSoundBtn.textContent = label;
    ui.pauseSoundBtn.textContent = label;
  }

  async function toggleControlPreference() {
    if (state.controlPref === "auto") {
      state.controlPref = "touch";
      writeText(STORAGE_KEYS.controlPref, state.controlPref);
      updateControlMode();
      return;
    }

    state.controlPref = "auto";
    writeText(STORAGE_KEYS.controlPref, state.controlPref);
    await tryEnableTiltFromGesture();
    updateControlMode();
  }

  async function tryEnableTiltFromGesture() {
    if (!state.tiltSupported) {
      state.tiltEnabled = false;
      return false;
    }

    try {
      if (orientationNeedsPermission) {
        const permission = await window.DeviceOrientationEvent.requestPermission();
        if (permission !== "granted") {
          state.tiltEnabled = false;
          return false;
        }
      }

      attachOrientationListener();
      state.tiltEnabled = true;
      return true;
    } catch (_err) {
      state.tiltEnabled = false;
      return false;
    }
  }

  function attachOrientationListener() {
    if (!state.tiltSupported || state.orientationAttached) {
      return;
    }

    window.addEventListener(
      "deviceorientation",
      (event) => {
        if (typeof event.gamma === "number") {
          state.tiltGamma = event.gamma;
          state.tiltEnabled = true;
        }
      },
      { passive: true }
    );

    state.orientationAttached = true;
  }

  function updateControlMode() {
    const canUseTilt = state.tiltSupported && (state.tiltEnabled || state.orientationAttached);
    state.controlMode = state.controlPref === "touch" || !canUseTilt ? "touch" : "tilt";

    ui.touchControls.classList.toggle("hidden", state.controlMode !== "touch");

    let controlText;
    if (state.controlPref === "touch") {
      controlText = "Controls: Touch";
    } else if (!state.tiltSupported) {
      controlText = "Controls: Touch";
    } else if (state.controlMode === "tilt") {
      controlText = "Controls: Tilt";
    } else {
      controlText = "Controls: Auto";
    }

    ui.startControlsBtn.textContent = controlText;
    ui.pauseControlsBtn.textContent = controlText;
  }

  function resizeCanvas() {
    const prevW = worldWidth || window.innerWidth;
    const prevH = worldHeight || window.innerHeight;

    worldWidth = Math.max(260, window.innerWidth);
    worldHeight = Math.max(360, window.innerHeight);

    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    canvas.width = Math.round(worldWidth * dpr);
    canvas.height = Math.round(worldHeight * dpr);
    canvas.style.width = `${worldWidth}px`;
    canvas.style.height = `${worldHeight}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!platforms.length) {
      updateHud(true);
      return;
    }

    const sx = worldWidth / prevW;
    const sy = worldHeight / prevH;

    player.x *= sx;
    player.y *= sy;

    for (let i = 0; i < platforms.length; i += 1) {
      platforms[i].x *= sx;
      platforms[i].y *= sy;
      platforms[i].w = clamp(platforms[i].w * sx, 58, 110);
    }

    ensurePlatformCoverage();
  }

  function updateHud(force) {
    if (!force && state.score === hudScoreCache && state.best === hudBestCache) {
      return;
    }

    hudScoreCache = state.score;
    hudBestCache = state.best;

    ui.scoreLabel.textContent = `Score: ${state.score}`;
    ui.bestLabel.textContent = `Best: ${state.best}`;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function readNumber(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) {
        return fallback;
      }
      const value = Number(raw);
      return Number.isFinite(value) ? value : fallback;
    } catch (_err) {
      return fallback;
    }
  }

  function readBool(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) {
        return fallback;
      }
      return raw === "1";
    } catch (_err) {
      return fallback;
    }
  }

  function readText(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : raw;
    } catch (_err) {
      return fallback;
    }
  }

  function writeNumber(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch (_err) {
      // Storage may be unavailable.
    }
  }

  function writeBool(key, value) {
    try {
      localStorage.setItem(key, value ? "1" : "0");
    } catch (_err) {
      // Storage may be unavailable.
    }
  }

  function writeText(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (_err) {
      // Storage may be unavailable.
    }
  }
})();
