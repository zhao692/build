// ---------------------------------------------------------------------------
// 页面控制：渲染、镜头、时间轴、标注、面板与交互
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { STAGES, TOTAL, CAMERA_PRESETS, HOTSPOTS, PHOTOS } from './content.js';
import { buildWorld } from './model.js';
import { createFps } from './fps.js';
import './style.css';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const pad2 = (n) => String(n).padStart(2, '0');
const fmtTime = (t) => {
  const s = Math.round(t);
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`;
};
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function stageAtTime(t) {
  for (let i = 0; i < STAGES.length; i++) {
    if (t < STAGES[i].end - 1e-6) return i;
  }
  return STAGES.length - 1;
}

// 竖屏 / 窄屏时，把镜头按比例拉远，保证建筑完整入画
function scaleView(view, factor) {
  const [tx, ty, tz] = view.target;
  return {
    pos: [tx + (view.pos[0] - tx) * factor, ty + (view.pos[1] - ty) * factor, tz + (view.pos[2] - tz) * factor],
    target: [tx, ty, tz],
  };
}

function viewForPreset(preset) {
  const aspect = window.innerWidth / window.innerHeight;
  if (aspect >= 1.25) return preset;
  return scaleView(preset, Math.min(2.0, 1.25 / Math.max(aspect, 0.55)));
}

function init() {
  const canvas = $('#scene');
  const body = document.body;
  const hero = {
    root: $('#hero'),
    index: $('#heroIndex'),
    total: $('#heroTotal'),
    en: $('#heroEn'),
    title: $('#heroTitle'),
    desc: $('#heroDesc'),
    facts: $('#heroFacts'),
  };

  // ------------------------------------------------------------ renderer
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    body.classList.add('fatal');
    const msg = $('#curtainMsg');
    if (msg) msg.textContent = '当前浏览器未能启用 WebGL，请换用最新版 Chrome / Edge，并打开硬件加速后再试。';
    console.error(err);
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.1, 220);
  const startView = scaleView(viewForPreset(CAMERA_PRESETS.hero), 1.15);
  camera.position.fromArray(startView.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.8;
  controls.panSpeed = 0.8;
  controls.screenSpacePanning = true;
  controls.minDistance = 8;
  controls.maxDistance = 140;
  controls.minPolarAngle = 0.06;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.fromArray(startView.target);
  controls.autoRotate = false;
  controls.autoRotateSpeed = 0.55;
  controls.update();

  const world = buildWorld({ scene, renderer });

  // ------------------------------------------------------------ state
  let time = TOTAL;
  let playing = false;
  let cameraFollow = false;
  let stageIdx = STAGES.length - 1;
  let labelsOn = window.innerWidth >= 900;
  let nightOn = false;
  let nightMix = 0;
  let nightTarget = 0;
  let autoRotateOn = false;
  let tween = null;
  let fps = null;
  let savedFps = null;
  let lastTs = performance.now();
  let hintDismissed = false;
  let lastAspect = window.innerWidth / window.innerHeight;

  // ------------------------------------------------------------ timeline DOM
  const stageLabelsEl = $('#stageLabels');
  const track = $('#track');
  const trackFill = $('#trackFill');
  const scrub = $('#scrub');
  const playBtn = $('#playBtn');
  const timeStage = $('#timeStage');
  const timeLabel = $('#timeLabel');
  const heroIndex = $('#heroIndex');

  const labelBtns = STAGES.map((s, i) => {
    const b = document.createElement('button');
    b.className = 'stage-label';
    b.type = 'button';
    b.dataset.stage = String(i);
    b.style.flexGrow = String(s.duration);
    b.setAttribute('aria-label', `跳转到阶段 ${s.no} ${s.name}`);
    b.innerHTML = `<span class="stage-no">${s.no}</span><span class="stage-name">${s.name}</span>`;
    b.addEventListener('click', () => jumpToStage(i));
    stageLabelsEl.appendChild(b);
    return b;
  });
  STAGES.slice(0, -1).forEach((s) => {
    const tick = document.createElement('span');
    tick.className = 'track-tick';
    tick.style.left = `${(s.end / TOTAL) * 100}%`;
    track.appendChild(tick);
  });

  // ------------------------------------------------------------ hotspots
  const hotspotLayer = $('#hotspots');
  const hotspotEls = HOTSPOTS.map((h, i) => {
    const el = document.createElement('div');
    el.className = 'hotspot is-hidden';
    el.dataset.id = h.id;
    el.innerHTML = `
      <button class="hotspot-dot" type="button" aria-label="查看标注：${h.label}"><span class="hotspot-pulse"></span></button>
      <button class="hotspot-label" type="button">${pad2(i + 1)}&nbsp; ${h.label}</button>
      <div class="hotspot-card" role="dialog" aria-label="${h.label}">
        <button class="hotspot-close" type="button" aria-label="关闭标注">×</button>
        <h4>${h.label}</h4>
        <p>${h.text}</p>
      </div>`;
    const toggle = (ev) => {
      ev.stopPropagation();
      const wasOpen = el.classList.contains('open');
      hotspotEls.forEach((o) => o.el.classList.remove('open'));
      if (!wasOpen) el.classList.add('open');
    };
    $('.hotspot-dot', el).addEventListener('click', toggle);
    $('.hotspot-label', el).addEventListener('click', toggle);
    $('.hotspot-card', el).addEventListener('pointerdown', (ev) => ev.stopPropagation());
    $('.hotspot-close', el).addEventListener('click', (ev) => {
      ev.stopPropagation();
      el.classList.remove('open');
    });
    hotspotLayer.appendChild(el);
    return {
      ...h,
      el,
      threshold: STAGES[h.minStage].start + STAGES[h.minStage].duration * 0.72,
    };
  });
  const closeHotspotCards = () => hotspotEls.forEach((h) => h.el.classList.remove('open'));

  // ------------------------------------------------------------ stage copy
  function renderStageInfo(i, animate = true) {
    const s = STAGES[i];
    hero.index.textContent = s.no;
    hero.en.textContent = s.en;
    hero.title.textContent = s.name;
    hero.desc.textContent = s.desc;
    hero.facts.innerHTML = s.facts
      .map(([k, v]) => `<div class="fact"><dt>${k}</dt><dd>${v}</dd></div>`)
      .join('');
    labelBtns.forEach((b, idx) => {
      b.classList.toggle('is-active', idx === i);
      b.classList.toggle('is-done', idx < i);
      if (idx === i) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    timeStage.textContent = pad2(i + 1);
    if (animate && !reduceMotion && hero.root.animate) {
      hero.root.animate(
        [
          { opacity: 0, transform: 'translateY(10px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' }
      );
    }
  }

  // ------------------------------------------------------------ camera
  function flyTo(basePreset, duration = 1.35) {
    if (!basePreset) return;
    const preset = viewForPreset(basePreset);
    if (reduceMotion) {
      camera.position.fromArray(preset.pos);
      controls.target.fromArray(preset.target);
      controls.update();
      return;
    }
    tween = {
      fromPos: camera.position.clone(),
      fromTarget: controls.target.clone(),
      toPos: new THREE.Vector3().fromArray(preset.pos),
      toTarget: new THREE.Vector3().fromArray(preset.target),
      t: 0,
      dur: duration,
    };
    controls.autoRotate = false;
  }

  controls.addEventListener('start', () => {
    cameraFollow = false;
    if (tween) {
      tween = null;
      controls.autoRotate = autoRotateOn && !reduceMotion;
    }
    dismissHint();
  });

  // ------------------------------------------------------------ UI sync
  function updateTimelineUI() {
    const pct = clamp(time / TOTAL, 0, 1);
    trackFill.style.width = `${pct * 100}%`;
    scrub.value = String(Math.round(pct * 1000));
    scrub.style.setProperty('--pct', `${pct * 100}%`);
    timeLabel.textContent = fmtTime(time);
    scrub.setAttribute('aria-valuetext', `${STAGES[stageIdx].name}，${fmtTime(time)}`);
  }

  function setTime(t, opts = {}) {
    time = clamp(t, 0, TOTAL);
    world.applyTime(time);
    const idx = stageAtTime(time);
    if (idx !== stageIdx || opts.forceInfo) {
      stageIdx = idx;
      renderStageInfo(idx, !opts.instant);
    }
    updateTimelineUI();
    if (opts.fly) flyTo(STAGES[idx].camera, 1.4);
  }

  function setPlaying(v) {
    playing = v;
    body.classList.toggle('is-playing', v);
    playBtn.setAttribute('aria-label', v ? '暂停生成过程' : '播放生成过程');
    playBtn.title = v ? '暂停' : '播放生成过程';
    playBtn.classList.toggle('is-on', v);
  }

  function jumpToStage(i) {
    setPlaying(false);
    cameraFollow = false;
    closeHotspotCards();
    const target = i === STAGES.length - 1 ? TOTAL : STAGES[i].end - 0.0002;
    setTime(target);
    flyTo(STAGES[i].camera, 1.5);
  }

  function dismissHint() {
    if (hintDismissed) return;
    hintDismissed = true;
    const hint = $('#hint');
    if (hint) hint.classList.add('is-hidden');
  }

  // ------------------------------------------------------------ controls: play / scrub
  playBtn.addEventListener('click', () => {
    if (playing) {
      setPlaying(false);
      cameraFollow = false;
      return;
    }
    if (time >= TOTAL - 0.03) {
      stageIdx = 0;
      setTime(0, { forceInfo: true });
      flyTo(STAGES[0].camera, 1.25);
    }
    setPlaying(true);
    cameraFollow = true;
    dismissHint();
  });

  scrub.addEventListener('input', () => {
    if (playing) setPlaying(false);
    cameraFollow = false;
    closeHotspotCards();
    dismissHint();
    setTime((Number(scrub.value) / 1000) * TOTAL);
  });
  scrub.addEventListener('pointerdown', () => {
    if (playing) setPlaying(false);
    cameraFollow = false;
    closeHotspotCards();
  });

  // ------------------------------------------------------------ top bar / panel
  $('#resetBtn').addEventListener('click', () => {
    cameraFollow = false;
    flyTo(CAMERA_PRESETS.hero, 1.4);
  });

  const nightBtn = $('#nightBtn');
  nightBtn.addEventListener('click', () => {
    nightOn = !nightOn;
    nightTarget = nightOn ? 1 : 0;
    body.classList.toggle('night', nightOn);
    nightBtn.classList.toggle('is-on', nightOn);
    nightBtn.setAttribute('aria-pressed', String(nightOn));
    const label = $('.btn-label', nightBtn);
    if (label) label.textContent = nightOn ? '日景' : '暮色';
  });

  const rotateBtn = $('#rotateBtn');
  rotateBtn.addEventListener('click', () => {
    autoRotateOn = !autoRotateOn;
    controls.autoRotate = autoRotateOn && !tween && !reduceMotion;
    rotateBtn.classList.toggle('is-on', autoRotateOn);
    rotateBtn.setAttribute('aria-pressed', String(autoRotateOn));
    dismissHint();
  });

  const labelBtn = $('#labelsBtn');
  function setLabels(v) {
    labelsOn = v;
    labelBtn.classList.toggle('is-on', v);
    labelBtn.setAttribute('aria-pressed', String(v));
    hotspotLayer.classList.toggle('labels-off', !v);
    if (!v) closeHotspotCards();
  }
  labelBtn.addEventListener('click', () => setLabels(!labelsOn));
  setLabels(labelsOn);

  $$('.view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.view;
      cameraFollow = false;
      flyTo(CAMERA_PRESETS[key], 1.45);
      $$('.view-btn').forEach((b) => b.classList.toggle('is-current', b === btn));
      dismissHint();
    });
  });

  // 剖切
  const cutSlider = $('#cut');
  const cutOut = $('#cutOut');
  function onCut() {
    const v = Number(cutSlider.value);
    world.setCut(v);
    cutOut.textContent = v >= 7.9 ? '关闭' : `${v.toFixed(1)} m`;
    cutOut.classList.toggle('is-off', v >= 7.9);
    cutSlider.style.setProperty('--pct', `${clamp(((v - 0.8) / 7.2) * 100, 0, 100)}%`);
  }
  cutSlider.addEventListener('input', onCut);
  onCut();

  // 移动端面板
  const panelToggle = $('#panelToggle');
  let closePanel = () => body.classList.remove('panel-open');
  function setPanelOpen(open) {
    body.classList.toggle('panel-open', open);
    panelToggle.setAttribute('aria-expanded', String(open));
    panelToggle.setAttribute('aria-label', open ? '关闭视图面板' : '打开视图面板');
    panelToggle.title = open ? '关闭视图面板' : '打开视图面板';
  }
  closePanel = () => setPanelOpen(false);
  panelToggle.addEventListener('click', () => setPanelOpen(!body.classList.contains('panel-open')));
  const panelScrim = $('#panelScrim');
  if (panelScrim) panelScrim.addEventListener('click', () => setPanelOpen(false));
  const panelClose = $('#panelClose');
  if (panelClose) panelClose.addEventListener('click', () => setPanelOpen(false));

  // ------------------------------------------------------------ 参考照片
  const photoGrid = $('#photoGrid');
  const planGrid = $('#planGrid');
  PHOTOS.forEach((p, i) => {
    const fig = document.createElement('figure');
    fig.className = `photo${p.plan ? ' photo-plan' : ''}${p.tall ? ' photo-tall' : ''}`;
    fig.innerHTML = `
      <a href="${p.src}" target="_blank" rel="noopener" aria-label="打开原图：${p.title}">
        <img src="${p.src}" alt="${p.title}" loading="lazy" />
        <span class="photo-tag">${p.tag}</span>
      </a>
      <figcaption><strong>${pad2(i + 1)} · ${p.title}</strong><span>${p.note}</span></figcaption>`;
    (p.plan ? planGrid : photoGrid).appendChild(fig);
  });
  const photoModal = $('#photoModal');
  const photosBtn = $('#photosBtn');
  let lastFocus = null;
  function openModal() {
    lastFocus = document.activeElement;
    body.classList.add('modal-open');
    photoModal.classList.add('is-open');
    photoModal.setAttribute('aria-hidden', 'false');
    const close = $('.modal-close', photoModal);
    if (close) close.focus();
  }
  function closeModal() {
    body.classList.remove('modal-open');
    photoModal.classList.remove('is-open');
    photoModal.setAttribute('aria-hidden', 'true');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  photosBtn.addEventListener('click', openModal);
  $$('[data-close]', photoModal).forEach((el) => el.addEventListener('click', closeModal));

  // 画布点击：收起标注卡片与移动端面板
  canvas.addEventListener('pointerdown', () => {
    if (fps && fps.isActive()) return;
    closeHotspotCards();
    if (window.innerWidth <= 980) closePanel();
  });

  // ------------------------------------------------------------ 第一人称漫游
  const walkBtn = $('#walkBtn');
  fps = createFps({
    camera,
    canvas,
    body,
    world,
    onEnter() {
      savedFps = {
        pos: camera.position.clone(),
        target: controls.target.clone(),
        fov: camera.fov,
        near: camera.near,
        autoRotate: autoRotateOn,
      };
      if (playing) setPlaying(false);
      cameraFollow = false;
      if (tween) tween = null;
      closeHotspotCards();
      closePanel();
      dismissHint();
      if (time < TOTAL - 0.001) setTime(TOTAL, { forceInfo: true });
      if (Number(cutSlider.value) < 7.9) {
        cutSlider.value = '8';
        onCut();
      }
      controls.enabled = false;
      controls.autoRotate = false;
      camera.fov = 68;
      camera.near = 0.05;
      camera.updateProjectionMatrix();
    },
    onExit() {
      if (!savedFps) return;
      camera.fov = savedFps.fov;
      camera.near = savedFps.near;
      camera.updateProjectionMatrix();
      camera.rotation.order = 'XYZ';
      camera.position.copy(savedFps.pos);
      controls.target.copy(savedFps.target);
      autoRotateOn = savedFps.autoRotate;
      controls.autoRotate = autoRotateOn && !reduceMotion;
      controls.enabled = true;
      controls.update();
      savedFps = null;
    },
  });
  if (walkBtn) {
    walkBtn.addEventListener('click', () => {
      if (fps.isActive()) fps.exit();
      else fps.enter();
    });
  }

  // 键盘
  window.addEventListener('keydown', (ev) => {
    if (fps && fps.isActive()) {
      fps.handleKey(ev);
      return;
    }
    const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (ev.key === 'Escape') {
      if (photoModal.classList.contains('is-open')) closeModal();
      else {
        closePanel();
        closeHotspotCards();
      }
      return;
    }
    if (photoModal.classList.contains('is-open')) return;
    if (ev.key === ' ' && !typing && tag !== 'button' && tag !== 'a') {
      ev.preventDefault();
      playBtn.click();
      return;
    }
    if ((ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && !typing) {
      ev.preventDefault();
      if (playing) setPlaying(false);
      cameraFollow = false;
      setTime(time + (ev.key === 'ArrowRight' ? 0.25 : -0.25));
    }
  });

  // ------------------------------------------------------------ resize
  function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / h;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    if (w > 980) closePanel();
    // 横竖屏切换时重新取景，避免建筑被裁掉
    if (fps && fps.isActive()) return;
    if (Math.abs(aspect - lastAspect) > 0.28) {
      lastAspect = aspect;
      lastTs = performance.now();
      flyTo(STAGES[stageIdx].camera, 1.0);
    }
  }
  window.addEventListener('resize', onResize);

  // ------------------------------------------------------------ hint
  const hint = $('#hint');
  window.setTimeout(() => {
    if (!hintDismissed && hint) hint.classList.add('is-hidden');
  }, 9000);

  // ------------------------------------------------------------ 主循环
  const compassArrow = $('#compassArrow');
  const tmpV = new THREE.Vector3();
  const easeInOut = smooth;

  function updateHotspots() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const hs of hotspotEls) {
      const sideOK =
        hs.side === 'south'
          ? camera.position.z > 4
          : hs.side === 'north'
            ? camera.position.z < -1
            : hs.side === 'west'
              ? camera.position.x < -2
              : hs.side === 'east'
                ? camera.position.x > 2
                : true;
      const show =
        labelsOn &&
        sideOK &&
        time >= hs.threshold &&
        !body.classList.contains('modal-open');
      if (!show) {
        hs.el.classList.add('is-hidden');
        continue;
      }
      tmpV.set(hs.pos[0], hs.pos[1], hs.pos[2]).project(camera);
      const visible =
        tmpV.z > -1 && tmpV.z < 1 && Math.abs(tmpV.x) < 1.06 && Math.abs(tmpV.y) < 1.06;
      hs.el.classList.toggle('is-hidden', !visible);
      if (visible) {
        const x = (tmpV.x * 0.5 + 0.5) * w;
        const y = (-tmpV.y * 0.5 + 0.5) * h;
        hs.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        hs.el.classList.toggle('flip-x', x > w - 350);
        hs.el.classList.toggle('flip-y', y > h - 300);
      }
    }
  }

  function updateCompass() {
    if (!compassArrow) return;
    const dx = camera.position.x - controls.target.x;
    const dz = camera.position.z - controls.target.z;
    const deg = (-Math.atan2(dx, dz) * 180) / Math.PI;
    compassArrow.style.transform = `rotate(${deg.toFixed(1)}deg)`;
  }

  function frame(ts) {
    const rawDt = Math.min(0.25, Math.max(0, (ts - lastTs) / 1000));
    const dt = Math.min(0.05, rawDt);
    lastTs = ts;

    // 播放推进（按真实时间推进，低帧率下也不会变慢）
    if (playing && !(fps && fps.isActive())) {
      const prev = stageIdx;
      time = Math.min(TOTAL, time + rawDt);
      setTime(time);
      if (stageIdx !== prev && cameraFollow) {
        flyTo(STAGES[stageIdx].camera, 1.3);
      }
      if (time >= TOTAL - 1e-4) {
        setPlaying(false);
        cameraFollow = false;
        stageIdx = STAGES.length - 1;
        renderStageInfo(stageIdx, true);
        updateTimelineUI();
        flyTo(CAMERA_PRESETS.hero, 1.5);
      }
    }

    if (fps && fps.isActive()) {
      // 第一人称：相机位置 / 朝向完全由漫游控制器驱动
      fps.update(rawDt);
    } else {
      // 镜头补间
      if (tween) {
        tween.t += dt;
        const k = clamp(tween.t / tween.dur, 0, 1);
        const e = easeInOut(k);
        camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
        controls.target.lerpVectors(tween.fromTarget, tween.toTarget, e);
        camera.lookAt(controls.target);
        if (k >= 1) {
          tween = null;
          controls.autoRotate = autoRotateOn && !reduceMotion;
        }
      } else {
        controls.autoRotate = autoRotateOn && !reduceMotion;
      }
      controls.update();
    }

    // 门的开关动画（两种模式下都持续推进）
    world.updateDoors(rawDt);

    // 暮色过渡
    if (Math.abs(nightMix - nightTarget) > 0.001) {
      nightMix += (nightTarget - nightMix) * Math.min(1, dt * 4.2);
      if (Math.abs(nightMix - nightTarget) < 0.002) nightMix = nightTarget;
      world.setNightMix(nightMix);
    }

    camera.updateMatrixWorld();
    if (!(fps && fps.isActive())) {
      updateHotspots();
      updateCompass();
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------ 调试钩子（仅 ?debug=1 时启用）
  if (new URLSearchParams(window.location.search).has('debug')) {
    window.__arch = {
      stage(i) {
        jumpToStage(i);
      },
      finish() {
        if (tween) {
          camera.position.copy(tween.toPos);
          controls.target.copy(tween.toTarget);
          tween = null;
          controls.autoRotate = autoRotateOn && !reduceMotion;
          controls.update();
        }
      },
      view(key) {
        const base = CAMERA_PRESETS[key];
        if (!base) return;
        const p = viewForPreset(base);
        tween = null;
        camera.position.fromArray(p.pos);
        controls.target.fromArray(p.target);
        controls.autoRotate = autoRotateOn && !reduceMotion;
        controls.update();
      },
      setTime(t) {
        setTime(t);
      },
      state() {
        return {
          time,
          stageIdx,
          playing,
          tweening: !!tween,
          nightOn,
          labelsOn,
          camera: camera.position.toArray(),
          target: controls.target.toArray(),
          fps: fps ? fps.debug.state() : null,
        };
      },
      fp: {
        enter: () => fps && fps.enter(),
        exit: () => fps && fps.exit(),
        state: () => (fps ? fps.debug.state() : null),
        teleport: (px, pz, level, yaw) => fps && fps.debug.teleport(px, pz, level, yaw),
        toggleNearest: () => fps && fps.debug.toggleNearest(),
        simulate: (seconds, codes) => fps && fps.debug.simulate(seconds, codes),
      },
    };
  }

  // ------------------------------------------------------------ 启动
  stageIdx = stageAtTime(time);
  renderStageInfo(stageIdx, false);
  updateTimelineUI();
  setPlaying(false);
  world.setNightMix(0);

  requestAnimationFrame(frame);
  requestAnimationFrame(() => {
    body.classList.add('is-ready');
    // 开场：镜头从稍远处轻轻推近到默认视角
    const heroView = viewForPreset(CAMERA_PRESETS.hero);
    if (reduceMotion) {
      camera.position.fromArray(heroView.pos);
      controls.target.fromArray(heroView.target);
      controls.update();
    } else {
      tween = {
        fromPos: camera.position.clone(),
        fromTarget: controls.target.clone(),
        toPos: new THREE.Vector3().fromArray(heroView.pos),
        toTarget: new THREE.Vector3().fromArray(heroView.target),
        t: 0,
        dur: 2.2,
      };
      controls.autoRotate = false;
    }
  });
}

try {
  init();
} catch (err) {
  console.error(err);
  document.body.classList.add('fatal');
  const msg = document.getElementById('curtainMsg');
  if (msg) msg.textContent = '加载时出现了一点问题，请刷新页面重试。';
}
