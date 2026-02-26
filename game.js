(() => {
  "use strict";

  const VERSION = "v2.0.0";
  console.log(`[BlueProDispatchJump] ${VERSION}`);

  const STORAGE_KEYS = {
    best: "dj_best_score",
    hasPlayed: "dj_has_played",
    muted: "dj_muted",
    controlPref: "dj_control_pref",
    haptics: "dj_haptics_on"
  };

  const PLATFORM_TYPES = {
    NORMAL: "normal",
    MOVING: "moving",
    BREAKABLE: "breakable",
    SPRING: "spring"
  };

  const PICKUP_TYPES = {
    SHIELD: "shield",
    BOOST: "boost",
    REVIEW: "review"
  };

  const CONFIG = {
    gravity: 2400,
    jumpVelocity: -1030,
    springJumpVelocity: -1460,
    maxFall: 1780,
    moveSpeed: 360,
    boostRiseSpeed: 1220,
    boostDuration: 1.5,

    playerWidth: 34,
    playerHeight: 40,

    platformWidth: 78,
    platformHeight: 14,

    cameraRatio: 0.4,
    scoreScale: 0.12,
    bufferTop: 340,
    bufferBottom: 320,

    obstacleSafeScore: 300,
    breakDuration: 0.22,
    baseBounceBonus: 8,
    maxMultiplier: 5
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
    statusLabel: document.getElementById("statusLabel"),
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
    startHapticsBtn: document.getElementById("startHapticsBtn"),

    pauseOverlay: document.getElementById("pauseOverlay"),
    resumeBtn: document.getElementById("resumeBtn"),
    pauseSoundBtn: document.getElementById("pauseSoundBtn"),
    pauseControlsBtn: document.getElementById("pauseControlsBtn"),
    pauseHapticsBtn: document.getElementById("pauseHapticsBtn"),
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
    vy: 0,
    facing: 1
  };

  const state = {
    mode: "start",

    score: 0,
    climbScore: 0,
    bonusScore: 0,
    scrollDistance: 0,

    comboStreak: 0,
    multiplier: 1,

    shieldCount: 0,
    boostTime: 0,
    boostTrailTimer: 0,

    best: Math.max(0, Math.floor(readNumber(STORAGE_KEYS.best, 0))),
    muted: readBool(STORAGE_KEYS.muted, true),
    hasPlayed: readBool(STORAGE_KEYS.hasPlayed, false),
    hapticsOn: readBool(STORAGE_KEYS.haptics, false),

    controlPref: readText(STORAGE_KEYS.controlPref, "auto"),
    controlMode: "touch",
    tiltSupported: typeof window.DeviceOrientationEvent !== "undefined",
    tiltEnabled: false,
    tiltGamma: 0,
    orientationAttached: false,

    shakeTime: 0,
    shakeDuration: 0,
    shakeMagnitude: 0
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

    spring() {
      this.beep(820, 0.09, "triangle", 0.05);
    },

    boost() {
      this.beep(930, 0.11, "sawtooth", 0.042);
    },

    pickup() {
      this.beep(720, 0.05, "sine", 0.04);
    },

    shieldHit() {
      this.beep(340, 0.08, "square", 0.05);
      window.setTimeout(() => {
        this.beep(560, 0.08, "triangle", 0.03);
      }, 65);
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
  let obstacles = [];
  let pickups = [];
  let particles = [];

  let hintUntil = 0;
  let lastFrameTime = 0;
  let isStarting = false;
  let showFirstRunHint = !state.hasPlayed;

  let hudScoreCache = -1;
  let hudBestCache = -1;
  let hudStatusCache = "";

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
  updateHapticsButtons();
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

    if (ui.startHapticsBtn) {
      ui.startHapticsBtn.addEventListener("click", () => {
        setHaptics(!state.hapticsOn);
      });
    }

    if (ui.pauseHapticsBtn) {
      ui.pauseHapticsBtn.addEventListener("click", () => {
        setHaptics(!state.hapticsOn);
      });
    }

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
      hintUntil = performance.now() + 3800;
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
    obstacles = [];
    pickups = [];
    particles = [];

    state.score = 0;
    state.climbScore = 0;
    state.bonusScore = 0;
    state.scrollDistance = 0;

    state.comboStreak = 0;
    state.multiplier = 1;

    state.shieldCount = 0;
    state.boostTime = 0;
    state.boostTrailTimer = 0;

    state.shakeTime = 0;
    state.shakeDuration = 0;
    state.shakeMagnitude = 0;

    const floorY = worldHeight - 82;
    player.w = CONFIG.playerWidth;
    player.h = CONFIG.playerHeight;
    player.x = worldWidth * 0.5 - player.w * 0.5;
    player.y = floorY - player.h - 2;
    player.vx = 0;
    player.vy = CONFIG.jumpVelocity;
    player.facing = 1;

    const starterWidth = CONFIG.platformWidth + 24;
    platforms.push({
      x: clamp(player.x - 10, 8, worldWidth - starterWidth - 8),
      y: floorY,
      w: starterWidth,
      h: CONFIG.platformHeight,
      type: PLATFORM_TYPES.NORMAL,
      moving: false,
      vx: 0,
      breakTimer: 0,
      remove: false,
      noPickup: true
    });

    let y = floorY - spacingForDifficulty();
    while (y > -CONFIG.bufferTop) {
      platforms.push(makePlatform(y, false));
      y -= spacingForDifficulty();
    }

    ensurePlatformCoverage();
    refreshScore();
    updateHud(true);
  }

  function makePlatform(y, forceSafe) {
    const difficulty = difficultyFactor();
    const width = clamp(CONFIG.platformWidth + rand(-12, 12) - difficulty * 8, 54, 110);

    let type = PLATFORM_TYPES.NORMAL;
    if (!forceSafe) {
      const movingChance = 0.08 + difficulty * 0.2;
      const springChance = 0.11 + difficulty * 0.08;
      const breakableChance = state.score > 120 ? 0.04 + difficulty * 0.15 : 0.015;
      const roll = Math.random();

      if (roll < movingChance) {
        type = PLATFORM_TYPES.MOVING;
      } else if (roll < movingChance + breakableChance) {
        type = PLATFORM_TYPES.BREAKABLE;
      } else if (roll < movingChance + breakableChance + springChance) {
        type = PLATFORM_TYPES.SPRING;
      }
    }

    const platform = {
      x: rand(8, Math.max(9, worldWidth - width - 8)),
      y,
      w: width,
      h: type === PLATFORM_TYPES.SPRING ? CONFIG.platformHeight + 1 : CONFIG.platformHeight,
      type,
      moving: type === PLATFORM_TYPES.MOVING,
      vx: 0,
      breakTimer: 0,
      remove: false,
      noPickup: false
    };

    if (type === PLATFORM_TYPES.MOVING) {
      const speed = 66 + difficulty * 160;
      platform.vx = speed * (Math.random() < 0.5 ? -1 : 1);
    }

    maybeSpawnPickup(platform, difficulty, forceSafe);
    maybeSpawnObstacle(platform, difficulty, forceSafe);

    return platform;
  }

  function maybeSpawnPickup(platform, difficulty, forceSafe) {
    if (forceSafe || platform.noPickup) {
      return;
    }

    const roll = Math.random();
    let type = null;

    if (roll < 0.03 + difficulty * 0.045) {
      type = PICKUP_TYPES.BOOST;
    } else if (roll < 0.07 + difficulty * 0.05) {
      type = PICKUP_TYPES.SHIELD;
    } else if (roll < 0.28 + difficulty * 0.2) {
      type = PICKUP_TYPES.REVIEW;
    }

    if (!type) {
      return;
    }

    const size = type === PICKUP_TYPES.REVIEW ? 18 : 22;
    const centerX = clamp(
      platform.x + rand(10, Math.max(11, platform.w - 10)),
      12,
      worldWidth - 12
    );

    pickups.push({
      x: centerX - size * 0.5,
      y: platform.y - rand(32, 56),
      w: size,
      h: size,
      type,
      phase: Math.random() * Math.PI * 2,
      value: type === PICKUP_TYPES.REVIEW ? Math.floor(rand(12, 20)) : 0
    });
  }

  function maybeSpawnObstacle(platform, difficulty, forceSafe) {
    if (forceSafe || state.score < CONFIG.obstacleSafeScore) {
      return;
    }

    const spawnChance = 0.05 + difficulty * 0.2;
    if (Math.random() > spawnChance) {
      return;
    }

    const size = clamp(24 + difficulty * 10 + rand(-2, 3), 22, 36);
    const spawnY = platform.y - rand(72, 160);

    for (let i = 0; i < obstacles.length; i += 1) {
      if (Math.abs(obstacles[i].y - spawnY) < 80) {
        return;
      }
    }

    obstacles.push({
      x: rand(10, Math.max(11, worldWidth - size - 10)),
      y: spawnY,
      w: size,
      h: size,
      vx: (46 + difficulty * 120) * (Math.random() < 0.5 ? -1 : 1)
    });
  }

  function spacingForDifficulty() {
    if (state.score < 220) {
      return rand(56, 84);
    }

    const difficulty = difficultyFactor();
    const min = 62 + difficulty * 56;
    const max = 95 + difficulty * 94;
    return rand(min, max);
  }

  function difficultyFactor() {
    return clamp(state.score / 2200, 0, 1);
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
      platforms.push(makePlatform(y, false));
      minY = y;
    }

    while (maxY < worldHeight + CONFIG.bufferBottom) {
      const y = maxY + spacingForDifficulty();
      platforms.push(makePlatform(y, true));
      maxY = y;
    }
  }

  function update(dt) {
    if (state.mode !== "running") {
      updateParticles(dt);
      updateShake(dt);
      return;
    }

    updateShake(dt);
    updateMovingPlatforms(dt);
    updateObstacles(dt);
    updateBoost(dt);

    const dir = horizontalInput();
    player.vx = dir * CONFIG.moveSpeed;
    if (Math.abs(dir) > 0.02) {
      player.facing = dir > 0 ? 1 : -1;
    }
    player.x += player.vx * dt;

    if (player.x > worldWidth) {
      player.x = -player.w;
    } else if (player.x + player.w < 0) {
      player.x = worldWidth;
    }

    const previousY = player.y;

    if (state.boostTime > 0) {
      player.vy = -CONFIG.boostRiseSpeed;
    } else {
      player.vy = Math.min(player.vy + CONFIG.gravity * dt, CONFIG.maxFall);
    }

    player.y += player.vy * dt;

    if (state.boostTime <= 0 && player.vy > 0) {
      resolvePlatformCollision(previousY);
    }

    resolvePickupCollision();
    resolveObstacleCollision();
    if (state.mode !== "running") {
      return;
    }

    const cameraLine = worldHeight * CONFIG.cameraRatio;
    if (player.y < cameraLine) {
      const shift = cameraLine - player.y;
      player.y = cameraLine;
      shiftWorld(shift);

      state.scrollDistance += shift;
      state.climbScore = Math.max(0, Math.floor(state.scrollDistance * CONFIG.scoreScale));
      refreshScore();
    }

    cleanupWorld();
    ensurePlatformCoverage();
    updateParticles(dt);

    if (player.y > worldHeight + 96) {
      onGameOver();
      return;
    }

    updateHud(false);
  }

  function shiftWorld(shift) {
    for (let i = 0; i < platforms.length; i += 1) {
      platforms[i].y += shift;
    }
    for (let i = 0; i < obstacles.length; i += 1) {
      obstacles[i].y += shift;
    }
    for (let i = 0; i < pickups.length; i += 1) {
      pickups[i].y += shift;
    }
    for (let i = 0; i < particles.length; i += 1) {
      particles[i].y += shift;
    }
  }

  function cleanupWorld() {
    platforms = platforms.filter((p) => !p.remove && p.y < worldHeight + CONFIG.bufferBottom);

    obstacles = obstacles.filter(
      (o) => o.y < worldHeight + CONFIG.bufferBottom + 120 && o.y > -CONFIG.bufferTop - 180
    );

    pickups = pickups.filter(
      (p) => p.y < worldHeight + CONFIG.bufferBottom + 80 && p.y > -CONFIG.bufferTop - 180
    );

    particles = particles.filter(
      (p) => p.life > 0 && p.y < worldHeight + CONFIG.bufferBottom + 100
    );
  }

  function updateMovingPlatforms(dt) {
    for (let i = 0; i < platforms.length; i += 1) {
      const p = platforms[i];

      if (p.type === PLATFORM_TYPES.BREAKABLE && p.breakTimer > 0) {
        p.breakTimer -= dt;
        if (p.breakTimer <= 0) {
          p.remove = true;
        }
      }

      if (!p.moving || p.remove) {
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

  function updateObstacles(dt) {
    for (let i = 0; i < obstacles.length; i += 1) {
      const o = obstacles[i];
      o.x += o.vx * dt;

      if (o.x <= 4) {
        o.x = 4;
        o.vx = Math.abs(o.vx);
      } else if (o.x + o.w >= worldWidth - 4) {
        o.x = worldWidth - o.w - 4;
        o.vx = -Math.abs(o.vx);
      }
    }
  }

  function resolvePlatformCollision(previousY) {
    const previousBottom = previousY + player.h;
    const currentBottom = player.y + player.h;
    const verticalSlack = Math.max(6, player.vy * 0.035);

    let landing = null;

    for (let i = 0; i < platforms.length; i += 1) {
      const p = platforms[i];
      if (p.remove) {
        continue;
      }
      if (p.type === PLATFORM_TYPES.BREAKABLE && p.breakTimer > 0) {
        continue;
      }

      if (currentBottom < p.y - 1) {
        continue;
      }
      if (previousBottom > p.y + verticalSlack) {
        continue;
      }

      if (!horizontalOverlapWrapped(player.x, player.w, p.x + 2, p.w - 4)) {
        continue;
      }

      if (!landing || p.y < landing.y) {
        landing = p;
      }
    }

    if (!landing) {
      return;
    }

    bounceOnPlatform(landing);
  }

  function bounceOnPlatform(platform) {
    player.y = platform.y - player.h;

    let bounceVelocity = CONFIG.jumpVelocity;
    let bounceStrength = 1;

    if (platform.type === PLATFORM_TYPES.SPRING) {
      bounceVelocity = CONFIG.springJumpVelocity;
      bounceStrength = 1.6;
      audio.spring();
      triggerShake(8, 0.16);
      spawnBurst(
        platform.x + platform.w * 0.5,
        platform.y,
        14,
        ["#8bf8ff", "#d7fdff", "#35c6ff"],
        260,
        0.45
      );
      triggerHaptic(18);
    } else {
      audio.jump();
      triggerHaptic(8);
    }

    player.vy = bounceVelocity;
    registerBounce(bounceStrength);

    if (platform.type === PLATFORM_TYPES.BREAKABLE) {
      platform.breakTimer = CONFIG.breakDuration;
      spawnBurst(
        platform.x + platform.w * 0.5,
        platform.y + 4,
        10,
        ["#f7c0b4", "#f58a7b", "#ffd0c5"],
        190,
        0.35
      );
    }
  }

  function registerBounce(strength) {
    state.comboStreak += 1;
    state.multiplier = 1 + Math.min(CONFIG.maxMultiplier - 1, Math.floor(state.comboStreak / 3));

    const base = CONFIG.baseBounceBonus + Math.round((strength - 1) * 6);
    state.bonusScore += Math.round(base * state.multiplier * 0.6);
    refreshScore();
  }

  function resolvePickupCollision() {
    for (let i = pickups.length - 1; i >= 0; i -= 1) {
      const pickup = pickups[i];

      if (!rectsOverlapWrapped(player.x, player.y, player.w, player.h, pickup.x, pickup.y, pickup.w, pickup.h)) {
        continue;
      }

      pickups.splice(i, 1);
      onPickupCollected(pickup);
    }
  }

  function onPickupCollected(pickup) {
    if (pickup.type === PICKUP_TYPES.SHIELD) {
      state.shieldCount = Math.min(1, state.shieldCount + 1);
      audio.pickup();
      triggerHaptic([12, 30, 12]);
      spawnBurst(
        pickup.x + pickup.w * 0.5,
        pickup.y + pickup.h * 0.5,
        12,
        ["#80ddff", "#e0f9ff", "#2f84d6"],
        210,
        0.42
      );
    } else if (pickup.type === PICKUP_TYPES.BOOST) {
      state.boostTime = CONFIG.boostDuration;
      state.boostTrailTimer = 0;
      player.vy = -CONFIG.boostRiseSpeed;
      audio.boost();
      triggerHaptic([14, 28, 22]);
      triggerShake(10, 0.2);
      spawnBurst(
        pickup.x + pickup.w * 0.5,
        pickup.y + pickup.h * 0.5,
        16,
        ["#8bf8ff", "#73c6ff", "#ffffff"],
        260,
        0.5
      );
    } else {
      const reviewPoints = Math.round(pickup.value * state.multiplier);
      state.bonusScore += reviewPoints;
      audio.pickup();
      triggerHaptic(10);
      spawnBurst(
        pickup.x + pickup.w * 0.5,
        pickup.y + pickup.h * 0.5,
        8,
        ["#ffe88a", "#ffd652", "#fff8cb"],
        170,
        0.32
      );
    }

    refreshScore();
  }

  function resolveObstacleCollision() {
    for (let i = obstacles.length - 1; i >= 0; i -= 1) {
      const obstacle = obstacles[i];

      if (!rectsOverlapWrapped(player.x, player.y, player.w, player.h, obstacle.x, obstacle.y, obstacle.w, obstacle.h)) {
        continue;
      }

      if (state.shieldCount > 0) {
        state.shieldCount -= 1;
        state.comboStreak = Math.max(0, state.comboStreak - 2);
        state.multiplier = 1 + Math.min(CONFIG.maxMultiplier - 1, Math.floor(state.comboStreak / 3));
        obstacles.splice(i, 1);
        audio.shieldHit();
        triggerShake(9, 0.16);
        triggerHaptic([20, 24, 16]);
        spawnBurst(
          obstacle.x + obstacle.w * 0.5,
          obstacle.y + obstacle.h * 0.5,
          18,
          ["#9dd9ff", "#ffb4ab", "#ffffff"],
          280,
          0.45
        );
        updateHud(false);
        continue;
      }

      onGameOver();
      return;
    }
  }

  function updateBoost(dt) {
    if (state.boostTime <= 0) {
      return;
    }

    state.boostTime = Math.max(0, state.boostTime - dt);
    state.boostTrailTimer -= dt;

    if (state.boostTrailTimer <= 0) {
      state.boostTrailTimer = 0.045;
      spawnTrailParticle();
    }
  }

  function spawnTrailParticle() {
    particles.push({
      x: player.x + player.w * 0.5 + rand(-3, 3),
      y: player.y + player.h,
      vx: rand(-45, 45),
      vy: rand(130, 220),
      size: rand(1.7, 3.6),
      color: "#9ce6ff",
      life: rand(0.2, 0.36),
      maxLife: rand(0.2, 0.36)
    });
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }

      p.vy += 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  function spawnBurst(x, y, count, colors, speed, life) {
    for (let i = 0; i < count; i += 1) {
      const angle = rand(-Math.PI, Math.PI);
      const force = rand(speed * 0.3, speed);
      const particleLife = rand(life * 0.6, life);

      particles.push({
        x,
        y,
        vx: Math.cos(angle) * force,
        vy: Math.sin(angle) * force,
        size: rand(1.8, 3.8),
        color: colors[Math.floor(rand(0, colors.length))],
        life: particleLife,
        maxLife: particleLife
      });
    }
  }

  function triggerShake(magnitude, duration) {
    state.shakeMagnitude = Math.max(state.shakeMagnitude, magnitude);
    state.shakeDuration = Math.max(state.shakeDuration, duration);
    state.shakeTime = Math.max(state.shakeTime, duration);
  }

  function updateShake(dt) {
    if (state.shakeTime <= 0) {
      return;
    }

    state.shakeTime = Math.max(0, state.shakeTime - dt);
    if (state.shakeTime === 0) {
      state.shakeMagnitude = 0;
      state.shakeDuration = 0;
    }
  }

  function currentShakeOffset() {
    if (state.shakeTime <= 0 || state.shakeDuration <= 0) {
      return { x: 0, y: 0 };
    }

    const t = state.shakeTime / state.shakeDuration;
    const strength = state.shakeMagnitude * t;
    return {
      x: rand(-strength, strength),
      y: rand(-strength, strength)
    };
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

  function refreshScore() {
    state.score = Math.max(0, Math.floor(state.climbScore + state.bonusScore));
  }

  function onGameOver() {
    setMode("gameover");

    if (state.score > state.best) {
      state.best = state.score;
      writeNumber(STORAGE_KEYS.best, state.best);
    }

    ui.finalScore.textContent = `Dispatch Score: ${state.score}`;
    ui.bestScore.textContent = `Best Dispatch: ${state.best}`;
    updateHud(true);
    audio.over();
    triggerHaptic([20, 40, 20, 40, 20]);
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
    const shake = currentShakeOffset();

    ctx.save();
    ctx.translate(shake.x, shake.y);

    drawBackground(time);
    drawPlatforms(time);
    drawPickups(time);
    drawObstacles(time);
    drawParticles();
    drawPlayer();

    ctx.restore();
  }

  function drawBackground(time) {
    const sky = ctx.createLinearGradient(0, 0, 0, worldHeight);
    sky.addColorStop(0, "#53b7ef");
    sky.addColorStop(0.55, "#9be0ff");
    sky.addColorStop(1, "#ecf9ff");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, worldWidth, worldHeight);

    const gridAlpha = 0.07;
    ctx.strokeStyle = `rgba(20, 84, 122, ${gridAlpha})`;
    ctx.lineWidth = 1;

    const cell = 48;
    const offsetY = (state.scrollDistance * 0.3) % cell;
    for (let y = -cell + offsetY; y < worldHeight + cell; y += cell) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(worldWidth, y);
      ctx.stroke();
    }

    const wave = time * 0.001;
    for (let i = 0; i < 12; i += 1) {
      const cardW = 56 + (i % 4) * 8;
      const cardH = 24 + (i % 3) * 6;
      const x =
        ((i * 211 + state.scrollDistance * 0.18) % (worldWidth + 180)) - 90 +
        Math.sin(wave + i) * 14;
      const y = ((i * 153 + state.scrollDistance * 0.34) % (worldHeight + 210)) - 100;

      fillRoundRect(x, y, cardW, cardH, 8, "rgba(255, 255, 255, 0.24)");
      fillRoundRect(x + 8, y + 8, cardW - 16, 4, 2, "rgba(72, 146, 191, 0.28)");
    }
  }

  function drawPlatforms(time) {
    for (let i = 0; i < platforms.length; i += 1) {
      const p = platforms[i];
      if (p.remove) {
        continue;
      }

      if (p.type === PLATFORM_TYPES.MOVING) {
        drawDispatchVanPlatform(p);
      } else if (p.type === PLATFORM_TYPES.BREAKABLE) {
        drawBreakablePlatform(p, time);
      } else if (p.type === PLATFORM_TYPES.SPRING) {
        drawSpringPlatform(p, time);
      } else {
        drawJobPlatform(p);
      }
    }
  }

  function drawJobPlatform(p) {
    fillRoundRect(p.x, p.y, p.w, p.h, 6, "#2ca86e");
    fillRoundRect(p.x + 4, p.y + 2, p.w - 8, Math.max(3, p.h * 0.35), 4, "#9be6bf");

    const badgeX = p.x + p.w * 0.5 - 8;
    fillRoundRect(badgeX, p.y - 9, 16, 8, 3, "#eef8ff");
    ctx.fillStyle = "#2f7ca8";
    ctx.fillRect(badgeX + 4, p.y - 6, 8, 2);
  }

  function drawDispatchVanPlatform(p) {
    fillRoundRect(p.x, p.y, p.w, p.h + 2, 6, "#ff9a62");
    fillRoundRect(p.x + 5, p.y + 2, p.w - 10, 5, 3, "#ffd2b7");

    const bodyW = Math.min(30, p.w - 18);
    const bodyX = p.x + p.w * 0.5 - bodyW * 0.5;
    const bodyY = p.y - 8;
    fillRoundRect(bodyX, bodyY, bodyW, 8, 3, "#184f73");
    fillRoundRect(bodyX + 4, bodyY + 2, bodyW - 12, 3, 1, "#b9ebff");

    ctx.fillStyle = "#1a3448";
    ctx.beginPath();
    ctx.arc(bodyX + 5, p.y + p.h + 2, 2.3, 0, Math.PI * 2);
    ctx.arc(bodyX + bodyW - 5, p.y + p.h + 2, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBreakablePlatform(p, time) {
    const alpha = p.breakTimer > 0 ? clamp(p.breakTimer / CONFIG.breakDuration, 0, 1) : 1;
    ctx.globalAlpha = alpha;

    fillRoundRect(p.x, p.y, p.w, p.h, 6, "#f49f86");
    fillRoundRect(p.x + 4, p.y + 2, p.w - 8, Math.max(3, p.h * 0.33), 4, "#ffd9cf");

    ctx.strokeStyle = "#d1604e";
    ctx.lineWidth = 1.6;
    const jitter = Math.sin(time * 0.02 + p.x * 0.01) * 1.6;
    ctx.beginPath();
    ctx.moveTo(p.x + p.w * 0.2, p.y + 3);
    ctx.lineTo(p.x + p.w * 0.38, p.y + p.h - 3 + jitter * 0.2);
    ctx.lineTo(p.x + p.w * 0.56, p.y + 3 - jitter * 0.25);
    ctx.lineTo(p.x + p.w * 0.75, p.y + p.h - 3);
    ctx.stroke();

    ctx.globalAlpha = 1;
  }

  function drawSpringPlatform(p, time) {
    fillRoundRect(p.x, p.y, p.w, p.h, 6, "#3c9de4");
    fillRoundRect(p.x + 3, p.y + 2, p.w - 6, Math.max(3, p.h * 0.34), 3, "#c8efff");

    const wave = Math.sin(time * 0.015 + p.x * 0.04) * 1.4;
    ctx.strokeStyle = "#def8ff";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    const center = p.x + p.w * 0.5;
    ctx.moveTo(center - 9, p.y - 2 + wave);
    ctx.lineTo(center - 5, p.y - 7 - wave);
    ctx.lineTo(center - 1, p.y - 2 + wave);
    ctx.lineTo(center + 3, p.y - 7 - wave);
    ctx.lineTo(center + 7, p.y - 2 + wave);
    ctx.stroke();
  }

  function drawPickups(time) {
    for (let i = 0; i < pickups.length; i += 1) {
      const p = pickups[i];
      const bob = Math.sin(time * 0.004 + p.phase) * 2.4;
      const x = p.x;
      const y = p.y + bob;

      if (p.type === PICKUP_TYPES.SHIELD) {
        drawShieldPickup(x, y, p.w, p.h);
      } else if (p.type === PICKUP_TYPES.BOOST) {
        drawBoostPickup(x, y, p.w, p.h);
      } else {
        drawReviewPickup(x, y, p.w, p.h, i);
      }
    }
  }

  function drawShieldPickup(x, y, w, h) {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    ctx.fillStyle = "#7bd8ff";
    ctx.beginPath();
    ctx.moveTo(cx, y + 2);
    ctx.lineTo(x + w - 2, y + h * 0.35);
    ctx.lineTo(cx, y + h - 1.5);
    ctx.lineTo(x + 2, y + h * 0.35);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#f7fdff";
    ctx.fillRect(cx - 1.2, y + h * 0.3, 2.4, h * 0.35);
    ctx.fillRect(x + w * 0.36, cy - 1.2, w * 0.28, 2.4);
  }

  function drawBoostPickup(x, y, w, h) {
    fillRoundRect(x + 2, y + 2, w - 4, h - 4, 6, "#3ea2ff");
    ctx.fillStyle = "#dff6ff";
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, y + 4);
    ctx.lineTo(x + w * 0.68, y + h * 0.48);
    ctx.lineTo(x + w * 0.56, y + h * 0.48);
    ctx.lineTo(x + w * 0.68, y + h - 4);
    ctx.lineTo(x + w * 0.32, y + h * 0.55);
    ctx.lineTo(x + w * 0.44, y + h * 0.55);
    ctx.closePath();
    ctx.fill();
  }

  function drawReviewPickup(x, y, w, h, index) {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    ctx.fillStyle = "#ffe486";
    drawStar(cx, cy, w * 0.2, w * 0.45, 5);
    ctx.fill();

    ctx.fillStyle = "#91651f";
    ctx.font = "700 10px Avenir Next, Trebuchet MS, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(index % 2 === 0 ? "$" : "★", cx, cy + 0.4);
  }

  function drawObstacles(time) {
    for (let i = 0; i < obstacles.length; i += 1) {
      const o = obstacles[i];
      const wobble = Math.sin(time * 0.01 + o.x * 0.07) * 1.4;
      const cx = o.x + o.w * 0.5;
      const cy = o.y + o.h * 0.5 + wobble;
      const r = o.w * 0.5;

      const grad = ctx.createRadialGradient(cx - r * 0.22, cy - r * 0.25, 1, cx, cy, r);
      grad.addColorStop(0, "#ffd2cc");
      grad.addColorStop(1, "#f77766");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#ce4e3c";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = "#5f2e2b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.38, cy - r * 0.2);
      ctx.lineTo(cx - r * 0.12, cy - r * 0.28);
      ctx.moveTo(cx + r * 0.12, cy - r * 0.28);
      ctx.lineTo(cx + r * 0.38, cy - r * 0.2);
      ctx.stroke();

      ctx.fillStyle = "#2f1a1a";
      ctx.beginPath();
      ctx.arc(cx - r * 0.18, cy - r * 0.02, 2, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.18, cy - r * 0.02, 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#622f2c";
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.13, r * 0.25, 0.15, Math.PI - 0.15, true);
      ctx.stroke();
    }
  }

  function drawParticles() {
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  function drawPlayer() {
    fillRoundRect(player.x, player.y + 4, player.w, player.h - 4, 10, "#f6d365");
    fillRoundRect(player.x + 6, player.y + 10, player.w - 12, 10, 5, "#fff2bc");

    const visorX = player.facing >= 0 ? player.x + 8 : player.x + player.w - 20;
    fillRoundRect(visorX, player.y + 6, 12, 6, 3, "#2a85c0");

    ctx.fillStyle = "#2e2c20";
    const eyeY = player.y + 20;
    ctx.beginPath();
    if (player.facing >= 0) {
      ctx.arc(player.x + 11, eyeY, 2, 0, Math.PI * 2);
      ctx.arc(player.x + player.w - 10, eyeY, 2, 0, Math.PI * 2);
    } else {
      ctx.arc(player.x + 10, eyeY, 2, 0, Math.PI * 2);
      ctx.arc(player.x + player.w - 11, eyeY, 2, 0, Math.PI * 2);
    }
    ctx.fill();

    if (state.shieldCount > 0) {
      ctx.strokeStyle = "rgba(117, 217, 255, 0.8)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(player.x + player.w * 0.5, player.y + player.h * 0.5, player.w * 0.75, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (state.boostTime > 0) {
      ctx.fillStyle = "rgba(144, 229, 255, 0.8)";
      ctx.beginPath();
      ctx.moveTo(player.x + player.w * 0.34, player.y + player.h);
      ctx.lineTo(player.x + player.w * 0.5, player.y + player.h + rand(8, 13));
      ctx.lineTo(player.x + player.w * 0.66, player.y + player.h);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawStar(cx, cy, innerRadius, outerRadius, points) {
    let angle = -Math.PI / 2;
    const step = Math.PI / points;

    ctx.beginPath();
    for (let i = 0; i < points * 2; i += 1) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
      angle += step;
    }
    ctx.closePath();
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

  function horizontalOverlapWrapped(ax, aw, bx, bw) {
    return (
      rangesOverlap(ax, ax + aw, bx, bx + bw) ||
      rangesOverlap(ax + worldWidth, ax + worldWidth + aw, bx, bx + bw) ||
      rangesOverlap(ax - worldWidth, ax - worldWidth + aw, bx, bx + bw)
    );
  }

  function rectsOverlapWrapped(ax, ay, aw, ah, bx, by, bw, bh) {
    return (
      rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) ||
      rectsOverlap(ax + worldWidth, ay, aw, ah, bx, by, bw, bh) ||
      rectsOverlap(ax - worldWidth, ay, aw, ah, bx, by, bw, bh)
    );
  }

  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function rangesOverlap(aMin, aMax, bMin, bMax) {
    return aMin < bMax && aMax > bMin;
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

  function setHaptics(enabled) {
    state.hapticsOn = enabled;
    writeBool(STORAGE_KEYS.haptics, enabled);
    updateHapticsButtons();
  }

  function triggerHaptic(pattern) {
    if (!state.hapticsOn || typeof navigator.vibrate !== "function") {
      return;
    }

    try {
      navigator.vibrate(pattern);
    } catch (_err) {
      // Ignore unsupported environments.
    }
  }

  function updateSoundButtons() {
    const label = state.muted ? "Sound: Off" : "Sound: On";
    ui.startSoundBtn.textContent = label;
    ui.pauseSoundBtn.textContent = label;
  }

  function updateHapticsButtons() {
    const label = state.hapticsOn ? "Haptics: On" : "Haptics: Off";
    if (ui.startHapticsBtn) {
      ui.startHapticsBtn.textContent = label;
    }
    if (ui.pauseHapticsBtn) {
      ui.pauseHapticsBtn.textContent = label;
    }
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
      const p = platforms[i];
      p.x *= sx;
      p.y *= sy;
      p.w = clamp(p.w * sx, 54, 112);
      p.h = clamp(p.h * sy, 10, 22);
    }

    for (let i = 0; i < obstacles.length; i += 1) {
      const o = obstacles[i];
      o.x *= sx;
      o.y *= sy;
      o.w = clamp(o.w * sx, 20, 40);
      o.h = o.w;
    }

    for (let i = 0; i < pickups.length; i += 1) {
      const p = pickups[i];
      p.x *= sx;
      p.y *= sy;
      p.w = clamp(p.w * sx, 14, 26);
      p.h = p.w;
    }

    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      p.x *= sx;
      p.y *= sy;
    }

    ensurePlatformCoverage();
  }

  function updateHud(force) {
    const boostText = state.boostTime > 0 ? `Boost ${state.boostTime.toFixed(1)}s` : "Boost Ready";
    const statusText = `⭐x${state.multiplier}  🛡x${state.shieldCount}  ${boostText}`;

    if (
      !force &&
      state.score === hudScoreCache &&
      state.best === hudBestCache &&
      statusText === hudStatusCache
    ) {
      return;
    }

    hudScoreCache = state.score;
    hudBestCache = state.best;
    hudStatusCache = statusText;

    ui.scoreLabel.textContent = `Score: ${state.score}`;
    ui.bestLabel.textContent = `Best: ${state.best}`;
    if (ui.statusLabel) {
      ui.statusLabel.textContent = statusText;
    }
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
