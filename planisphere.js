(() => {
  const canvas = document.getElementById("planisphere");
  const ctx = canvas.getContext("2d");

  const alignmentFill = document.getElementById("alignment-fill");
  const alignmentPct = document.getElementById("alignment-pct");
  const contaminationFill = document.getElementById("contamination-fill");
  const contaminationPct = document.getElementById("contamination-pct");
  const moveCountEl = document.getElementById("move-count");
  const constellationCountEl = document.getElementById("constellation-count");
  const tideBadgeEl = document.getElementById("tide-badge");
  const solvedBanner = document.getElementById("solved-banner");
  const btnScramble = document.getElementById("btn-scramble");
  const btnSolve = document.getElementById("btn-solve");

  const SECTORS = 12;
  const SECTOR_ANGLE = (Math.PI * 2) / SECTORS;

  const state = {
    w: 0,
    h: 0,
    cx: 0,
    cy: 0,
    maxR: 0,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    activeRing: -1,
    hoverRing: -1,
    dragStartAngle: 0,
    startAngles: [0, 0, 0],
    moves: 0,
    solved: false,
    portalProgress: 0,
    tideDir: 1, // 1 = Flood (CW), -1 = Ebb (CCW)
    tideTimer: 0,
    tidePeriod: 14, // seconds per tide phase
    phaseParticles: [],
    dangerSpores: [],
    contamination: 0,
    pointer: { x: -9999, y: -9999, active: false },
    time: 0,
    rewardParticles: [],
    portalParticles: [],
    selectedStar: null, // { cIdx, sIdx }
  };

  // Three concentric rotatable rings with coupled celestial mechanics
  const rings = [
    {
      name: "Pressed Flora",
      innerRatio: 0.72,
      outerRatio: 0.96,
      angle: 0,
      target: 0,
      coupling: [1, -1, 0],
      fill: "rgba(18, 42, 46, 0.72)",
      stroke: "rgba(190, 235, 215, 0.35)",
      type: "flora",
    },
    {
      name: "Constellations",
      innerRatio: 0.46,
      outerRatio: 0.70,
      angle: 0,
      target: 0,
      coupling: [0, 1, 1],
      fill: "rgba(12, 28, 38, 0.78)",
      stroke: "rgba(145, 210, 255, 0.35)",
      type: "constellation",
    },
    {
      name: "Celestial Petals",
      innerRatio: 0.22,
      outerRatio: 0.44,
      angle: 0,
      target: 0,
      coupling: [1, 0, 1],
      fill: "rgba(22, 34, 42, 0.85)",
      stroke: "rgba(255, 220, 145, 0.4)",
      type: "sigil",
    },
  ];

  // Hidden constellations inside the planisphere, unlocked by matching botanical symbols
  const hiddenConstellations = [
    {
      name: "Fernis Major",
      floraKind: 0,
      color: "#8ff5d4",
      discovered: false,
      completed: false,
      stars: [
        { rx: -0.11, ry: -0.09 },
        { rx: -0.05, ry: -0.13 },
        { rx: 0.02, ry: -0.10 },
        { rx: 0.06, ry: -0.03 },
      ],
      edges: [[0, 1], [1, 2], [2, 3]],
      connected: [],
    },
    {
      name: "Orchidus",
      floraKind: 1,
      color: "#9bd8ff",
      discovered: false,
      completed: false,
      stars: [
        { rx: 0.09, ry: 0.02 },
        { rx: 0.13, ry: 0.09 },
        { rx: 0.05, ry: 0.13 },
        { rx: -0.01, ry: 0.08 },
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 0]],
      connected: [],
    },
    {
      name: "Lotis Minor",
      floraKind: 2,
      color: "#ff9ed8",
      discovered: false,
      completed: false,
      stars: [
        { rx: -0.12, ry: 0.05 },
        { rx: -0.07, ry: 0.11 },
        { rx: -0.02, ry: 0.04 },
      ],
      edges: [[0, 1], [1, 2]],
      connected: [],
    },
  ];

  function normAngle(a) {
    let res = a % (Math.PI * 2);
    if (res > Math.PI) res -= Math.PI * 2;
    if (res < -Math.PI) res += Math.PI * 2;
    return res;
  }

  function resize() {
    state.w = window.innerWidth;
    state.h = window.innerHeight;
    state.cx = state.w * 0.5;
    state.cy = state.h * 0.52;
    state.maxR = Math.min(state.w, state.h) * 0.42;
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(state.w * state.dpr);
    canvas.height = Math.floor(state.h * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  }

  function scrambleRings() {
    for (const r of rings) r.angle = 0;
    for (let m = 0; m < 8; m++) {
      const rIdx = Math.floor(Math.random() * rings.length);
      const dir = Math.random() < 0.5 ? 1 : -1;
      const steps = (Math.floor(Math.random() * 3) + 1) * dir;
      const delta = steps * SECTOR_ANGLE;
      const coup = rings[rIdx].coupling;
      for (let i = 0; i < rings.length; i++) {
        rings[i].angle += delta * coup[i];
      }
    }
    state.moves = 0;
    state.rewardParticles = [];
    state.portalParticles = [];
    state.portalProgress = 0;
    state.selectedStar = null;
    for (const c of hiddenConstellations) {
      c.discovered = false;
      c.completed = false;
      c.connected = [];
    }
    updateAlignment();
  }

  function spawnRewardBurst(x = state.cx, y = state.cy, count = 48) {
    const colors = ["#ffe394", "#8ff5d4", "#9bd8ff", "#ff9ed8"];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 35 + Math.random() * 130;
      state.rewardParticles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r: 2 + Math.random() * 3,
        col: colors[i % colors.length],
        life: 1.0,
      });
    }
  }

  function checkStarDiscovery() {
    // Determine which outer-ring sector is currently at the top meridian (angle ~ 0)
    const outerAngle = normAngle(rings[0].angle);
    const sectorAtTop = ((Math.round(-outerAngle / SECTOR_ANGLE) % SECTORS) + SECTORS) % SECTORS;
    const floraKind = sectorAtTop % 4;

    for (const c of hiddenConstellations) {
      if (!c.discovered && c.floraKind === floraKind) {
        c.discovered = true;
        const firstStar = c.stars[0];
        spawnRewardBurst(
          state.cx + firstStar.rx * state.maxR,
          state.cy + firstStar.ry * state.maxR,
          18
        );
      }
    }
  }

  function updateAlignment() {
    checkStarDiscovery();

    let totalScore = 0;
    for (const r of rings) {
      const diff = Math.abs(normAngle(r.angle - r.target));
      const score = Math.max(0, 1 - diff / Math.PI);
      totalScore += score;
    }
    const pct = Math.round((totalScore / rings.length) * 100);
    alignmentFill.style.width = `${pct}%`;
    alignmentPct.textContent = `${pct}%`;
    moveCountEl.textContent = `Moves: ${state.moves}`;

    const completedCount = hiddenConstellations.filter((c) => c.completed).length;
    constellationCountEl.textContent = `Stars: ${completedCount}/${hiddenConstellations.length}`;

    const allAligned = rings.every((r) => Math.abs(normAngle(r.angle - r.target)) < 0.08);
    const allConstellations = completedCount === hiddenConstellations.length;
    const isSolved = allAligned && allConstellations;

    if (isSolved && !state.solved) {
      spawnRewardBurst(state.cx, state.cy, 64);
    }
    state.solved = isSolved;
    solvedBanner.classList.toggle("hidden", !isSolved);
  }

  // --- Botanical & Constellation Drawing ---

  function drawPressedFloraSymbol(x, y, idx, isAligned) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = isAligned ? "#ffe394" : "#8ff5d4";
    ctx.fillStyle = isAligned ? "rgba(255, 227, 148, 0.28)" : "rgba(143, 245, 212, 0.18)";
    ctx.lineWidth = 1.4;

    const kind = idx % 4;
    if (kind === 0) {
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(0, -12);
      ctx.stroke();
      for (let i = -8; i <= 6; i += 5) {
        ctx.beginPath();
        ctx.ellipse(-5, i, 5, 2, -0.4, 0, Math.PI * 2);
        ctx.ellipse(5, i, 5, 2, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (kind === 1) {
      for (let p = 0; p < 5; p++) {
        ctx.save();
        ctx.rotate((p / 5) * Math.PI * 2);
        ctx.beginPath();
        ctx.ellipse(0, -7, 3.2, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 2) {
      ctx.beginPath();
      ctx.moveTo(0, 11);
      ctx.quadraticCurveTo(-10, 0, 0, -11);
      ctx.quadraticCurveTo(10, 0, 0, 11);
      ctx.fill();
      ctx.stroke();
    } else {
      for (let p = 0; p < 4; p++) {
        ctx.save();
        ctx.rotate((p / 4) * Math.PI * 2 + Math.PI / 4);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -11);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -11, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawConstellation(x, y, idx, isAligned) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = isAligned ? "#ffe394" : "#9bd8ff";
    ctx.fillStyle = "#ffffff";
    ctx.lineWidth = 1.1;

    const patterns = [
      [[-8, -6], [0, -10], [8, -2], [2, 8]],
      [[-7, 6], [-2, -4], [5, -8], [8, 4]],
      [[0, -10], [-7, 0], [0, 8], [7, 0]],
      [[-8, -4], [0, 0], [8, -6], [4, 8]],
    ];
    const pts = patterns[idx % patterns.length];

    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p[0], p[1]);
      else ctx.lineTo(p[0], p[1]);
    });
    ctx.stroke();

    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawSigil(x, y, idx, isAligned) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = isAligned ? "#ffe394" : "rgba(255, 215, 140, 0.85)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.stroke();
    if (idx === 0) {
      ctx.fillStyle = "#ffe394";
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(5, 0);
      ctx.lineTo(0, 8);
      ctx.lineTo(-5, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHiddenConstellations() {
    const { cx, cy, maxR, time } = state;

    hiddenConstellations.forEach((c, cIdx) => {
      // Draw connected edges
      ctx.save();
      ctx.strokeStyle = c.completed ? "#ffe394" : c.color;
      ctx.lineWidth = c.completed ? 2.2 : 1.5;
      ctx.globalAlpha = c.completed ? 0.95 : 0.75;
      for (const [a, b] of c.connected) {
        const sA = c.stars[a];
        const sB = c.stars[b];
        ctx.beginPath();
        ctx.moveTo(cx + sA.rx * maxR, cy + sA.ry * maxR);
        ctx.lineTo(cx + sB.rx * maxR, cy + sB.ry * maxR);
        ctx.stroke();
      }
      ctx.restore();

      // Draw stars
      c.stars.forEach((s, sIdx) => {
        const sx = cx + s.rx * maxR;
        const sy = cy + s.ry * maxR;
        const isSelected =
          state.selectedStar &&
          state.selectedStar.cIdx === cIdx &&
          state.selectedStar.sIdx === sIdx;

        if (!c.discovered) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
          ctx.beginPath();
          ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
          ctx.fill();
          return;
        }

        const pulse = 0.75 + 0.25 * Math.sin(time * 3 + sIdx);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = c.completed ? "#ffe394" : c.color;
        ctx.globalAlpha = 0.35 * pulse;
        ctx.beginPath();
        ctx.arc(sx, sy, isSelected ? 10 : 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = isSelected ? "#ffe394" : "#ffffff";
        ctx.beginPath();
        ctx.arc(sx, sy, isSelected ? 3.8 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      });

      if (c.completed) {
        const anchor = c.stars[0];
        ctx.fillStyle = "#ffe394";
        ctx.font = "600 11px Segoe UI, sans-serif";
        ctx.fillText(c.name, cx + anchor.rx * maxR - 18, cy + anchor.ry * maxR - 10);
      }
    });
  }

  // --- Render Loop ---

  let lastTime = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    state.time = now * 0.001;

    // Update ebb & flood tide cycle
    state.tideTimer += dt;
    if (state.tideTimer >= state.tidePeriod) {
      state.tideTimer -= state.tidePeriod;
      state.tideDir *= -1;
      const isFlood = state.tideDir === 1;
      tideBadgeEl.textContent = isFlood ? "Flood ↻" : "Ebb ↺";
      tideBadgeEl.classList.toggle("flood", isFlood);
      tideBadgeEl.classList.toggle("ebb", !isFlood);
    }

    const { w, h, cx, cy, maxR } = state;
    ctx.clearRect(0, 0, w, h);

    // Distinct environmental lighting per phase (Flood: cyan-emerald, Ebb: amber-violet)
    const isFloodPhase = state.tideDir === 1;
    const bgGlow = ctx.createRadialGradient(cx, cy, maxR * 0.1, cx, cy, maxR * 1.3);
    if (state.solved) {
      bgGlow.addColorStop(0, "rgba(110, 255, 215, 0.24)");
    } else if (isFloodPhase) {
      bgGlow.addColorStop(0, "rgba(70, 220, 205, 0.14)");
      bgGlow.addColorStop(0.6, "rgba(15, 65, 80, 0.08)");
    } else {
      bgGlow.addColorStop(0, "rgba(255, 165, 105, 0.14)");
      bgGlow.addColorStop(0.6, "rgba(75, 30, 85, 0.1)");
    }
    bgGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = bgGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 1.3, 0, Math.PI * 2);
    ctx.fill();

    // Ambient phase particles (Flood: rising mist, Ebb: drifting embers)
    if (state.phaseParticles.length < 35) {
      state.phaseParticles.push({
        x: Math.random() * w,
        y: isFloodPhase ? h + 10 : -10,
        vx: (Math.random() - 0.5) * 18,
        vy: isFloodPhase ? -(18 + Math.random() * 28) : 18 + Math.random() * 28,
        r: 1.2 + Math.random() * 2.2,
        alpha: 0.25 + Math.random() * 0.45,
      });
    }
    ctx.save();
    for (let i = state.phaseParticles.length - 1; i >= 0; i--) {
      const pp = state.phaseParticles[i];
      pp.x += pp.vx * dt;
      pp.y += pp.vy * dt;
      if (pp.y < -20 || pp.y > h + 20) {
        state.phaseParticles.splice(i, 1);
        continue;
      }
      ctx.fillStyle = isFloodPhase
        ? `rgba(143, 245, 212, ${pp.alpha})`
        : `rgba(255, 190, 130, ${pp.alpha})`;
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, pp.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const activeCoupling = state.activeRing !== -1
      ? rings[state.activeRing].coupling
      : state.hoverRing !== -1
        ? rings[state.hoverRing].coupling
        : null;

    rings.forEach((ring, rIdx) => {
      const rIn = ring.innerRatio * maxR;
      const rOut = ring.outerRatio * maxR;
      const midR = (rIn + rOut) * 0.5;
      const isHovered = state.hoverRing === rIdx || state.activeRing === rIdx;
      const isLinked = activeCoupling && activeCoupling[rIdx] !== 0 && !isHovered;
      const isAligned = Math.abs(normAngle(ring.angle - ring.target)) < 0.08;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ring.angle);

      ctx.beginPath();
      ctx.arc(0, 0, rOut, 0, Math.PI * 2);
      ctx.arc(0, 0, rIn, 0, Math.PI * 2, true);
      ctx.fillStyle = ring.fill;
      ctx.fill();

      ctx.lineWidth = isHovered ? 2.6 : isLinked ? 2.0 : 1.4;
      ctx.strokeStyle = isAligned
        ? "rgba(255, 227, 148, 0.8)"
        : isLinked
          ? "rgba(143, 245, 212, 0.7)"
          : ring.stroke;
      ctx.stroke();

      for (let i = 0; i < SECTORS; i++) {
        const a = i * SECTOR_ANGLE - Math.PI / 2;
        const sx = Math.cos(a) * midR;
        const sy = Math.sin(a) * midR;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(a + Math.PI / 2);

        if (ring.type === "flora") {
          drawPressedFloraSymbol(0, 0, i, isAligned && i === 0);
        } else if (ring.type === "constellation") {
          drawConstellation(0, 0, i, isAligned && i === 0);
        } else {
          drawSigil(0, 0, i, isAligned && i === 0);
        }
        ctx.restore();
      }

      ctx.restore();
    });

    // Center core medallion
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, maxR * 0.19, 0, Math.PI * 2);
    ctx.fillStyle = "#0a1c22";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = state.solved ? "#ffe394" : "rgba(170, 235, 220, 0.45)";
    ctx.stroke();

    // Fixed top meridian indicator
    ctx.beginPath();
    ctx.moveTo(0, -maxR * 1.03);
    ctx.lineTo(-7, -maxR * 1.08);
    ctx.lineTo(7, -maxR * 1.08);
    ctx.closePath();
    ctx.fillStyle = state.solved ? "#ffe394" : "#8ff5d4";
    ctx.fill();

    // Meridian alignment beam
    ctx.strokeStyle = state.solved
      ? "rgba(255, 227, 148, 0.65)"
      : "rgba(143, 245, 212, 0.16)";
    ctx.lineWidth = state.solved ? 2.4 : 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, -maxR * 1.02);
    ctx.lineTo(0, -maxR * 0.19);
    ctx.stroke();

    // Outer tide current arcs showing Flood (CW) or Ebb (CCW) flow
    const isFlood = state.tideDir === 1;
    ctx.setLineDash([14, 18]);
    ctx.lineDashOffset = -state.time * 28 * state.tideDir;
    ctx.strokeStyle = isFlood
      ? "rgba(143, 245, 212, 0.32)"
      : "rgba(255, 197, 143, 0.36)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, maxR * 1.01, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Hidden constellations inside the center dome
    drawHiddenConstellations();

    // Magical sky portal (hidden until all puzzle conditions are satisfied)
    const targetPortal = state.solved ? 1 : 0;
    state.portalProgress += (targetPortal - state.portalProgress) * Math.min(1, dt * 3.5);
    if (state.portalProgress > 0.01) {
      const pR = maxR * 0.175 * state.portalProgress;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.globalCompositeOperation = "lighter";

      // Swirling astral core
      const pGrad = ctx.createRadialGradient(0, 0, pR * 0.1, 0, 0, pR * 1.3);
      pGrad.addColorStop(0, "rgba(255, 245, 200, 0.95)");
      pGrad.addColorStop(0.45, "rgba(110, 245, 225, 0.65)");
      pGrad.addColorStop(0.8, "rgba(130, 175, 255, 0.25)");
      pGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(0, 0, pR * 1.3, 0, Math.PI * 2);
      ctx.fill();

      // Counter-rotating glowing portal rings
      for (let k = 0; k < 3; k++) {
        ctx.save();
        ctx.rotate(state.time * (k % 2 === 0 ? 1.4 : -1.9) + k);
        ctx.strokeStyle = k === 0 ? "#ffe394" : k === 1 ? "#8ff5d4" : "#9bd8ff";
        ctx.lineWidth = 1.6;
        ctx.setLineDash([8 + k * 4, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, pR * (0.55 + k * 0.2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Spawn & update orbiting portal particles
      if (state.portalParticles.length < 36) {
        state.portalParticles.push({
          angle: Math.random() * Math.PI * 2,
          radius: pR * (0.35 + Math.random() * 0.85),
          speed: 1.5 + Math.random() * 2.2,
          size: 1.2 + Math.random() * 2,
        });
      }
      for (const pp of state.portalParticles) {
        pp.angle += pp.speed * dt;
        const px = Math.cos(pp.angle) * pp.radius * state.portalProgress;
        const py = Math.sin(pp.angle) * pp.radius * state.portalProgress;
        ctx.fillStyle = "rgba(220, 255, 245, 0.85)";
        ctx.beginPath();
        ctx.arc(px, py, pp.size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // Dangerous floating spores moving across the puzzle area
    if (state.dangerSpores.length < 18 && !state.solved) {
      const fromLeft = Math.random() < 0.5;
      const angle = (Math.random() - 0.5) * 1.4 + (fromLeft ? 0 : Math.PI);
      const speed = 35 + Math.random() * 55;
      state.dangerSpores.push({
        x: fromLeft ? -15 : w + 15,
        y: Math.random() * h,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 6 + Math.random() * 5,
        phase: Math.random() * Math.PI * 2,
      });
    }

    let hitSpore = false;
    ctx.save();
    for (let i = state.dangerSpores.length - 1; i >= 0; i--) {
      const ds = state.dangerSpores[i];
      ds.x += ds.vx * dt;
      ds.y += ds.vy * dt;

      if (ds.x < -40 || ds.x > w + 40 || ds.y < -40 || ds.y > h + 40) {
        state.dangerSpores.splice(i, 1);
        continue;
      }

      if (
        state.pointer.active &&
        !state.solved &&
        Math.hypot(ds.x - state.pointer.x, ds.y - state.pointer.y) < ds.r + 10
      ) {
        hitSpore = true;
      }

      const pulse = 0.75 + 0.25 * Math.sin(state.time * 4 + ds.phase);
      ctx.fillStyle = `rgba(255, 77, 109, ${0.28 * pulse})`;
      ctx.beginPath();
      ctx.arc(ds.x, ds.y, ds.r * 1.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ff4d6d";
      ctx.beginPath();
      ctx.arc(ds.x, ds.y, ds.r * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (hitSpore) {
      state.contamination = Math.min(100, state.contamination + 42 * dt);
      if (state.contamination >= 100) {
        state.contamination = 0;
        scrambleRings();
      }
    } else {
      state.contamination = Math.max(0, state.contamination - 8 * dt);
    }
    const contamPct = Math.round(state.contamination);
    contaminationFill.style.width = `${contamPct}%`;
    contaminationPct.textContent = `${contamPct}%`;

    // Reward particles
    if (state.rewardParticles.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = state.rewardParticles.length - 1; i >= 0; i--) {
        const p = state.rewardParticles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.97;
        p.vy *= 0.97;
        p.life -= 0.55 * dt;
        if (p.life <= 0) {
          state.rewardParticles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.col;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    requestAnimationFrame(render);
  }

  // --- Mouse / Pointer Controls ---

  function getRingAt(x, y) {
    const dx = x - state.cx;
    const dy = y - state.cy;
    const dist = Math.hypot(dx, dy) / state.maxR;
    for (let i = 0; i < rings.length; i++) {
      if (dist >= rings[i].innerRatio && dist <= rings[i].outerRatio) {
        return i;
      }
    }
    return -1;
  }

  function getDiscoveredStarAt(x, y) {
    for (let cIdx = 0; cIdx < hiddenConstellations.length; cIdx++) {
      const c = hiddenConstellations[cIdx];
      if (!c.discovered) continue;
      for (let sIdx = 0; sIdx < c.stars.length; sIdx++) {
        const sx = state.cx + c.stars[sIdx].rx * state.maxR;
        const sy = state.cy + c.stars[sIdx].ry * state.maxR;
        if (Math.hypot(x - sx, y - sy) < 14) {
          return { cIdx, sIdx };
        }
      }
    }
    return null;
  }

  function tryConnectStars(a, b) {
    if (a.cIdx !== b.cIdx || a.sIdx === b.sIdx) return;
    const c = hiddenConstellations[a.cIdx];
    const hasEdge = c.edges.some(
      ([u, v]) => (u === a.sIdx && v === b.sIdx) || (u === b.sIdx && v === a.sIdx)
    );
    const already = c.connected.some(
      ([u, v]) => (u === a.sIdx && v === b.sIdx) || (u === b.sIdx && v === a.sIdx)
    );
    if (hasEdge && !already) {
      c.connected.push([a.sIdx, b.sIdx]);
      if (c.connected.length === c.edges.length) {
        c.completed = true;
        spawnRewardBurst(
          state.cx + c.stars[0].rx * state.maxR,
          state.cy + c.stars[0].ry * state.maxR,
          40
        );
      }
      updateAlignment();
    }
  }

  canvas.addEventListener("pointerdown", (e) => {
    const starHit = getDiscoveredStarAt(e.clientX, e.clientY);
    if (starHit) {
      if (state.selectedStar) {
        tryConnectStars(state.selectedStar, starHit);
        state.selectedStar = null;
      } else {
        state.selectedStar = starHit;
      }
      return;
    }

    state.selectedStar = null;
    const idx = getRingAt(e.clientX, e.clientY);
    if (idx !== -1) {
      state.activeRing = idx;
      state.dragStartAngle = Math.atan2(e.clientY - state.cy, e.clientX - state.cx);
      state.startAngles = rings.map((r) => r.angle);
      canvas.classList.add("dragging");
      canvas.setPointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    state.pointer.x = e.clientX;
    state.pointer.y = e.clientY;
    state.pointer.active = true;

    if (state.activeRing !== -1) {
      const currentAngle = Math.atan2(e.clientY - state.cy, e.clientX - state.cx);
      const speedMult = state.tideDir === 1 ? 1.0 : -1.5;
      const delta = (currentAngle - state.dragStartAngle) * speedMult;
      const coup = rings[state.activeRing].coupling;
      for (let i = 0; i < rings.length; i++) {
        rings[i].angle = state.startAngles[i] + delta * coup[i];
      }
      updateAlignment();
    } else {
      state.hoverRing = getRingAt(e.clientX, e.clientY);
    }
  });

  function endDrag() {
    if (state.activeRing !== -1) {
      let moved = false;
      for (let i = 0; i < rings.length; i++) {
        const snapped = Math.round(rings[i].angle / SECTOR_ANGLE) * SECTOR_ANGLE;
        if (Math.abs(snapped - state.startAngles[i]) > 0.05) {
          moved = true;
        }
        rings[i].angle = snapped;
      }
      if (moved) state.moves += 1;
      state.activeRing = -1;
      canvas.classList.remove("dragging");
      updateAlignment();
    }
  }

  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointerleave", () => {
    state.pointer.active = false;
  });

  btnScramble.addEventListener("click", scrambleRings);
  btnSolve.addEventListener("click", () => {
    for (const r of rings) r.angle = r.target;
    for (const c of hiddenConstellations) {
      c.discovered = true;
      c.connected = [...c.edges];
      c.completed = true;
    }
    updateAlignment();
  });

  window.addEventListener("resize", resize);

  resize();
  scrambleRings();
  requestAnimationFrame(render);
})();
