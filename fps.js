// ---------------------------------------------------------------------------
// 第一人称漫游：WASD 移动、鼠标视角、F 开关门、Q 切换楼层
// 全部使用模型的平面坐标（X 东、Z 南），渲染时再加根节点偏移。
// ---------------------------------------------------------------------------
import * as THREE from 'three';

const OFFSET_X = -9;
const OFFSET_Z = -10.95;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createFps({ camera, canvas, body, world, onEnter, onExit }) {
  const nav = world.nav;
  const hud = document.getElementById('fpsHud');
  const floorEl = document.getElementById('fpsFloor');
  const locEl = document.getElementById('fpsLocation');
  const promptEl = document.getElementById('fpsPrompt');
  const promptText = document.getElementById('fpsPromptText');
  const exitBtn = document.getElementById('fpsExit');

  let active = false;
  let locked = false;
  let wasLocked = false;
  // 楼层编号与 nav 一致：1 = 一层，2 = 二层
  let level = 1;
  let x = nav.start[1][0];
  let z = nav.start[1][1];
  let yaw = nav.start[1][2] || 0;
  let pitch = 0;
  let feet = nav.floorAt(x, z, 1);
  let targetY = feet;
  const keys = new Set();
  const savedPos = { 1: [...nav.start[1]], 2: [...nav.start[2]] };
  let nearestDoor = null;
  let promptKey = '';
  let locKey = '';

  function inRect(px, pz, r) {
    return px >= r.x1 && px <= r.x2 && pz >= r.z1 && pz <= r.z2;
  }

  function collides(px, pz, floorY) {
    const r = nav.radius;
    const yLo = floorY + 0.25;
    const yHi = floorY + 1.55;
    for (const c of nav.colliders) {
      if (!c.active) continue;
      if (c.maxY <= yLo || c.minY >= yHi) continue;
      const nx = Math.max(c.minX, Math.min(px, c.maxX));
      const nz = Math.max(c.minZ, Math.min(pz, c.maxZ));
      const dx = px - nx;
      const dz = pz - nz;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  function standAt(px, pz) {
    const fy = nav.floorAt(px, pz, level);
    if (fy === null) return null;
    if (collides(px, pz, fy)) return null;
    return fy;
  }

  function regionName() {
    const list = nav.regions[level] || [];
    for (const r of list) {
      if (inRect(x, z, r)) return r.name;
    }
    return level === 2 ? '二层' : '场地';
  }

  function updateCamera() {
    camera.position.set(x + OFFSET_X, feet + nav.eyeHeight, z + OFFSET_Z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }

  function updateHud(force = false) {
    if (!floorEl) return;
    const loc = regionName();
    const key = `${level}|${loc}`;
    if (force || key !== locKey) {
      locKey = key;
      floorEl.textContent = level === 1 ? '1F' : '2F';
      if (locEl) locEl.textContent = loc;
    }
  }

  function updatePrompt() {
    if (!promptEl) return;
    const yy = feet;
    let best = null;
    let bestD = 2.3;
    for (const d of nav.doors) {
      if (Math.abs(d.baseY - yy) > 1.25) continue;
      const cx = d.axis === 'x' ? d.c : d.at;
      const cz = d.axis === 'x' ? d.at : d.c;
      const dist = Math.hypot(cx - x, cz - z);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    nearestDoor = best;
    let key = '';
    if (best) key = `${best.label}|${best.target}|${level}`;
    if (key !== promptKey) {
      promptKey = key;
      promptEl.classList.toggle('is-on', !!best);
      if (best && promptText) promptText.textContent = `${best.target ? '关闭' : '打开'} · ${best.label}`;
    }
  }

  function requestLock() {
    if (!canvas.requestPointerLock || locked) return;
    try {
      const p = canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (err) {
      // 浏览器不支持或暂时无法锁定时仍可先用 WASD；点击画面再试
    }
  }

  function enter() {
    if (active) return;
    if (onEnter) onEnter();
    active = true;
    level = 1;
    x = nav.start[1][0];
    z = nav.start[1][1];
    yaw = nav.start[1][2] || 0;
    pitch = 0;
    feet = nav.floorAt(x, z, 1);
    targetY = feet;
    savedPos[1] = [...nav.start[1]];
    savedPos[2] = [...nav.start[2]];
    keys.clear();
    nearestDoor = null;
    promptKey = '';
    locKey = '';
    body.classList.add('fp-mode');
    body.classList.remove('fp-locked');
    if (hud) {
      hud.classList.add('is-on');
      hud.setAttribute('aria-hidden', 'false');
    }
    camera.rotation.order = 'YXZ';
    updateCamera();
    updateHud(true);
    updatePrompt();
    saveDirty();
    requestLock();
  }

  function exit() {
    if (!active) return;
    active = false;
    keys.clear();
    body.classList.remove('fp-mode', 'fp-locked');
    if (hud) {
      hud.setAttribute('aria-hidden', 'true');
      hud.classList.remove('is-on');
    }
    if (promptEl) promptEl.classList.remove('is-on');
    if (document.pointerLockElement === canvas) {
      try {
        document.exitPointerLock();
      } catch (err) {
        // ignore
      }
    }
    locked = false;
    wasLocked = false;
    if (onExit) onExit();
  }

  function saveDirty() {
    savedPos[level] = [x, z, yaw];
  }

  function switchFloor() {
    saveDirty();
    level = level === 1 ? 2 : 1;
    const p = savedPos[level] || nav.start[level];
    const s = p && nav.floorAt(p[0], p[1], level) !== null ? p : nav.start[level];
    x = s[0];
    z = s[1];
    yaw = s[2] || 0;
    pitch = 0;
    feet = nav.floorAt(x, z, level);
    targetY = feet;
    updateCamera();
    updateHud(true);
    updatePrompt();
  }

  function handleKey(ev) {
    if (!active) return;
    const code = ev.code || '';
    const match = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyF', 'KeyQ', 'Escape'];
    if (!match.includes(code)) return;
    ev.preventDefault();
    if (code === 'Escape') {
      exit();
      return;
    }
    if (ev.repeat) return;
    if (code === 'KeyF') {
      if (nearestDoor) {
        world.toggleDoor(nearestDoor);
        updatePrompt();
      }
      return;
    }
    if (code === 'KeyQ') {
      switchFloor();
      return;
    }
    keys.add(code);
  }

  function onKeyUp(ev) {
    if (ev.code) keys.delete(ev.code);
  }

  function onMouseMove(ev) {
    if (!active || document.pointerLockElement !== canvas) return;
    yaw -= (ev.movementX || 0) * 0.0022;
    pitch -= (ev.movementY || 0) * 0.0022;
    pitch = clamp(pitch, -1.25, 1.25);
  }

  function onPointerLockChange() {
    const isLocked = document.pointerLockElement === canvas;
    if (isLocked) {
      locked = true;
      wasLocked = true;
      body.classList.add('fp-locked');
    } else {
      const had = wasLocked;
      locked = false;
      wasLocked = false;
      body.classList.remove('fp-locked');
      if (active && had) exit();
      else if (active) {
        // 指针锁定尚未成功：保持漫游，提示点击画面
        body.classList.remove('fp-locked');
      }
    }
  }

  function update(dt) {
    if (!active) return;
    const step = Math.min(0.06, dt || 0.016);
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    if (f || s) {
      const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4.4 : 2.15;
      const len = Math.hypot(f, s) || 1;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const dx = ((fwdX * f + rightX * s) / len) * speed * step;
      const dz = ((fwdZ * f + rightZ * s) / len) * speed * step;

      const fx = standAt(x + dx, z);
      if (fx !== null) {
        x += dx;
        targetY = fx;
      }
      const fz = standAt(x, z + dz);
      if (fz !== null) {
        z += dz;
        targetY = fz;
      }
    }
    // 地面高度平滑过渡（门厅 / 庭院 / 场地之间的小高差）
    feet += (targetY - feet) * Math.min(1, step * 13);
    updateCamera();
    updateHud();
    updatePrompt();
    // 在锁定状态变化时也刷新 body class
    if (document.pointerLockElement === canvas) {
      if (!locked) {
        locked = true;
        wasLocked = true;
        body.classList.add('fp-locked');
      }
    }
  }

  // ------------------------------------------------------------ 事件
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', () => {
    // 锁定失败时保留 WASD 漫游，提示点击画面重试
    body.classList.remove('fp-locked');
  });
  document.addEventListener('mousemove', onMouseMove);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => keys.clear());
  canvas.addEventListener('click', () => {
    if (active && !locked) requestLock();
  });
  if (exitBtn) exitBtn.addEventListener('click', () => exit());

  return {
    enter,
    exit,
    update,
    handleKey,
    isActive: () => active,
    // 调试 / 测试用
    debug: {
      state: () => ({ active, level, x, z, yaw, pitch, feet, locked, nearest: nearestDoor ? nearestDoor.label : null }),
      teleport(px, pz, newLevel = level, newYaw = yaw) {
        level = newLevel;
        x = px;
        z = pz;
        yaw = newYaw;
        pitch = 0;
        feet = nav.floorAt(px, pz, level);
        targetY = feet;
        updateCamera();
        updateHud(true);
        updatePrompt();
      },
      toggleNearest() {
        if (nearestDoor) world.toggleDoor(nearestDoor);
      },
      // 离线快进（测试用）：按键组合 + 固定步长，不依赖真实帧率
      simulate(seconds, codes = []) {
        keys.clear();
        for (const c of codes) keys.add(c);
        const n = Math.max(1, Math.round(seconds / 0.016));
        for (let i = 0; i < n; i++) update(0.016);
        keys.clear();
      },
    },
  };
}
