// ---------------------------------------------------------------------------
// 模型：依据一层 / 二层平面图（1:100）与泡沫模型照片转译的参数化体量
// 平面坐标：X 向东 0→18 m，Z 向南 0→21.9 m，Y 向上；北 = -Z。
// 整体 root 平移 (-9, 0, -10.95) 使建筑位于世界原点附近。
// 流程：场地 → 体块 → 楼板 → 墙体 → 开洞 → 屋面 → 细部
//
// 体量（按平面图校正）：
//   主楼 H：x[0,12]  z[3.6,15.6]，两层（北排房间 + 中部）
//   主楼 W：x[0,6]   z[15.6,21.9]，两层（西侧老人房/主卧，向南伸出）
//   东翼 E：x[12,18] z[0,15.6]，单层（北端车库、中段厨房、南段客厅）
//   入口庭院 C：x[6,12] z[15.6,21.9]，位于 L 形缺口内，上方无二层
//   低翼屋面（x[12,18] z[0,15.6]）与主楼 L 形屋面都做成平屋面：
//   主楼屋面只保留女儿墙/翻边、以及参考俯视图西侧的三组井道盒体；
//   低翼屋面只保留女儿墙，并按二层平面图在娱乐间东侧留一樘门；
//   两片屋面上都没有家具、人物、植物、屋顶亭或玻璃天窗。
//   窗位按一层 / 二层平面图红圈标注校对（西侧服务带上下各 3 个小方洞、
//   北侧大洞口 + 楼梯间/餐厅/娱乐间窗、南侧主卧/老人房宽窗等）。
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { STAGES } from './content.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const lerp = (a, b, t) => a + (b - a) * t;

const H = { x1: 0, x2: 12.0, z1: 3.6, z2: 15.6 }; // 主楼北 / 中部
const W = { x1: 0, x2: 6.0, z1: 15.6, z2: 21.9 }; // 主楼西南块
const E = { x1: 12.0, x2: 18.0, z1: 0, z2: 15.6 }; // 东侧单层长翼
const C = { x1: 6.0, x2: 12.25, z1: 15.6, z2: 21.95 }; // 入口庭院
const SITE = { x1: -4.2, x2: 21.6, z1: -3.2, z2: 25.2 };

const OFFSET = new THREE.Vector3(-9, 0, -10.95);
const GROUND = 0.12;
const MID = 3.3;
const UPPER = 3.5;
const ROOF = 6.6;
const WT = 0.22;
const GH = MID - GROUND; // 3.18
const UH = ROOF - UPPER; // 3.10
const BIG_WIN = { c: 4.8, w: 2.4 };
const WELL = { x1: 0.45, x2: 2.35, z1: 3.85, z2: 7.6 }; // 二层楼梯井

export function buildWorld({ scene, renderer }) {
  const root = new THREE.Group();
  root.name = 'world';
  root.position.copy(OFFSET);
  scene.add(root);

  // ------------------------------------------------------------------ 材质
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 100);
  const M = (params) => {
    const m = new THREE.MeshStandardMaterial({
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.5,
      ...params,
    });
    m.clippingPlanes = [clipPlane];
    m.clipShadows = true;
    m.side = THREE.DoubleSide;
    return m;
  };

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const makeTex = (w, h, draw, { repeat = [1, 1], srgb = true } = {}) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  // 木地板纹理
  const woodTex = makeTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#c8a279';
      g.fillRect(0, 0, w, h);
      const planks = 5;
      const pw = w / planks;
      for (let i = 0; i < planks; i++) {
        g.fillStyle = i % 2 ? 'rgba(255,244,225,.06)' : 'rgba(80,48,22,.045)';
        g.fillRect(i * pw, 0, pw, h);
        g.strokeStyle = 'rgba(86,56,32,.32)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(i * pw, 0);
        g.lineTo(i * pw, h);
        g.stroke();
        for (let k = 0; k < 26; k++) {
          const x = i * pw + 4 + Math.random() * (pw - 8);
          g.strokeStyle = `rgba(${86 + Math.random() * 30},${56 + Math.random() * 20},32,${0.035 + Math.random() * 0.05})`;
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(x, 0);
          g.bezierCurveTo(x + 5, h * 0.33, x - 5, h * 0.66, x, h);
          g.stroke();
        }
        const jy = (0.15 + Math.random() * 0.7) * h;
        g.strokeStyle = 'rgba(86,56,32,.24)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(i * pw, jy);
        g.lineTo((i + 1) * pw, jy);
        g.stroke();
      }
    },
    { repeat: [3, 3] }
  );

  // 入口庭院铺地（方砖）
  const courtTex = makeTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#c9c2b5';
      g.fillRect(0, 0, w, h);
      const n = 4;
      const s = w / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const v = 0.04 + Math.random() * 0.05;
          g.fillStyle = (i + j) % 2 ? `rgba(255,250,240,${v})` : `rgba(70,62,50,${v})`;
          g.fillRect(i * s, j * s, s, s);
        }
      }
      g.strokeStyle = 'rgba(84,76,64,.35)';
      g.lineWidth = 3;
      for (let i = 0; i <= n; i++) {
        g.beginPath();
        g.moveTo(i * s, 0);
        g.lineTo(i * s, h);
        g.stroke();
        g.beginPath();
        g.moveTo(0, i * s);
        g.lineTo(w, i * s);
        g.stroke();
      }
    },
    { repeat: [3, 3] }
  );

  // 基座：细颗粒暖灰
  const siteTex = makeTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#d9d1c2';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) {
        const a = Math.random() * 0.06;
        g.fillStyle = Math.random() > 0.5 ? `rgba(255,250,238,${a})` : `rgba(88,76,58,${a})`;
        const r = 0.5 + Math.random() * 2.2;
        g.beginPath();
        g.arc(Math.random() * w, Math.random() * h, r, 0, Math.PI * 2);
        g.fill();
      }
    },
    { repeat: [7, 7] }
  );

  const shadowTex = makeTex(
    512,
    512,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const grd = g.createRadialGradient(w / 2, h / 2, w * 0.18, w / 2, h / 2, w * 0.5);
      grd.addColorStop(0, 'rgba(0,0,0,.55)');
      grd.addColorStop(0.62, 'rgba(0,0,0,.28)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    },
    { srgb: false }
  );

  const wallMat = M({ color: 0xf2efe8, roughness: 0.9 });
  const slabMat = M({ color: 0xe5e0d6, roughness: 0.82 });
  const massMat = M({ color: 0xcfd3cf, roughness: 0.78 });
  const frameMat = M({ color: 0x2e3436, roughness: 0.42, metalness: 0.5 });
  const glassMat = M({
    color: 0xa9c8d2,
    roughness: 0.06,
    metalness: 0.15,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    envMapIntensity: 1.3,
  });
  const darkMat = M({ color: 0x343735, roughness: 0.6 });
  const garageMat = M({ color: 0x555a5b, roughness: 0.55, metalness: 0.25 });
  const woodFurnMat = M({ color: 0xb48a5c, roughness: 0.62 });
  const woodDarkMat = M({ color: 0x8c6a48, roughness: 0.68 });
  const doorMat = M({ color: 0xe8ddcb, roughness: 0.72 });
  const fabricMat = M({ color: 0xdad2c3, roughness: 0.97 });
  const fabricWarmMat = M({ color: 0xc9bfae, roughness: 0.97 });
  const accentMat = M({ color: 0xb25f3c, roughness: 0.84 });
  const greenMat = M({ color: 0x7c8a6e, roughness: 0.94, flatShading: true });
  const greenLightMat = M({ color: 0x93a184, roughness: 0.94, flatShading: true });
  const greenDarkMat = M({ color: 0x5f6e55, roughness: 0.94, flatShading: true });
  const trunkMat = M({ color: 0x796552, roughness: 0.9 });
  const stoneMat = M({ color: 0xc8bfb0, roughness: 0.92 });
  const stoneDarkMat = M({ color: 0x6f706a, roughness: 0.85 });
  const soilMat = M({ color: 0x6f6659, roughness: 1.0 });
  const waterMat = M({
    color: 0x6d9096,
    roughness: 0.08,
    metalness: 0.35,
    transparent: true,
    opacity: 0.9,
    envMapIntensity: 1.1,
  });
  const figureMat = M({ color: 0x3a3b39, roughness: 0.82 });
  const figureLightMat = M({ color: 0xb9ad9a, roughness: 0.9 });
  const woodFloorMat = M({ color: 0xffffff, map: woodTex, roughness: 0.6 });
  const courtPavingMat = M({ color: 0xffffff, map: courtTex, roughness: 0.8 });
  const driveMat = M({ color: 0xcfc3ae, roughness: 0.92 });
  const siteMat = new THREE.MeshStandardMaterial({
    color: 0xd9d1c3,
    map: siteTex,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });
  const borderMat = new THREE.MeshStandardMaterial({
    color: 0xb9ae9d,
    roughness: 0.85,
    metalness: 0.0,
  });

  // ------------------------------------------------------------------ 灯光
  const hemi = new THREE.HemisphereLight(0xfff8ec, 0x9c8e7c, 0.95);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2df, 2.35);
  sun.position.set(-13, 22, -15); // 西北侧来光：照亮北侧主立面
  sun.target.position.set(-0.3, 0.5, 0.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -24;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 24;
  sun.shadow.camera.bottom = -24;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 70;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0xbfd3e6, 0.34);
  fill.position.set(14, 8, 12);
  scene.add(fill);

  const interiorLights = [];
  const addInteriorLight = (x, y, z, power = 28, distance = 9) => {
    const l = new THREE.PointLight(0xffb46e, 1.2, distance, 2);
    l.position.set(x, y, z);
    scene.add(l);
    interiorLights.push({ light: l, night: power });
  };
  addInteriorLight(6.0, 2.7, -0.3, 34, 11); // 东翼客厅
  addInteriorLight(0.4, 2.65, -4.95, 30, 10); // 餐厅
  addInteriorLight(6.0, 2.5, -5.35, 24, 9); // 东翼厨房
  addInteriorLight(-0.2, 2.7, 1.5, 24, 9); // 门厅
  addInteriorLight(-4.2, 6.05, -4.6, 26, 9); // 二层书房
  addInteriorLight(0.4, 6.05, -4.8, 26, 9); // 二层娱乐间
  addInteriorLight(-5.8, 6.0, 8.8, 28, 9); // 二层主卧

  // ------------------------------------------------------------------ 动画注册
  const anims = [];
  const openings = [];
  let openingIdx = 0;

  // 第一人称导航数据：墙体碰撞盒 + 可开关的门（全部用平面坐标）
  const colliders = [];
  const doors = [];
  const addBlocker = (minX, maxX, minZ, maxZ, minY, maxY, extra = {}) => {
    const b = { minX, maxX, minZ, maxZ, minY, maxY, active: true, ...extra };
    colliders.push(b);
    return b;
  };

  const reg = (obj, stage, type, opts = {}) => {
    anims.push({
      obj,
      stage,
      type,
      delay: opts.delay ?? 0,
      dur: opts.dur ?? 0.6,
      drop: opts.drop ?? 0,
      basePos: obj.position.clone(),
    });
    return obj;
  };

  // ------------------------------------------------------------------ 几何工具
  const addBox = (parent, w, h, d, x, y, z, material, opts = {}) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    if (opts.rot) mesh.rotation.set(opts.rot.x || 0, opts.rot.y || 0, opts.rot.z || 0);
    mesh.castShadow = opts.castShadow !== false;
    mesh.receiveShadow = opts.receiveShadow !== false;
    parent.add(mesh);
    return mesh;
  };
  const addCyl = (parent, rTop, rBot, h, x, y, z, material, seg = 20) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const addIco = (parent, r, x, y, z, material, detail = 1, rot = null) => {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), material);
    mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const addEdges = (group, w, h, d, x, y, z) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mat = new THREE.LineBasicMaterial({
      color: 0x5b6470,
      transparent: true,
      opacity: 0.42,
      clippingPlanes: [clipPlane],
    });
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo), mat);
    lines.position.set(x, y, z);
    group.add(lines);
  };

  // 墙体：矩形洞口先封板，开洞阶段再收缩封板露出窗框（open=true 的洞口一开始就是开的）
  function buildWall(group, o) {
    const {
      axis,
      at,
      from,
      to,
      h,
      thickness = WT,
      holes = [],
      mat = wallMat,
      open = false,
    } = o;
    const sorted = [...holes].sort((a, b) => a.c - b.c);
    const pieces = [];
    let cursor = from;
    const addPiece = (a, b, bot, top) => {
      if (b - a > 0.002 && top - bot > 0.002) pieces.push({ a, b, bot, top });
    };
    for (const hole of sorted) {
      const hs = hole.c - hole.w / 2;
      const he = hole.c + hole.w / 2;
      addPiece(cursor, hs, 0, h);
      addPiece(hs, he, 0, hole.b);
      addPiece(hs, he, hole.t, h);
      cursor = he;
    }
    addPiece(cursor, to, 0, h);

    for (const p of pieces) {
      const mid = (p.a + p.b) / 2;
      const cy = (p.bot + p.top) / 2;
      if (axis === 'x') {
        addBox(group, p.b - p.a, p.top - p.bot, thickness, mid, cy, at, mat);
      } else {
        addBox(group, thickness, p.top - p.bot, p.b - p.a, at, cy, mid, mat);
      }
      // 供第一人称碰撞使用（屋面井道盒体等不参与地面碰撞）
      if (!group.userData.noCollide) {
        const gy = group.position.y || 0;
        if (axis === 'x') {
          addBlocker(p.a, p.b, at - thickness / 2, at + thickness / 2, gy + p.bot, gy + p.top, { kind: 'wall' });
        } else {
          addBlocker(at - thickness / 2, at + thickness / 2, p.a, p.b, gy + p.bot, gy + p.top, { kind: 'wall' });
        }
      }
    }
    for (const hole of sorted) {
      buildOpening(group, axis, at, thickness, hole, mat, open);
    }
  }

  // 可开关的门：固定门框 + 带铰链的门扇（局部 +X 方向为门扇延伸方向）
  function addDoorAssembly(group, axis, at, thickness, hole) {
    const w = hole.w;
    const h = hole.t - hole.b;
    const b = hole.b;
    const glazed = hole.glazing !== false;
    const fg = new THREE.Group();
    const jmat = glazed ? frameMat : woodDarkMat;
    const bar = glazed ? 0.055 : 0.07;
    const ft = thickness + 0.045;
    // 门框：上槛 + 两侧竖框（不做下槛，方便通过）
    if (axis === 'x') {
      addBox(fg, w + bar * 2, bar, ft, hole.c, b + h - bar / 2, at, jmat);
      addBox(fg, bar, h, ft, hole.c - w / 2 - bar / 2, b + h / 2, at, jmat);
      addBox(fg, bar, h, ft, hole.c + w / 2 + bar / 2, b + h / 2, at, jmat);
    } else {
      addBox(fg, ft, bar, w + bar * 2, at, b + h - bar / 2, hole.c, jmat);
      addBox(fg, ft, h, bar, at, b + h / 2, hole.c - w / 2 - bar / 2, jmat);
      addBox(fg, ft, h, bar, at, b + h / 2, hole.c + w / 2 + bar / 2, jmat);
    }
    const leafCount = w >= 1.4 ? 2 : 1;
    const gap = 0.013;
    const lw = (w - gap * (leafCount + 1)) / leafCount;
    const lh = h - 0.03 - gap;
    const leaves = [];
    const baseRotWall = axis === 'x' ? 0 : -Math.PI / 2;
    for (let i = 0; i < leafCount; i++) {
      const leaf = new THREE.Group();
      if (glazed) {
        const ftl = 0.048;
        addBox(leaf, lw, 0.055, ftl, lw / 2, 0.0275, 0, frameMat);
        addBox(leaf, lw, 0.055, ftl, lw / 2, lh - 0.0275, 0, frameMat);
        addBox(leaf, 0.055, lh, ftl, 0.0275, lh / 2, 0, frameMat);
        addBox(leaf, 0.055, lh, ftl, lw - 0.0275, lh / 2, 0, frameMat);
        const gl = addBox(
          leaf,
          Math.max(0.05, lw - 0.11),
          Math.max(0.05, lh - 0.11),
          0.016,
          lw / 2,
          lh / 2,
          0,
          glassMat,
          { castShadow: false }
        );
        gl.renderOrder = 2;
        addBox(leaf, 0.035, 0.26, 0.035, lw - 0.1, lh * 0.46, 0.04, frameMat);
        addBox(leaf, 0.035, 0.26, 0.035, lw - 0.1, lh * 0.46, -0.04, frameMat);
      } else {
        addBox(leaf, lw, lh, 0.045, lw / 2, lh / 2, 0, doorMat);
        addBox(leaf, Math.max(0.1, lw - 0.24), lh - 0.46, 0.012, lw / 2, lh * 0.5 + 0.08, 0.026, woodFurnMat);
        addBox(leaf, Math.max(0.1, lw - 0.24), lh - 0.46, 0.012, lw / 2, lh * 0.5 + 0.08, -0.026, woodFurnMat);
        addBox(leaf, 0.035, 0.2, 0.035, lw - 0.1, lh * 0.45, 0.04, frameMat);
        addBox(leaf, 0.035, 0.2, 0.035, lw - 0.1, lh * 0.45, -0.04, frameMat);
      }
      const baseRot = baseRotWall + (i === 0 ? 0 : Math.PI);
      const delta = i === 0 ? Math.PI / 2 : -Math.PI / 2;
      let hx;
      let hz;
      if (axis === 'x') {
        hx = i === 0 ? hole.c - w / 2 + gap : hole.c + w / 2 - gap;
        hz = at;
      } else {
        hx = at;
        hz = i === 0 ? hole.c - w / 2 + gap : hole.c + w / 2 - gap;
      }
      leaf.position.set(hx, b + gap / 2, hz);
      leaf.rotation.y = baseRot;
      fg.add(leaf);
      leaves.push({ obj: leaf, baseRot, delta });
    }
    const gy = group.position.y || 0;
    const blocker =
      axis === 'x'
        ? addBlocker(hole.c - w / 2, hole.c + w / 2, at - thickness / 2 - 0.01, at + thickness / 2 + 0.01, gy + b, gy + hole.t, {
            kind: 'door',
            doorId: doors.length,
          })
        : addBlocker(at - thickness / 2 - 0.01, at + thickness / 2 + 0.01, hole.c - w / 2, hole.c + w / 2, gy + b, gy + hole.t, {
            kind: 'door',
            doorId: doors.length,
          });
    doors.push({
      label: hole.label || (glazed ? '玻璃门' : '房门'),
      axis,
      at,
      c: hole.c,
      width: w,
      height: h,
      baseY: gy,
      glazed,
      target: 0,
      openAmt: 0,
      leaves,
      blocker,
    });
    return fg;
  }

  function buildOpening(group, axis, at, thickness, hole, mat, open) {
    const w = hole.w;
    const h = hole.t - hole.b;
    const cy = (hole.b + hole.t) / 2;
    const hasFrame = hole.glazing !== false;

    let cover = null;
    if (!open) {
      cover =
        axis === 'x'
          ? addBox(group, w + 0.05, h + 0.05, thickness + 0.035, hole.c, cy, at, mat)
          : addBox(group, thickness + 0.035, h + 0.05, w + 0.05, at, cy, hole.c, mat);
    }

    let frame = null;
    if (hole.door) {
      // 可开关的门：固定门框 + 可转动门扇；不再放固定玻璃
      frame = addDoorAssembly(group, axis, at, thickness, hole);
      frame.visible = !!open;
      group.add(frame);
    } else if (hasFrame) {
      frame = new THREE.Group();
      const ft = thickness + 0.045;
      const bar = 0.055;
      if (axis === 'x') {
        addBox(frame, w, bar, ft, hole.c, hole.b + bar / 2, at, frameMat);
        addBox(frame, w, bar, ft, hole.c, hole.t - bar / 2, at, frameMat);
        addBox(frame, bar, h, ft, hole.c - w / 2 + bar / 2, cy, at, frameMat);
        addBox(frame, bar, h, ft, hole.c + w / 2 - bar / 2, cy, at, frameMat);
        const glass = addBox(
          frame,
          Math.max(0.05, w - 0.1),
          Math.max(0.05, h - 0.1),
          0.018,
          hole.c,
          cy,
          at,
          glassMat,
          { castShadow: false }
        );
        glass.renderOrder = 2;
      } else {
        addBox(frame, ft, bar, w, at, hole.b + bar / 2, hole.c, frameMat);
        addBox(frame, ft, bar, w, at, hole.t - bar / 2, hole.c, frameMat);
        addBox(frame, ft, h, bar, at, cy, hole.c - w / 2 + bar / 2, frameMat);
        addBox(frame, ft, h, bar, at, cy, hole.c + w / 2 - bar / 2, frameMat);
        const glass = addBox(
          frame,
          0.018,
          Math.max(0.05, h - 0.1),
          Math.max(0.05, w - 0.1),
          at,
          cy,
          hole.c,
          glassMat,
          { castShadow: false }
        );
        glass.renderOrder = 2;
      }
      frame.visible = !!open;
      group.add(frame);
    }

    if (open) return;
    const idx = openingIdx++;
    openings.push({
      cover,
      frame,
      delay: 0.05 + Math.min(0.56, idx * 0.04),
      dur: 0.3,
    });
  }

  // ------------------------------------------------------------------ 时间应用
  const applyTime = (time) => {
    const ps = STAGES.map((s) => clamp01((time - s.start) / s.duration));
    for (const a of anims) {
      const p = ps[a.stage];
      if (a.type === 'shrinkY' && p <= 0) continue;
      const q = easeOutCubic(clamp01((p - a.delay) / a.dur));
      const o = a.obj;
      switch (a.type) {
        case 'growY':
          o.scale.y = Math.max(0.0001, q);
          o.visible = q > 0.0005;
          break;
        case 'shrinkY':
          o.scale.y = Math.max(0.0001, 1 - q);
          o.visible = q < 0.9995;
          break;
        case 'pop':
          o.scale.setScalar(Math.max(0.0001, q));
          o.visible = q > 0.001;
          break;
        case 'drop':
          o.position.y = a.basePos.y + (1 - q) * a.drop;
          o.visible = p > 0 && q > 0.0005;
          break;
        default:
          break;
      }
    }
    for (const op of openings) {
      const p = ps[4];
      const q = easeOutCubic(clamp01((p - op.delay) / op.dur));
      op.cover.scale.set(Math.max(0.0001, 1 - q), Math.max(0.0001, 1 - q), 1);
      op.cover.visible = q < 0.999;
      if (op.frame) op.frame.visible = q > 0.72;
    }
  };

  // ================================================================== 场地
  const siteGroup = new THREE.Group();
  const siteCX = (SITE.x1 + SITE.x2) / 2; // 8.7
  const siteCZ = (SITE.z1 + SITE.z2) / 2; // 11.0
  siteGroup.position.set(siteCX, -0.32, siteCZ);
  root.add(siteGroup);
  const sw = SITE.x2 - SITE.x1;
  const sd = SITE.z2 - SITE.z1;
  addBox(siteGroup, sw, 0.32, sd, 0, 0.16, 0, siteMat, { castShadow: false });
  addBox(siteGroup, sw - 0.1, 0.012, 0.06, 0, 0.322, -sd / 2 + 0.24, borderMat, { castShadow: false });
  addBox(siteGroup, sw - 0.1, 0.012, 0.06, 0, 0.322, sd / 2 - 0.24, borderMat, { castShadow: false });
  addBox(siteGroup, 0.06, 0.012, sd - 0.5, -sw / 2 + 0.24, 0.322, 0, borderMat, { castShadow: false });
  addBox(siteGroup, 0.06, 0.012, sd - 0.5, sw / 2 - 0.24, 0.322, 0, borderMat, { castShadow: false });
  const grid = new THREE.GridHelper(26, 26, 0x9d9382, 0x9d9382);
  grid.material.transparent = true;
  grid.material.opacity = 0.22;
  grid.material.depthWrite = false;
  grid.position.set(0, 0.323, 0);
  grid.scale.x = 25.4 / 26;
  grid.scale.z = 27.2 / 26;
  siteGroup.add(grid);
  reg(siteGroup, 0, 'growY', { delay: 0.02, dur: 0.55 });

  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    color: 0x100c08,
  });
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(42, 45), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(siteCX, -0.38, siteCZ);
  shadowPlane.renderOrder = -2;
  root.add(shadowPlane);

  // 东侧车库坡道 / 车道（场地阶段）
  const driveway = new THREE.Group();
  addBox(driveway, 2.35, 0.045, 18.3, 19.42, 0.0225, 6.5, driveMat, { castShadow: false });
  addBox(driveway, 0.05, 0.05, 18.3, 18.27, 0.026, 6.5, borderMat, { castShadow: false });
  addBox(driveway, 0.05, 0.05, 18.3, 20.57, 0.026, 6.5, borderMat, { castShadow: false });
  root.add(driveway);
  reg(driveway, 0, 'growY', { delay: 0.42, dur: 0.42 });

  // 南侧入院步石（通往主入口庭院）
  const southPath = new THREE.Group();
  root.add(southPath);
  [22.35, 23.5, 24.65].forEach((z) => {
    addBox(southPath, 1.4, 0.08, 1.0, 9.1, 0.04, z, stoneMat, { castShadow: false });
  });
  reg(southPath, 6, 'growY', { delay: 0.3, dur: 0.45 });

  // 基座铭牌（北侧前缘，朝向主视角）
  const plaqueGroup = new THREE.Group();
  plaqueGroup.position.set(4.0, -0.16, SITE.z1 - 0.012);
  plaqueGroup.rotation.y = Math.PI;
  root.add(plaqueGroup);
  {
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#20221f';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = 'rgba(213,196,165,.55)';
    g.lineWidth = 3;
    g.strokeRect(10, 10, c.width - 20, c.height - 20);
    g.fillStyle = '#e8dcc4';
    g.textBaseline = 'middle';
    g.font = '600 58px "Microsoft YaHei","PingFang SC",sans-serif';
    g.fillText('清缘之邀', 64, 62);
    g.font = '400 25px Georgia,"Times New Roman",serif';
    g.fillStyle = 'rgba(232,220,196,.75)';
    g.fillText('A N   I N V I T A T I O N   T O   Q I N G Y U A N', 380, 68);
    g.textAlign = 'right';
    g.font = '400 27px Georgia,"Times New Roman",serif';
    g.fillStyle = 'rgba(232,220,196,.85)';
    g.fillText('ARCHITECTURE MODEL   ·   1 : 100   ·   2026', 1982, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(4.9, 0.306), mat);
    plaqueGroup.add(plaque);
  }
  reg(plaqueGroup, 0, 'pop', { delay: 0.55, dur: 0.35 });

  // ================================================================== 体块
  // 主楼：L 形两层体块
  const massH = new THREE.Group();
  root.add(massH);
  addBox(massH, 12.0, ROOF, 12.0, 6.0, ROOF / 2, 9.6, massMat);
  addEdges(massH, 12.0, ROOF, 12.0, 6.0, ROOF / 2, 9.6);
  addBox(massH, 6.0, ROOF, 6.3, 3.0, ROOF / 2, 18.75, massMat);
  addEdges(massH, 6.0, ROOF, 6.3, 3.0, ROOF / 2, 18.75);
  reg(massH, 1, 'growY', { delay: 0.02, dur: 0.58 });
  reg(massH, 2, 'shrinkY', { delay: 0.0, dur: 0.42 });

  // 东翼：单层长条体块
  const massE = new THREE.Group();
  root.add(massE);
  addBox(massE, 6.0, MID, 15.6, 15.0, MID / 2, 7.8, massMat);
  addEdges(massE, 6.0, MID, 15.6, 15.0, MID / 2, 7.8);
  reg(massE, 1, 'growY', { delay: 0.22, dur: 0.55 });
  reg(massE, 2, 'shrinkY', { delay: 0.02, dur: 0.42 });

  // 入口庭院基座
  const courtBase = new THREE.Group();
  root.add(courtBase);
  addBox(courtBase, C.x2 - C.x1, 0.09, C.z2 - C.z1, (C.x1 + C.x2) / 2, 0.045, (C.z1 + C.z2) / 2, slabMat);
  reg(courtBase, 1, 'growY', { delay: 0.52, dur: 0.48 });

  // ================================================================== 楼板
  // 首层地坪（L 形主楼 + 东翼）
  const slabGround = new THREE.Group();
  slabGround.position.y = -0.08;
  root.add(slabGround);
  addBox(slabGround, 12.24, 0.2, 12.24, 6.0, 0.1, 9.6, slabMat);
  addBox(slabGround, 6.24, 0.2, 6.42, 3.0, 0.1, 18.81, slabMat);
  addBox(slabGround, 6.3, 0.2, 15.84, 15.09, 0.1, 7.8, slabMat);
  reg(slabGround, 2, 'drop', { delay: 0.34, dur: 0.55, drop: 1.6 });

  // 二层楼板（L 形主楼 + 楼梯井；东翼上方无二层）
  const slabUpper = new THREE.Group();
  slabUpper.position.y = MID;
  root.add(slabUpper);
  {
    const sx1 = H.x1 - 0.12;
    const sx2 = H.x2 + 0.12;
    const sz1 = H.z1 - 0.12;
    const sz2 = H.z2 + 0.12;
    const t = 0.2;
    addBox(slabUpper, WELL.x1 - sx1, t, sz2 - sz1, (sx1 + WELL.x1) / 2, t / 2, (sz1 + sz2) / 2, slabMat);
    addBox(slabUpper, sx2 - WELL.x2, t, sz2 - sz1, (WELL.x2 + sx2) / 2, t / 2, (sz1 + sz2) / 2, slabMat);
    addBox(slabUpper, WELL.x2 - WELL.x1, t, WELL.z1 - sz1, (WELL.x1 + WELL.x2) / 2, t / 2, (sz1 + WELL.z1) / 2, slabMat);
    addBox(slabUpper, WELL.x2 - WELL.x1, t, sz2 - WELL.z2, (WELL.x1 + WELL.x2) / 2, t / 2, (WELL.z2 + sz2) / 2, slabMat);
    // 西南块二层楼板
    addBox(slabUpper, 6.24, t, 6.42, 3.0, t / 2, 18.81, slabMat);
  }
  reg(slabUpper, 2, 'drop', { delay: 0.48, dur: 0.5, drop: 2.2 });

  // ================================================================== 墙体
  // ---- 主楼首层外墙（L 形）
  const gH = new THREE.Group();
  gH.position.y = GROUND;
  root.add(gH);

  // 北立面（下层）：佣人房大洞口（与二层书房对齐）+ 餐厅窗
  buildWall(gH, {
    axis: 'x',
    at: H.z1,
    from: H.x1 - WT / 2,
    to: H.x2,
    h: GH,
    holes: [
      { c: BIG_WIN.c, w: BIG_WIN.w, b: 0.75, t: 2.95, glazing: true },
      { c: 9.4, w: 1.6, b: 0.9, t: 2.25, glazing: true },
    ],
  });
  // 西立面（主楼 + 西南块，整条）：按一层标注，洗衣房 / 卫生间 / 内卫 各一扇小方窗
  buildWall(gH, {
    axis: 'z',
    at: H.x1,
    from: H.z1 - WT / 2,
    to: W.z2 + WT / 2,
    h: GH,
    holes: [
      { c: 11.2, w: 0.7, b: 1.35, t: 2.05, glazing: true },
      { c: 14.0, w: 0.85, b: 1.1, t: 2.0, glazing: true },
      { c: 16.7, w: 0.6, b: 1.4, t: 2.1, glazing: true },
    ],
  });
  // 东立面（主楼面向东翼的墙；下层与餐厅、客厅相接）
  buildWall(gH, {
    axis: 'z',
    at: H.x2,
    from: H.z1 - WT / 2,
    to: H.z2,
    h: GH,
    holes: [
      { c: 5.9, w: 1.25, b: 0.0, t: 2.2, glazing: false },
      { c: 10.4, w: 1.8, b: 0.0, t: 2.35, glazing: true, door: true, label: '客厅玻璃门' },
      { c: 13.3, w: 1.2, b: 0.9, t: 2.25, glazing: true },
    ],
  });
  // 主楼南立面（面向入口庭院）：主入口 + 客厅大窗
  buildWall(gH, {
    axis: 'x',
    at: H.z2,
    from: 5.89,
    to: H.x2 + WT / 2,
    h: GH,
    holes: [
      { c: 7.2, w: 1.5, b: 0.0, t: 2.35, glazing: true, door: true, label: '主入口门' },
      { c: 10.0, w: 2.5, b: 0.8, t: 2.45, glazing: true },
    ],
  });
  // 西南块南立面（老人房南墙：按一层标注，一扇宽窗）
  buildWall(gH, {
    axis: 'x',
    at: W.z2,
    from: W.x1 - WT / 2,
    to: W.x2,
    h: GH,
    holes: [{ c: 3.0, w: 2.2, b: 0.85, t: 2.3, glazing: true }],
  });
  // 西南块东立面（面向入口庭院）
  buildWall(gH, {
    axis: 'z',
    at: W.x2,
    from: W.z1,
    to: W.z2 + WT / 2,
    h: GH,
    holes: [
      { c: 16.7, w: 0.8, b: 0.95, t: 2.2, glazing: true },
      { c: 19.5, w: 1.3, b: 0.9, t: 2.3, glazing: true },
    ],
  });
  reg(gH, 3, 'growY', { delay: 0.0, dur: 0.5 });

  // ---- 东翼首层外墙（车库 / 厨房 / 客厅）
  const gE = new THREE.Group();
  gE.position.y = GROUND;
  root.add(gE);

  // 北立面（车库北墙）：长窗
  buildWall(gE, {
    axis: 'x',
    at: E.z1,
    from: E.x1 - WT / 2,
    to: E.x2 + WT / 2,
    h: GH,
    holes: [{ c: 15.0, w: 3.0, b: 1.0, t: 2.2, glazing: true }],
  });
  // 东立面：厨房窗 + 客厅两扇窗（车库门以门板贴面表示，见下）
  buildWall(gE, {
    axis: 'z',
    at: E.x2,
    from: E.z1 - WT / 2,
    to: E.z2 + WT / 2,
    h: GH,
    holes: [
      { c: 5.7, w: 1.2, b: 1.0, t: 2.2, glazing: true },
      { c: 9.6, w: 1.6, b: 0.9, t: 2.3, glazing: true },
      { c: 12.6, w: 2.0, b: 0.9, t: 2.3, glazing: true },
    ],
  });
  // 南立面（客厅面向入口庭院 / 车道）
  buildWall(gE, {
    axis: 'x',
    at: E.z2,
    from: E.x1,
    to: E.x2 + WT / 2,
    h: GH,
    holes: [
      { c: 12.9, w: 0.7, b: 1.1, t: 2.2, glazing: true },
      { c: 15.0, w: 2.8, b: 0.15, t: 2.55, glazing: true, door: true, label: '客厅庭院门' },
    ],
  });
  // 西立面（仅车库北段暴露于北侧前院）
  buildWall(gE, {
    axis: 'z',
    at: E.x1,
    from: E.z1 - WT / 2,
    to: H.z1 - 0.1,
    h: GH,
    holes: [{ c: 1.8, w: 0.4, b: 1.6, t: 1.95, glazing: true }],
  });
  // 车库门（卷帘门贴面，朝东面向车道；不设玻璃）
  {
    const gd = new THREE.Group();
    addBox(gd, 0.05, 2.25, 2.8, 0, 1.125, 0, garageMat);
    for (let i = 0; i < 6; i++) {
      addBox(gd, 0.06, 0.03, 2.72, 0.01, 0.25 + i * 0.36, 0, frameMat, { castShadow: false });
    }
    addBox(gd, 0.07, 2.4, 0.12, 0.02, 1.2, 1.46, wallMat);
    addBox(gd, 0.07, 2.4, 0.12, 0.02, 1.2, -1.46, wallMat);
    gd.position.set(E.x2 + 0.13, 0, 2.05);
    gE.add(gd);
  }
  reg(gE, 3, 'growY', { delay: 0.22, dur: 0.5 });

  // ---- 东翼室内隔墙：车库/厨房、厨房/客厅
  const gEInt = new THREE.Group();
  gEInt.position.y = GROUND;
  root.add(gEInt);
  buildWall(gEInt, {
    axis: 'x',
    at: 4.0,
    from: E.x1 + 0.1,
    to: E.x2,
    h: GH,
    thickness: 0.14,
    holes: [{ c: 13.0, w: 0.95, b: 0.0, t: 2.2, glazing: false, door: true, label: '车库内门' }],
  });
  buildWall(gEInt, {
    axis: 'x',
    at: 7.2,
    from: E.x1 + 0.1,
    to: E.x2,
    h: GH,
    thickness: 0.14,
    holes: [{ c: 15.0, w: 2.6, b: 0.0, t: 2.35, glazing: false }],
  });
  reg(gEInt, 3, 'growY', { delay: 0.32, dur: 0.48 });

  // ---- 主楼首层室内隔墙
  const gInt = new THREE.Group();
  gInt.position.y = GROUND;
  root.add(gInt);
  // 北排：楼梯间 / 佣人房 / 餐厅
  buildWall(gInt, { axis: 'z', at: 2.7, from: H.z1 + 0.1, to: 8.1, h: GH, thickness: 0.14, holes: [] });
  buildWall(gInt, { axis: 'z', at: 6.9, from: H.z1 + 0.1, to: 8.1, h: GH, thickness: 0.14, holes: [] });
  buildWall(gInt, {
    axis: 'x',
    at: 8.1,
    from: H.x1 + 0.1,
    to: H.x2,
    h: GH,
    thickness: 0.14,
    holes: [
      { c: 1.35, w: 1.0, b: 0.0, t: 2.25, glazing: false, door: true, label: '楼梯间门' },
      { c: 4.8, w: 1.0, b: 0.0, t: 2.25, glazing: false, door: true, label: '佣人房门' },
      { c: 9.0, w: 2.2, b: 0.0, t: 2.4, glazing: false },
    ],
  });
  // 西侧服务带：洗衣房 / 卫生间 / 内卫 / 老人房
  buildWall(gInt, {
    axis: 'x',
    at: 9.9,
    from: H.x1 + 0.1,
    to: 3.6,
    h: GH,
    thickness: 0.14,
    holes: [{ c: 2.2, w: 0.95, b: 0.0, t: 2.2, glazing: false, door: true, label: '洗衣房门' }],
  });
  buildWall(gInt, {
    axis: 'z',
    at: 3.6,
    from: 9.9,
    to: 17.7,
    h: GH,
    thickness: 0.14,
    holes: [
      { c: 11.0, w: 0.95, b: 0.0, t: 2.15, glazing: false, door: true, label: '洗衣房门' },
      { c: 14.0, w: 0.9, b: 0.0, t: 2.15, glazing: false, door: true, label: '卫生间门' },
      { c: 16.7, w: 0.85, b: 0.0, t: 2.1, glazing: false, door: true, label: '内卫门' },
    ],
  });
  buildWall(gInt, { axis: 'x', at: 12.6, from: H.x1 + 0.1, to: 3.6, h: GH, thickness: 0.14, holes: [] });
  buildWall(gInt, { axis: 'x', at: 15.6, from: H.x1 + 0.1, to: 3.6, h: GH, thickness: 0.14, holes: [] });
  buildWall(gInt, {
    axis: 'x',
    at: 17.7,
    from: H.x1 + 0.1,
    to: W.x2,
    h: GH,
    thickness: 0.14,
    holes: [{ c: 4.8, w: 1.0, b: 0.0, t: 2.2, glazing: false, door: true, label: '老人房门' }],
  });
  reg(gInt, 3, 'growY', { delay: 0.36, dur: 0.5 });

  // ---- 主楼二层外墙（L 形）
  const uH = new THREE.Group();
  uH.position.y = UPPER;
  root.add(uH);

  // 北立面（上层）：按二层标注，楼梯间窗 + 书房大洞口 + 娱乐间窗
  buildWall(uH, {
    axis: 'x',
    at: H.z1,
    from: H.x1 - WT / 2,
    to: H.x2,
    h: UH,
    holes: [
      { c: 1.45, w: 0.9, b: 1.0, t: 2.3, glazing: true },
      { c: BIG_WIN.c, w: BIG_WIN.w, b: 0.65, t: 2.85, glazing: true },
      { c: 9.4, w: 1.6, b: 0.9, t: 2.25, glazing: true },
    ],
  });
  // 西立面（整条）：按二层标注，储物间 / 卫生间 / 内卫 各一扇小方窗
  buildWall(uH, {
    axis: 'z',
    at: H.x1,
    from: H.z1 - WT / 2,
    to: W.z2 + WT / 2,
    h: UH,
    holes: [
      { c: 11.0, w: 0.7, b: 1.35, t: 2.05, glazing: true },
      { c: 14.0, w: 0.8, b: 1.2, t: 2.05, glazing: true },
      { c: 16.7, w: 0.6, b: 1.45, t: 2.15, glazing: true },
    ],
  });
  // 东立面（主楼 2F 面向东翼低屋面）：娱乐间东侧补回通往低屋面的门 + 次卧东窗
  buildWall(uH, {
    axis: 'z',
    at: H.x2,
    from: H.z1 - WT / 2,
    to: H.z2,
    h: UH,
    holes: [
      { c: 6.2, w: 1.0, b: 0.0, t: 2.3, glazing: true, door: true, label: '二层露台门' },
      { c: 12.8, w: 1.6, b: 0.8, t: 2.3, glazing: true },
    ],
  });
  // 主楼南立面（次卧面向入口庭院；上方无房间）
  buildWall(uH, {
    axis: 'x',
    at: H.z2,
    from: 5.89,
    to: H.x2 + WT / 2,
    h: UH,
    holes: [{ c: 9.6, w: 1.4, b: 0.85, t: 2.25, glazing: true }],
  });
  // 西南块南立面（主卧南墙：按二层标注，一扇宽窗）
  buildWall(uH, {
    axis: 'x',
    at: W.z2,
    from: W.x1 - WT / 2,
    to: W.x2,
    h: UH,
    holes: [{ c: 3.0, w: 2.2, b: 0.85, t: 2.3, glazing: true }],
  });
  // 西南块东立面（主卧 / 过厅面向入口庭院）
  buildWall(uH, {
    axis: 'z',
    at: W.x2,
    from: W.z1,
    to: W.z2 + WT / 2,
    h: UH,
    holes: [
      { c: 16.7, w: 0.7, b: 1.0, t: 2.2, glazing: true },
      { c: 19.5, w: 1.3, b: 0.85, t: 2.3, glazing: true },
    ],
  });
  reg(uH, 3, 'growY', { delay: 0.42, dur: 0.54 });

  // ---- 主楼二层室内隔墙（按二层平面图）
  const uInt = new THREE.Group();
  uInt.position.y = UPPER;
  root.add(uInt);
  const IH = 0.14;
  buildWall(uInt, { axis: 'z', at: 2.7, from: H.z1 + 0.1, to: 8.1, h: UH, thickness: IH, holes: [] });
  buildWall(uInt, { axis: 'z', at: 6.9, from: H.z1 + 0.1, to: 8.1, h: UH, thickness: IH, holes: [] });
  buildWall(uInt, {
    axis: 'x',
    at: 8.1,
    from: H.x1 + 0.1,
    to: H.x2,
    h: UH,
    thickness: IH,
    holes: [
      { c: 1.35, w: 1.0, b: 0.0, t: 2.2, glazing: false, door: true, label: '楼梯间门' },
      { c: 4.8, w: 1.0, b: 0.0, t: 2.2, glazing: false, door: true, label: '书房门' },
      { c: 9.3, w: 1.1, b: 0.0, t: 2.2, glazing: false, door: true, label: '娱乐间门' },
    ],
  });
  buildWall(uInt, {
    axis: 'x',
    at: 9.9,
    from: H.x1 + 0.1,
    to: H.x2,
    h: UH,
    thickness: IH,
    holes: [
      { c: 1.9, w: 0.95, b: 0.0, t: 2.2, glazing: false, door: true, label: '储物间门' },
      { c: 4.8, w: 2.2, b: 0.0, t: 2.4, glazing: false },
      { c: 8.9, w: 1.05, b: 0.0, t: 2.2, glazing: false, door: true, label: '次卧门' },
    ],
  });
  buildWall(uInt, {
    axis: 'z',
    at: 3.6,
    from: 9.9,
    to: 17.7,
    h: UH,
    thickness: IH,
    holes: [
      { c: 11.0, w: 0.95, b: 0.0, t: 2.15, glazing: false, door: true, label: '储物间门' },
      { c: 14.0, w: 0.9, b: 0.0, t: 2.15, glazing: false, door: true, label: '卫生间门' },
      { c: 16.7, w: 0.85, b: 0.0, t: 2.1, glazing: false, door: true, label: '内卫门' },
    ],
  });
  // 次卧西墙（x=6，仅到 15.6；再往南是过厅/主卧的东外墙）
  buildWall(uInt, { axis: 'z', at: 6.0, from: 9.9, to: 15.6, h: UH, thickness: IH, holes: [] });
  // 主卧北墙
  buildWall(uInt, {
    axis: 'x',
    at: 17.7,
    from: H.x1 + 0.1,
    to: W.x2,
    h: UH,
    thickness: IH,
    holes: [{ c: 4.8, w: 1.0, b: 0.0, t: 2.2, glazing: false, door: true, label: '主卧门' }],
  });
  buildWall(uInt, { axis: 'x', at: 12.6, from: H.x1 + 0.1, to: 3.6, h: UH, thickness: IH, holes: [] });
  buildWall(uInt, { axis: 'x', at: 15.6, from: H.x1 + 0.1, to: 3.6, h: UH, thickness: IH, holes: [] });
  reg(uInt, 3, 'growY', { delay: 0.62, dur: 0.44 });

  // ---- 室内楼梯（自北向南上行，上层出楼梯井到走廊）
  const stair = new THREE.Group();
  stair.position.y = GROUND;
  root.add(stair);
  {
    const steps = 17;
    const rise = (UPPER - GROUND) / steps;
    const run = 3.4;
    const tread = run / steps;
    const sx = 1.4;
    const zStart = 4.2;
    for (let i = 0; i < steps; i++) {
      const hh = (i + 1) * rise;
      const z = zStart + (i + 0.5) * tread;
      addBox(stair, 1.25, hh, tread + 0.01, sx, hh / 2, z, woodDarkMat);
    }
    const len = Math.sqrt(run * run + (UPPER - GROUND) * (UPPER - GROUND));
    const rail = addBox(stair, 0.05, 0.07, len, sx + 0.64, (UPPER - GROUND) / 2 + 0.92, zStart + run / 2, frameMat);
    rail.rotation.x = -Math.atan2(UPPER - GROUND, run);
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      addBox(stair, 0.035, 0.92, 0.035, sx + 0.64, t * (UPPER - GROUND) + 0.46, zStart + t * run, frameMat);
    }
  }
  reg(stair, 3, 'growY', { delay: 0.55, dur: 0.5 });

  // ================================================================== 屋面（不上人平屋面）
  // ---- 主楼 L 形屋面
  const roofHSlab = new THREE.Group();
  roofHSlab.position.y = ROOF;
  root.add(roofHSlab);
  // R1：x[0,12] z[3.6,15.6]；R2：x[0,6] z[15.6,21.9]；均带 0.26 m 出挑
  addBox(roofHSlab, 12.52, 0.26, 12.52, 6.0, 0.13, 9.6, slabMat);
  addBox(roofHSlab, 6.52, 0.26, 6.3, 3.0, 0.13, 19.01, slabMat);
  reg(roofHSlab, 5, 'drop', { delay: 0.0, dur: 0.52, drop: 1.8 });

  const roofHParapet = new THREE.Group();
  roofHParapet.position.y = ROOF + 0.26;
  root.add(roofHParapet);
  {
    const h = 0.48;
    const t = 0.18;
    // 沿 L 形屋面外缘连续一圈（外缘 = 屋面板边内收 90 mm）
    addBox(roofHParapet, 12.16, h, t, 6.0, h / 2, 3.52, wallMat); // 北
    addBox(roofHParapet, t, h, 18.46, -0.08, h / 2, 12.75, wallMat); // 西
    addBox(roofHParapet, t, h, 12.16, 12.08, h / 2, 9.6, wallMat); // 东
    addBox(roofHParapet, 5.91, h, t, 9.125, h / 2, 15.68, wallMat); // 内凹南边
    addBox(roofHParapet, t, h, 6.39, 6.08, h / 2, 18.875, wallMat); // 西南块东边
    addBox(roofHParapet, 6.16, h, t, 3.0, h / 2, 21.98, wallMat); // 最南
  }
  reg(roofHParapet, 5, 'growY', { delay: 0.22, dur: 0.5 });

  // 主楼西侧三组屋顶井道盒体（参考俯视图；无玻璃顶、无休闲设施）
  const makeRoofWell = (w, d, h) => {
    const g = new THREE.Group();
    g.userData.noCollide = true; // 屋面井道不参与地面行走碰撞
    const t = 0.12;
    buildWall(g, { axis: 'x', at: -d / 2, from: -w / 2, to: w / 2, h, thickness: t, holes: [] });
    buildWall(g, { axis: 'x', at: d / 2, from: -w / 2, to: w / 2, h, thickness: t, holes: [] });
    buildWall(g, {
      axis: 'z',
      at: -w / 2,
      from: -d / 2,
      to: d / 2,
      h,
      thickness: t,
      holes: [{ c: 0, w: 0.34, b: 0.34, t: 0.68, glazing: false }],
      open: true,
    });
    buildWall(g, { axis: 'z', at: w / 2, from: -d / 2, to: d / 2, h, thickness: t, holes: [] });
    addBox(g, w - t * 2, 0.035, d - t * 2, 0, 0.0175, 0, darkMat, { castShadow: false });
    return g;
  };
  [
    [4.85, 0.36],
    [7.15, 0.48],
    [9.45, 0.6],
  ].forEach(([cz, delay]) => {
    const g = makeRoofWell(1.75, 2.1, 0.95);
    g.position.set(1.9, ROOF + 0.26, cz);
    root.add(g);
    reg(g, 5, 'growY', { delay, dur: 0.42 });
  });

  // ---- 东翼低屋面（x[12,18] z[0,15.6]）：整片不上人平屋面，仅女儿墙
  const roofESlab = new THREE.Group();
  roofESlab.position.y = MID;
  root.add(roofESlab);
  addBox(roofESlab, 6.26, 0.22, 16.08, 15.11, 0.11, 7.8, slabMat);
  reg(roofESlab, 5, 'drop', { delay: 0.06, dur: 0.5, drop: 1.3 });

  const roofEParapet = new THREE.Group();
  roofEParapet.position.y = MID + 0.22;
  root.add(roofEParapet);
  {
    const h = 0.46;
    const t = 0.16;
    addBox(roofEParapet, 6.12, h, t, 15.1, h / 2, -0.08, wallMat); // 北
    addBox(roofEParapet, t, h, 15.92, 18.08, h / 2, 7.8, wallMat); // 东
    addBox(roofEParapet, 6.12, h, t, 15.1, h / 2, 15.68, wallMat); // 南
    addBox(roofEParapet, t, h, 3.76, 12.12, h / 2, 1.72, wallMat); // 西侧仅 z<3.6 暴露段
  }
  reg(roofEParapet, 5, 'growY', { delay: 0.3, dur: 0.48 });

  // ================================================================== 细部
  const makeFloorGroup = (y, boxes) => {
    const g = new THREE.Group();
    g.position.y = y;
    boxes.forEach(([w, h, d, x, z]) => addBox(g, w, h, d, x, h / 2, z, woodFloorMat));
    root.add(g);
    return g;
  };
  const floorH1 = makeFloorGroup(GROUND, [[11.8, 0.012, 12.0, 6.0, 9.7]]); // x[.1,11.9] z[3.7,15.7]
  reg(floorH1, 6, 'drop', { delay: 0.0, dur: 0.36, drop: 0.55 });
  const floorW = makeFloorGroup(GROUND, [[5.8, 0.012, 6.1, 3.0, 18.75]]); // x[.1,5.9] z[15.7,21.8]
  reg(floorW, 6, 'drop', { delay: 0.03, dur: 0.36, drop: 0.55 });
  const floorE = makeFloorGroup(GROUND, [[5.8, 0.012, 15.4, 15.0, 7.8]]); // x[12.1,17.9] z[.1,15.5]
  reg(floorE, 6, 'drop', { delay: 0.06, dur: 0.36, drop: 0.55 });

  // 二层木地板（L 形；主楼部分挖出楼梯井）
  const floorUpper = new THREE.Group();
  floorUpper.position.y = UPPER;
  root.add(floorUpper);
  {
    const x1 = H.x1 + 0.1;
    const x2 = H.x2 - 0.1;
    const z1 = H.z1 + 0.1;
    const z2 = H.z2 + 0.1;
    const fx1 = WELL.x1 + 0.05;
    const fx2 = WELL.x2 - 0.05;
    const fz1 = WELL.z1 + 0.05;
    const fz2 = WELL.z2 - 0.05;
    const t = 0.012;
    addBox(floorUpper, fx1 - x1, t, z2 - z1, (x1 + fx1) / 2, t / 2, (z1 + z2) / 2, woodFloorMat);
    addBox(floorUpper, x2 - fx2, t, z2 - z1, (fx2 + x2) / 2, t / 2, (z1 + z2) / 2, woodFloorMat);
    addBox(floorUpper, fx2 - fx1, t, fz1 - z1, (fx1 + fx2) / 2, t / 2, (z1 + fz1) / 2, woodFloorMat);
    addBox(floorUpper, fx2 - fx1, t, z2 - fz2, (fx1 + fx2) / 2, t / 2, (fz2 + z2) / 2, woodFloorMat);
    // 西南块
    addBox(floorUpper, 5.8, t, 6.1, 3.0, t / 2, 18.75, woodFloorMat);
  }
  reg(floorUpper, 6, 'drop', { delay: 0.1, dur: 0.36, drop: 0.55 });

  // 入口庭院铺地
  const courtPaving = new THREE.Group();
  courtPaving.position.y = 0.09;
  root.add(courtPaving);
  addBox(courtPaving, 6.12, 0.02, 6.16, 9.14, 0.01, 18.82, courtPavingMat);
  reg(courtPaving, 6, 'drop', { delay: 0.1, dur: 0.4, drop: 0.25 });

  // ---- 家具构件
  const makeSofa = (w = 2.3, color = fabricMat, cushions = accentMat) => {
    const g = new THREE.Group();
    const d = 0.95;
    addBox(g, w - 0.12, 0.1, d - 0.1, 0, 0.08, 0, darkMat);
    addBox(g, w, 0.3, d, 0, 0.32, 0, color);
    addBox(g, w, 0.5, 0.18, 0, 0.68, -d / 2 + 0.09, color);
    addBox(g, 0.18, 0.38, d, -w / 2 + 0.09, 0.55, 0, color);
    addBox(g, 0.18, 0.38, d, w / 2 - 0.09, 0.55, 0, color);
    const cw = (w - 0.42) / 2;
    addBox(g, cw, 0.13, d - 0.3, -cw / 2 - 0.02, 0.54, 0.06, color);
    addBox(g, cw, 0.13, d - 0.3, cw / 2 + 0.02, 0.54, 0.06, color);
    addBox(g, 0.34, 0.32, 0.13, -w / 2 + 0.38, 0.72, -d / 2 + 0.24, cushions, { rot: { x: -0.18, z: 0.08 } });
    addBox(g, 0.34, 0.32, 0.13, w / 2 - 0.38, 0.72, -d / 2 + 0.24, cushions, { rot: { x: -0.18, z: -0.06 } });
    return g;
  };
  const makeArmchair = (color = fabricMat, cushion = accentMat) => {
    const g = new THREE.Group();
    const w = 0.92;
    const d = 0.9;
    addBox(g, w - 0.1, 0.09, d - 0.1, 0, 0.07, 0, darkMat);
    addBox(g, w, 0.26, d, 0, 0.3, 0, color);
    addBox(g, w, 0.5, 0.16, 0, 0.66, -d / 2 + 0.08, color);
    addBox(g, 0.16, 0.36, d, -w / 2 + 0.08, 0.52, 0, color);
    addBox(g, 0.16, 0.36, d, w / 2 - 0.08, 0.52, 0, color);
    addBox(g, w - 0.36, 0.11, d - 0.28, 0, 0.5, 0.04, color);
    addBox(g, 0.32, 0.3, 0.12, 0, 0.7, -d / 2 + 0.22, cushion, { rot: { x: -0.2 } });
    return g;
  };
  const makeCoffeeTable = (w = 1.15, d = 0.62, h = 0.36, topMat = woodDarkMat) => {
    const g = new THREE.Group();
    addBox(g, w, 0.06, d, 0, h, 0, topMat);
    addBox(g, w - 0.18, 0.035, d - 0.18, 0, h * 0.55, 0, topMat);
    const lx = w / 2 - 0.08;
    const lz = d / 2 - 0.08;
    [-lx, lx].forEach((x) => [-lz, lz].forEach((z) => addBox(g, 0.045, h, 0.045, x, h / 2, z, frameMat)));
    return g;
  };
  const makeDiningTable = (w = 1.75, d = 0.9, h = 0.74) => {
    const g = new THREE.Group();
    addBox(g, w, 0.06, d, 0, h, 0, woodDarkMat);
    const lx = w / 2 - 0.12;
    const lz = d / 2 - 0.12;
    [-lx, lx].forEach((x) => [-lz, lz].forEach((z) => addBox(g, 0.07, h, 0.07, x, h / 2, z, woodDarkMat)));
    return g;
  };
  const makeChair = (color = woodDarkMat, seatMat = fabricMat) => {
    const g = new THREE.Group();
    const s = 0.44;
    addBox(g, s, 0.05, s, 0, 0.45, 0, seatMat);
    addBox(g, s, 0.46, 0.045, 0, 0.71, -s / 2 + 0.03, color);
    const lx = s / 2 - 0.035;
    const lz = s / 2 - 0.035;
    [-lx, lx].forEach((x) => [-lz, lz].forEach((z) => addBox(g, 0.04, 0.45, 0.04, x, 0.225, z, color)));
    return g;
  };
  const makeStool = (h = 0.64) => {
    const g = new THREE.Group();
    addCyl(g, 0.17, 0.17, 0.05, 0, h, 0, woodFurnMat, 18);
    addCyl(g, 0.025, 0.025, h, 0, h / 2, 0, frameMat, 10);
    addCyl(g, 0.15, 0.17, 0.025, 0, 0.02, 0, frameMat, 18);
    return g;
  };
  const makeBed = (w = 1.8, len = 2.1, blanket = accentMat) => {
    const g = new THREE.Group();
    addBox(g, w + 0.12, 0.22, len, 0, 0.11, 0, woodDarkMat);
    addBox(g, w, 0.26, len - 0.12, 0, 0.34, 0.02, fabricMat);
    addBox(g, w + 0.14, 0.65, 0.1, 0, 0.66, -len / 2 + 0.05, woodDarkMat);
    addBox(g, w - 0.04, 0.08, len * 0.56, 0, 0.5, len * 0.2, blanket);
    addBox(g, w * 0.36, 0.14, 0.42, -w * 0.22, 0.56, -len * 0.31, fabricMat, { rot: { x: 0.06 } });
    addBox(g, w * 0.36, 0.14, 0.42, w * 0.22, 0.56, -len * 0.31, fabricMat, { rot: { x: 0.06 } });
    return g;
  };
  const makeDesk = (w = 1.5, d = 0.6) => {
    const g = new THREE.Group();
    addBox(g, w, 0.05, d, 0, 0.74, 0, woodFurnMat);
    addBox(g, 0.05, 0.74, d - 0.06, -w / 2 + 0.07, 0.37, 0, woodDarkMat);
    addBox(g, 0.05, 0.74, d - 0.06, w / 2 - 0.07, 0.37, 0, woodDarkMat);
    addBox(g, w - 0.2, 0.28, 0.05, 0, 0.52, -d / 2 + 0.1, woodFurnMat);
    addBox(g, 0.36, 0.25, 0.035, 0.15, 0.97, -d / 2 + 0.2, darkMat);
    return g;
  };
  const makeBookcase = (w = 1.6, h = 2.0, d = 0.36) => {
    const g = new THREE.Group();
    addBox(g, w, h, d, 0, h / 2, 0, woodFurnMat);
    [0.28, 0.72, 1.16, 1.6].forEach((y) => addBox(g, w + 0.03, 0.04, d + 0.02, 0, y, 0, woodDarkMat));
    addBox(g, 0.3, 0.28, 0.14, -w * 0.28, 1.86, d / 2, accentMat);
    addBox(g, 0.28, 0.25, 0.13, 0.1, 1.42, d / 2, greenMat);
    addBox(g, 0.3, 0.26, 0.1, w * 0.25, 0.98, d / 2, fabricMat);
    return g;
  };
  const makePlanter = (w, d, h = 0.42, mat = wallMat) => {
    const g = new THREE.Group();
    addBox(g, w, h, d, 0, h / 2, 0, mat);
    addBox(g, w - 0.14, 0.04, d - 0.14, 0, h - 0.015, 0, soilMat, { castShadow: false });
    return g;
  };
  const makePot = (r = 0.3, h = 0.5, plant = 0.6, mat = greenMat) => {
    const g = new THREE.Group();
    addCyl(g, r, r * 0.8, h, 0, h / 2, 0, stoneDarkMat, 18);
    addIco(g, plant, 0, h + plant * 0.78, 0, mat, 1, [0.3, 0.7, 0.1]);
    addIco(g, plant * 0.7, plant * 0.45, h + plant * 0.9, plant * 0.2, greenLightMat, 1, [0.9, 0.2, 0.4]);
    return g;
  };
  const makeFigure = (mat = figureMat) => {
    const g = new THREE.Group();
    const legGeo = new THREE.CapsuleGeometry(0.07, 0.5, 4, 8);
    [-0.085, 0.085].forEach((x) => {
      const leg = new THREE.Mesh(legGeo, mat);
      leg.position.set(x, 0.38, x > 0 ? 0.03 : -0.02);
      leg.castShadow = true;
      g.add(leg);
    });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.34, 6, 10), mat);
    torso.position.set(0, 1.06, 0);
    torso.castShadow = true;
    g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), mat);
    head.position.set(0, 1.54, 0);
    head.castShadow = true;
    g.add(head);
    [-0.22, 0.22].forEach((x) => {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 4, 8), mat);
      arm.position.set(x, 1.07, 0);
      arm.rotation.z = x > 0 ? -0.1 : 0.1;
      arm.castShadow = true;
      g.add(arm);
    });
    return g;
  };
  const makeTree = (scale = 1, pit = true) => {
    const g = new THREE.Group();
    g.userData.noCollide = true; // 树冠包围盒太大，不参与行走碰撞
    if (pit) {
      addBox(g, 1.65 * scale, 0.035, 1.65 * scale, 0, 0.018, 0, soilMat, { castShadow: false });
      const b = 0.055 * scale;
      addBox(g, 1.65 * scale, 0.06, b, 0, 0.03, 0.825 * scale, borderMat, { castShadow: false });
      addBox(g, 1.65 * scale, 0.06, b, 0, 0.03, -0.825 * scale, borderMat, { castShadow: false });
    }
    addCyl(g, 0.12 * scale, 0.17 * scale, 2.7 * scale, 0, 1.35 * scale, 0, trunkMat, 10);
    addIco(g, 1.28 * scale, 0, 3.65 * scale, 0.05 * scale, greenMat, 1, [0.2, 0.5, 0.1]);
    addIco(g, 0.92 * scale, 0.82 * scale, 3.25 * scale, 0.25 * scale, greenLightMat, 1, [0.8, 0.4, 0.3]);
    addIco(g, 0.8 * scale, -0.7 * scale, 3.3 * scale, -0.28 * scale, greenDarkMat, 1, [0.3, 1.1, 0.5]);
    addIco(g, 0.7 * scale, 0.1 * scale, 4.35 * scale, -0.35 * scale, greenMat, 1, [0.6, 0.2, 0.7]);
    return g;
  };
  const placedProps = [];
  const place = (group, x, y, z, ry = 0) => {
    group.position.set(x, y, z);
    group.rotation.y = ry;
    root.add(group);
    placedProps.push(group);
    return group;
  };

  // ---------------------------------------------------------------- 一层：东北 · 佣人房
  const maidRug = new THREE.Group();
  addBox(maidRug, 1.9, 0.012, 1.9, 0, 0.006, 0, fabricWarmMat, { castShadow: false });
  place(maidRug, 4.45, GROUND + 0.014, 6.35, 0);
  reg(maidRug, 6, 'pop', { delay: 0.22, dur: 0.34 });
  const maidBed = place(makeBed(1.25, 2.0, fabricWarmMat), 5.48, GROUND + 0.02, 6.3, 0);
  reg(maidBed, 6, 'pop', { delay: 0.28, dur: 0.36 });
  const maidDesk = new THREE.Group();
  maidDesk.add(makeDesk(1.2, 0.5));
  place(maidDesk, 3.5, GROUND + 0.02, 4.0, 0);
  reg(maidDesk, 6, 'pop', { delay: 0.32, dur: 0.32 });
  const maidChair = place(makeChair(woodDarkMat, accentMat), 3.5, GROUND + 0.02, 4.78, Math.PI);
  reg(maidChair, 6, 'pop', { delay: 0.36, dur: 0.3 });
  const maidWardrobe = new THREE.Group();
  addBox(maidWardrobe, 0.5, 1.9, 1.2, 0, 0.95, 0, fabricMat);
  addBox(maidWardrobe, 0.02, 1.82, 1.16, -0.26, 0.95, 0, darkMat);
  place(maidWardrobe, 6.58, GROUND + 0.02, 6.65, 0);
  reg(maidWardrobe, 6, 'pop', { delay: 0.4, dur: 0.32 });

  // ---------------------------------------------------------------- 一层：北侧 · 餐厅
  const diningG = new THREE.Group();
  diningG.add(makeDiningTable(1.8, 1.0, 0.74));
  [
    [-0.45, -0.78, 0],
    [0.45, -0.78, 0],
    [-0.45, 0.78, Math.PI],
    [0.45, 0.78, Math.PI],
  ].forEach(([x, z, ry]) => {
    const ch = makeChair(woodDarkMat, fabricMat);
    ch.position.set(x, 0, z);
    ch.rotation.y = ry;
    diningG.add(ch);
  });
  addCyl(diningG, 0.014, 0.014, 1.4, 0, 2.25, 0, frameMat, 8);
  addCyl(diningG, 0.3, 0.2, 0.16, 0, 1.58, 0, frameMat, 20);
  place(diningG, 9.4, GROUND + 0.02, 6.0, 0);
  reg(diningG, 6, 'pop', { delay: 0.34, dur: 0.38 });

  const diningRug = new THREE.Group();
  addBox(diningRug, 3.0, 0.012, 2.4, 0, 0.006, 0, fabricWarmMat, { castShadow: false });
  place(diningRug, 9.4, GROUND + 0.014, 6.0, 0);
  reg(diningRug, 6, 'pop', { delay: 0.28, dur: 0.34 });

  // ---------------------------------------------------------------- 一层：东翼 · 厨房
  const kitchenE = new THREE.Group();
  // L 形台面：北墙 + 东墙
  addBox(kitchenE, 3.6, 0.86, 0.62, 0.15, 0.43, -1.18, fabricMat);
  addBox(kitchenE, 3.66, 0.05, 0.68, 0.15, 0.885, -1.18, stoneMat);
  addBox(kitchenE, 0.62, 0.86, 2.2, 2.58, 0.43, 0.25, fabricMat);
  addBox(kitchenE, 0.68, 0.05, 2.26, 2.58, 0.885, 0.25, stoneMat);
  addBox(kitchenE, 0.62, 0.02, 0.4, -0.75, 0.915, -1.14, stoneDarkMat, { castShadow: false });
  addBox(kitchenE, 0.34, 0.24, 0.08, -0.75, 0.95, -1.3, frameMat);
  addBox(kitchenE, 0.58, 0.02, 0.72, 2.56, 0.915, 0.7, stoneDarkMat, { castShadow: false });
  addBox(kitchenE, 0.5, 0.08, 0.48, 2.55, 0.945, 0.7, frameMat);
  // 吊柜
  addBox(kitchenE, 3.6, 0.68, 0.34, 0.15, 1.88, -1.31, woodFurnMat);
  place(kitchenE, 15.0, GROUND + 0.02, 5.6, 0);
  reg(kitchenE, 6, 'pop', { delay: 0.34, dur: 0.36 });

  // ---------------------------------------------------------------- 一层：东翼 · 客厅
  const livingRug = new THREE.Group();
  addBox(livingRug, 3.8, 0.015, 3.8, 0, 0.008, 0, fabricWarmMat, { castShadow: false });
  place(livingRug, 15.0, GROUND + 0.014, 10.6, 0);
  reg(livingRug, 6, 'pop', { delay: 0.22, dur: 0.36 });
  const sofaE = place(makeSofa(2.5, fabricMat, accentMat), 14.95, GROUND + 0.02, 8.85, 0);
  reg(sofaE, 6, 'pop', { delay: 0.28, dur: 0.36 });
  const tableE = place(makeCoffeeTable(1.2, 0.64, 0.36), 14.95, GROUND + 0.02, 10.25, 0);
  reg(tableE, 6, 'pop', { delay: 0.32, dur: 0.34 });
  const armE1 = place(makeArmchair(fabricMat, accentMat), 13.35, GROUND + 0.02, 11.35, 0.8);
  reg(armE1, 6, 'pop', { delay: 0.36, dur: 0.34 });
  const armE2 = place(makeArmchair(fabricMat, accentMat), 16.55, GROUND + 0.02, 11.35, -0.8);
  reg(armE2, 6, 'pop', { delay: 0.38, dur: 0.34 });
  const sideboardE = new THREE.Group();
  addBox(sideboardE, 2.2, 0.76, 0.42, 0, 0.42, 0, woodFurnMat);
  addBox(sideboardE, 2.24, 0.04, 0.46, 0, 0.82, 0, stoneMat);
  addBox(sideboardE, 0.34, 0.28, 0.12, -0.65, 0.98, 0, accentMat);
  place(sideboardE, 12.37, GROUND + 0.02, 13.1, Math.PI / 2);
  reg(sideboardE, 6, 'pop', { delay: 0.42, dur: 0.34 });

  // ---------------------------------------------------------------- 一层：门厅 / 过厅
  const hallRugG = new THREE.Group();
  addBox(hallRugG, 2.2, 0.012, 3.2, 0, 0.006, 0, fabricWarmMat, { castShadow: false });
  place(hallRugG, 8.2, GROUND + 0.014, 12.6, 0);
  reg(hallRugG, 6, 'pop', { delay: 0.24, dur: 0.34 });
  const hallBenchG = new THREE.Group();
  addBox(hallBenchG, 1.5, 0.07, 0.38, 0, 0.43, 0, woodFurnMat);
  addBox(hallBenchG, 0.06, 0.42, 0.34, -0.66, 0.21, 0, darkMat);
  addBox(hallBenchG, 0.06, 0.42, 0.34, 0.66, 0.21, 0, darkMat);
  addBox(hallBenchG, 1.3, 0.08, 0.34, 0, 0.5, 0, accentMat);
  place(hallBenchG, 10.2, GROUND + 0.02, 15.2, 0);
  reg(hallBenchG, 6, 'pop', { delay: 0.3, dur: 0.34 });

  // ---------------------------------------------------------------- 一层：西侧服务带 · 洗衣房 / 卫生间 / 内卫 / 老人房
  const laundry = new THREE.Group();
  addBox(laundry, 0.65, 0.85, 0.65, -1.15, 0.425, -0.35, fabricMat);
  addBox(laundry, 0.65, 0.85, 0.65, -1.15, 0.425, 0.4, fabricMat);
  addBox(laundry, 0.04, 0.36, 0.46, -0.81, 0.48, -0.35, darkMat, { castShadow: false });
  addBox(laundry, 0.04, 0.36, 0.46, -0.81, 0.48, 0.4, darkMat, { castShadow: false });
  addBox(laundry, 1.3, 0.05, 0.6, 0.55, 0.86, 0.75, stoneMat);
  addBox(laundry, 1.3, 0.8, 0.56, 0.55, 0.42, 0.75, woodFurnMat);
  addBox(laundry, 2.2, 0.32, 0.3, 0.2, 1.25, -0.95, woodFurnMat);
  place(laundry, 1.8, GROUND + 0.02, 11.25, 0);
  reg(laundry, 6, 'pop', { delay: 0.36, dur: 0.36 });

  const makeBathGroup = (withTub) => {
    const g = new THREE.Group();
    if (withTub) {
      addBox(g, 1.65, 0.55, 0.72, -0.72, 0.275, 0.98, fabricMat);
      addBox(g, 1.45, 0.02, 0.52, -0.72, 0.565, 0.98, waterMat, { castShadow: false });
    }
    addBox(g, 0.42, 0.35, 0.16, 1.1, 0.55, 1.26, fabricMat);
    addBox(g, 0.38, 0.07, 0.45, 1.1, 0.42, 1.08, fabricMat);
    addBox(g, 0.82, 0.12, 0.45, 1.05, 0.45, -1.12, stoneMat);
    addCyl(g, 0.15, 0.15, 0.03, 1.05, 0.52, -1.12, darkMat, 16);
    return g;
  };
  const bathG = makeBathGroup(true);
  place(bathG, 1.8, GROUND + 0.02, 14.1, 0);
  reg(bathG, 6, 'pop', { delay: 0.4, dur: 0.36 });

  const ensuiteG = new THREE.Group();
  addBox(ensuiteG, 1.1, 0.04, 0.92, -0.85, 0.02, 0, stoneMat);
  addBox(ensuiteG, 1.05, 1.95, 0.03, -0.85, 1.0, 0.45, glassMat, { castShadow: false });
  addBox(ensuiteG, 1.05, 1.95, 0.03, -0.85, 1.0, -0.45, glassMat, { castShadow: false });
  addBox(ensuiteG, 0.03, 1.95, 0.9, -0.33, 1.0, 0, glassMat, { castShadow: false });
  addBox(ensuiteG, 0.4, 0.16, 0.44, 0.75, 0.4, 0.32, fabricMat);
  addBox(ensuiteG, 0.42, 0.35, 0.16, 0.75, 0.5, 0.5, fabricMat);
  addBox(ensuiteG, 0.62, 0.12, 0.4, 0.72, 0.45, -0.38, stoneMat);
  addCyl(ensuiteG, 0.13, 0.13, 0.03, 0.72, 0.52, -0.38, darkMat, 16);
  place(ensuiteG, 1.8, GROUND + 0.02, 16.65, 0);
  reg(ensuiteG, 6, 'pop', { delay: 0.44, dur: 0.36 });

  const elderRug = new THREE.Group();
  addBox(elderRug, 3.0, 0.012, 2.9, 0, 0.006, 0, fabricWarmMat, { castShadow: false });
  place(elderRug, 2.55, GROUND + 0.016, 19.85, 0);
  reg(elderRug, 6, 'pop', { delay: 0.34, dur: 0.34 });
  const elderBed = place(makeBed(1.5, 1.95, fabricWarmMat), 1.45, GROUND + 0.02, 19.85, Math.PI / 2);
  reg(elderBed, 6, 'pop', { delay: 0.4, dur: 0.38 });
  const elderSide = new THREE.Group();
  addBox(elderSide, 0.45, 0.42, 0.42, 0, 0.21, 0, woodFurnMat);
  addCyl(elderSide, 0.11, 0.13, 0.22, 0, 0.53, 0, fabricMat, 16);
  place(elderSide, 0.78, GROUND + 0.02, 18.78, 0);
  reg(elderSide, 6, 'pop', { delay: 0.44, dur: 0.3 });
  const elderWardrobe = new THREE.Group();
  addBox(elderWardrobe, 0.56, 2.2, 1.7, 0, 1.1, 0, fabricMat);
  addBox(elderWardrobe, 0.02, 2.1, 1.66, -0.29, 1.1, 0, darkMat);
  place(elderWardrobe, 5.6, GROUND + 0.02, 19.2, 0);
  reg(elderWardrobe, 6, 'pop', { delay: 0.46, dur: 0.36 });
  const elderChair = place(makeArmchair(fabricMat, accentMat), 4.15, GROUND + 0.02, 21.0, Math.PI);
  reg(elderChair, 6, 'pop', { delay: 0.5, dur: 0.34 });

  // ---------------------------------------------------------------- 二层：书房
  const studyU = new THREE.Group();
  studyU.add(makeDesk(1.5, 0.6));
  place(studyU, 4.8, UPPER + 0.02, 4.05, 0);
  reg(studyU, 6, 'pop', { delay: 0.32, dur: 0.34 });
  const studyUChair = place(makeChair(woodDarkMat, accentMat), 4.8, UPPER + 0.02, 4.95, Math.PI);
  reg(studyUChair, 6, 'pop', { delay: 0.36, dur: 0.3 });
  const studyUShelf = place(makeBookcase(1.6, 2.0, 0.36), 2.9, UPPER + 0.02, 6.1, Math.PI / 2);
  reg(studyUShelf, 6, 'pop', { delay: 0.4, dur: 0.34 });
  const studyURug = new THREE.Group();
  addBox(studyURug, 2.3, 0.012, 2.2, 0, 0.006, 0, fabricWarmMat, { castShadow: false });
  place(studyURug, 4.9, UPPER + 0.014, 6.0, 0);
  reg(studyURug, 6, 'pop', { delay: 0.32, dur: 0.34 });

  // ---------------------------------------------------------------- 二层：娱乐间
  const recRug = new THREE.Group();
  addBox(recRug, 3.3, 0.015, 2.5, 0, 0.008, 0, fabricWarmMat, { castShadow: false });
  place(recRug, 9.35, UPPER + 0.016, 6.1, 0);
  reg(recRug, 6, 'pop', { delay: 0.32, dur: 0.34 });
  const recSofa = place(makeSofa(2.2, fabricMat, accentMat), 9.3, UPPER + 0.02, 7.15, Math.PI);
  reg(recSofa, 6, 'pop', { delay: 0.38, dur: 0.36 });
  const recTable = place(makeCoffeeTable(1.0, 0.55, 0.34), 9.3, UPPER + 0.02, 6.2, 0);
  reg(recTable, 6, 'pop', { delay: 0.42, dur: 0.34 });
  const recChair = place(makeArmchair(fabricMat, accentMat), 10.9, UPPER + 0.02, 6.25, -Math.PI / 2);
  reg(recChair, 6, 'pop', { delay: 0.46, dur: 0.34 });
  const recConsole = new THREE.Group();
  addBox(recConsole, 2.0, 0.42, 0.38, 0, 0.25, 0, woodFurnMat);
  addBox(recConsole, 0.9, 0.6, 0.05, 0, 0.85, -0.05, darkMat);
  place(recConsole, 9.35, UPPER + 0.02, 3.95, 0);
  reg(recConsole, 6, 'pop', { delay: 0.5, dur: 0.34 });

  // ---------------------------------------------------------------- 二层：储物间
  const storageShelf = new THREE.Group();
  storageShelf.add(makeBookcase(2.2, 2.0, 0.38));
  place(storageShelf, 0.32, UPPER + 0.02, 11.2, Math.PI / 2);
  reg(storageShelf, 6, 'pop', { delay: 0.4, dur: 0.34 });
  const storageBoxes = new THREE.Group();
  addBox(storageBoxes, 0.5, 0.36, 0.42, -0.5, 0.18, 0, woodFurnMat);
  addBox(storageBoxes, 0.46, 0.32, 0.4, 0.0, 0.16, 0.05, fabricWarmMat);
  addBox(storageBoxes, 0.52, 0.3, 0.44, 0.55, 0.15, 0, woodFurnMat);
  place(storageBoxes, 1.4, UPPER + 0.02, 12.15, 0);
  reg(storageBoxes, 6, 'pop', { delay: 0.44, dur: 0.32 });

  // ---------------------------------------------------------------- 二层：卫生间 / 内卫
  const bathU = makeBathGroup(true);
  place(bathU, 1.8, UPPER + 0.02, 14.1, 0);
  reg(bathU, 6, 'pop', { delay: 0.42, dur: 0.36 });

  const ensuiteU = new THREE.Group();
  addBox(ensuiteU, 1.1, 0.04, 0.92, -0.85, 0.02, 0, stoneMat);
  addBox(ensuiteU, 1.05, 1.95, 0.03, -0.85, 1.0, 0.45, glassMat, { castShadow: false });
  addBox(ensuiteU, 1.05, 1.95, 0.03, -0.85, 1.0, -0.45, glassMat, { castShadow: false });
  addBox(ensuiteU, 0.03, 1.95, 0.9, -0.33, 1.0, 0, glassMat, { castShadow: false });
  addBox(ensuiteU, 0.4, 0.16, 0.44, 0.75, 0.4, 0.32, fabricMat);
  addBox(ensuiteU, 0.42, 0.35, 0.16, 0.75, 0.5, 0.5, fabricMat);
  addBox(ensuiteU, 0.62, 0.12, 0.4, 0.72, 0.45, -0.38, stoneMat);
  addCyl(ensuiteU, 0.13, 0.13, 0.03, 0.72, 0.52, -0.38, darkMat, 16);
  place(ensuiteU, 1.8, UPPER + 0.02, 16.65, 0);
  reg(ensuiteU, 6, 'pop', { delay: 0.46, dur: 0.36 });

  // ---------------------------------------------------------------- 二层：过厅
  const hallRunner = new THREE.Group();
  addBox(hallRunner, 1.2, 0.012, 3.6, 0, 0.006, 0, fabricWarmMat, { castShadow: false });
  place(hallRunner, 4.8, UPPER + 0.016, 13.4, 0);
  reg(hallRunner, 6, 'pop', { delay: 0.3, dur: 0.34 });
  const hallConsole = new THREE.Group();
  addBox(hallConsole, 1.3, 0.75, 0.36, 0, 0.4, 0, woodFurnMat);
  addBox(hallConsole, 1.34, 0.04, 0.4, 0, 0.8, 0, stoneMat);
  addBox(hallConsole, 0.34, 0.26, 0.11, -0.35, 0.95, 0, accentMat);
  place(hallConsole, 5.78, UPPER + 0.02, 11.8, Math.PI / 2);
  reg(hallConsole, 6, 'pop', { delay: 0.44, dur: 0.34 });

  // ---------------------------------------------------------------- 二层：次卧（x[6,12] z[9.9,15.6]）
  const secondaryRug = new THREE.Group();
  addBox(secondaryRug, 3.2, 0.012, 3.2, 0, 0.006, 0, fabricWarmMat, { castShadow: false });
  place(secondaryRug, 9.4, UPPER + 0.016, 12.3, 0);
  reg(secondaryRug, 6, 'pop', { delay: 0.34, dur: 0.34 });
  const bedSecondary = place(makeBed(1.65, 2.05, fabricWarmMat), 9.6, UPPER + 0.02, 14.1, 0);
  reg(bedSecondary, 6, 'pop', { delay: 0.4, dur: 0.38 });
  const wardrobeS = new THREE.Group();
  addBox(wardrobeS, 0.56, 2.2, 1.8, 0, 1.1, 0, fabricMat);
  addBox(wardrobeS, 0.02, 2.1, 1.76, 0.29, 1.1, 0, darkMat);
  place(wardrobeS, 6.4, UPPER + 0.02, 11.7, 0);
  reg(wardrobeS, 6, 'pop', { delay: 0.42, dur: 0.36 });
  const deskS = new THREE.Group();
  deskS.add(makeDesk(1.2, 0.55));
  place(deskS, 11.5, UPPER + 0.02, 13.0, -Math.PI / 2);
  reg(deskS, 6, 'pop', { delay: 0.46, dur: 0.34 });
  const chairS = place(makeChair(woodDarkMat, accentMat), 10.85, UPPER + 0.02, 13.0, Math.PI / 2);
  reg(chairS, 6, 'pop', { delay: 0.5, dur: 0.3 });

  // ---------------------------------------------------------------- 二层：主卧
  const masterRug = new THREE.Group();
  addBox(masterRug, 3.3, 0.012, 3.1, 0, 0.006, 0, fabricWarmMat, { castShadow: false });
  place(masterRug, 2.55, UPPER + 0.016, 19.85, 0);
  reg(masterRug, 6, 'pop', { delay: 0.34, dur: 0.34 });
  const masterBed = place(makeBed(1.8, 2.1, accentMat), 1.52, UPPER + 0.02, 19.85, Math.PI / 2);
  reg(masterBed, 6, 'pop', { delay: 0.4, dur: 0.38 });
  const bedside = new THREE.Group();
  addBox(bedside, 0.45, 0.42, 0.42, 0, 0.21, 0, woodFurnMat);
  addCyl(bedside, 0.11, 0.13, 0.22, 0, 0.53, 0, fabricMat, 16);
  place(bedside, 0.78, UPPER + 0.02, 18.62, 0);
  reg(bedside, 6, 'pop', { delay: 0.44, dur: 0.3 });
  const wardrobeM = new THREE.Group();
  addBox(wardrobeM, 0.56, 2.2, 1.8, 0, 1.1, 0, fabricMat);
  addBox(wardrobeM, 0.02, 2.1, 1.76, -0.29, 1.1, 0, darkMat);
  place(wardrobeM, 5.6, UPPER + 0.02, 19.1, 0);
  reg(wardrobeM, 6, 'pop', { delay: 0.46, dur: 0.36 });
  const benchM = new THREE.Group();
  addBox(benchM, 1.2, 0.07, 0.38, 0, 0.43, 0, woodFurnMat);
  addBox(benchM, 0.06, 0.42, 0.34, -0.52, 0.21, 0, darkMat);
  addBox(benchM, 0.06, 0.42, 0.34, 0.52, 0.21, 0, darkMat);
  addBox(benchM, 1.0, 0.09, 0.34, 0, 0.51, 0, accentMat);
  place(benchM, 3.2, UPPER + 0.02, 19.85, Math.PI / 2);
  reg(benchM, 6, 'pop', { delay: 0.5, dur: 0.32 });

  // ---------------------------------------------------------------- 入口庭院：水池、休憩椅、树池
  const pool = new THREE.Group();
  addBox(pool, 2.6, 0.07, 2.2, 0, 0.035, 0, stoneDarkMat);
  addBox(pool, 2.34, 0.055, 1.94, 0, 0.075, 0, waterMat, { castShadow: false });
  addBox(pool, 0.5, 0.075, 0.75, -0.45, 0.105, 0.04, stoneMat);
  addBox(pool, 0.5, 0.075, 0.75, 0.45, 0.105, 0.04, stoneMat);
  place(pool, 8.35, 0.11, 19.15, 0);
  reg(pool, 6, 'pop', { delay: 0.3, dur: 0.42 });

  const courtChair1 = place(makeArmchair(fabricMat, accentMat), 10.75, 0.12, 18.5, -Math.PI / 2);
  reg(courtChair1, 6, 'pop', { delay: 0.4, dur: 0.34 });
  const courtChair2 = place(makeArmchair(fabricMat, accentMat), 10.75, 0.12, 19.8, -Math.PI / 2);
  reg(courtChair2, 6, 'pop', { delay: 0.44, dur: 0.34 });
  const courtTable = new THREE.Group();
  addCyl(courtTable, 0.22, 0.22, 0.04, 0, 0.38, 0, woodFurnMat, 20);
  addCyl(courtTable, 0.03, 0.12, 0.36, 0, 0.18, 0, frameMat, 12);
  place(courtTable, 10.8, 0.12, 19.15, 0);
  reg(courtTable, 6, 'pop', { delay: 0.48, dur: 0.3 });

  const courtPlanter = new THREE.Group();
  courtPlanter.userData.noCollide = true;
  courtPlanter.add(makePlanter(0.85, 0.85, 0.42));
  const courtTree = makeTree(0.52, false);
  courtTree.position.set(0, 0.4, 0);
  courtPlanter.add(courtTree);
  place(courtPlanter, 11.35, 0.12, 21.25, 0.6);
  reg(courtPlanter, 6, 'pop', { delay: 0.46, dur: 0.42 });

  // 东翼南侧的深色砾石带（对应一层平面图客厅南侧的卵石铺地）
  const gravel = new THREE.Group();
  addBox(gravel, 5.4, 0.05, 1.65, 0, 0.025, 0, soilMat, { castShadow: false });
  for (let i = 0; i < 18; i++) {
    const gx = -2.4 + ((i * 0.73) % 4.8);
    const gz = -0.58 + ((i * 0.41) % 1.16);
    const m = addIco(gravel, 0.09 + (i % 3) * 0.025, gx, 0.055, gz, i % 2 ? stoneMat : stoneDarkMat, 0);
    m.scale.y = 0.35;
  }
  place(gravel, 14.95, 0.0, 16.65, 0);
  reg(gravel, 6, 'pop', { delay: 0.28, dur: 0.34 });

  // 主入口雨棚与踏步（南立面，正对入口庭院）
  const entryGroup = new THREE.Group();
  entryGroup.position.set(7.2, 0.09, 15.6);
  addBox(entryGroup, 2.2, 0.06, 1.15, 0, 0.03, 0.65, stoneMat, { castShadow: false });
  addBox(entryGroup, 2.6, 0.12, 1.35, 0, 2.72, 0.68, slabMat);
  addBox(entryGroup, 0.055, 2.72, 0.055, -1.1, 1.36, 1.25, frameMat);
  addBox(entryGroup, 0.055, 2.72, 0.055, 1.1, 1.36, 1.25, frameMat);
  root.add(entryGroup);
  reg(entryGroup, 6, 'pop', { delay: 0.32, dur: 0.38 });

  const doorDetail = new THREE.Group();
  doorDetail.position.set(8.03, GROUND + 1.1, 15.73);
  addBox(doorDetail, 0.04, 0.5, 0.04, 0, 0.03, 0, frameMat);
  addBox(doorDetail, 0.32, 0.04, 0.045, -0.13, 0.22, 0.02, frameMat);
  root.add(doorDetail);
  reg(doorDetail, 6, 'pop', { delay: 0.36, dur: 0.3 });

  // ---------------------------------------------------------------- 盆栽（仅室内与入口庭院）
  const potDefs = [
    [17.35, GROUND + 0.02, 14.9, 0.28, 0.46, 0.55, 0.5],
    [12.65, GROUND + 0.02, 14.9, 0.24, 0.42, 0.5, 0.54],
    [6.65, GROUND + 0.02, 11.2, 0.28, 0.46, 0.55, 0.52],
    [11.4, UPPER + 0.02, 15.1, 0.22, 0.38, 0.45, 0.58],
    [11.45, UPPER + 0.02, 7.35, 0.24, 0.4, 0.48, 0.6],
    [10.95, 0.12, 16.3, 0.26, 0.44, 0.5, 0.56],
  ];
  potDefs.forEach(([x, y, z, r, h, p, delay]) => {
    const pot = makePot(r, h, p);
    place(pot, x, y, z, 0.4);
    reg(pot, 6, 'pop', { delay, dur: 0.34 });
  });

  // ---------------------------------------------------------------- 场地树木
  const treeDefs = [
    [-2.05, 1.55, 0.95, 0.2],
    [-2.2, 13.0, 0.9, 1.1],
    [-1.75, 22.6, 0.88, 0.7],
    [4.15, 23.55, 0.82, 2.0],
    [20.35, 19.25, 0.8, 1.6],
  ];
  treeDefs.forEach(([x, z, s, ry], i) => {
    const t = makeTree(s, true);
    place(t, x, 0.0, z, ry);
    reg(t, 6, 'pop', { delay: 0.36 + i * 0.05, dur: 0.42 });
  });

  // 场地边缘绿篱
  const hedgeE = new THREE.Group();
  addBox(hedgeE, 0.55, 0.5, 4.0, 0, 0.25, 0, soilMat);
  for (let i = 0; i < 6; i++) {
    addIco(hedgeE, 0.32, 0.0, 0.57, -1.6 + i * 0.64, i % 2 ? greenMat : greenLightMat, 1, [0.2, i, 0.1]);
  }
  place(hedgeE, 21.2, 0.0, -1.1, 0);
  reg(hedgeE, 6, 'pop', { delay: 0.48, dur: 0.4 });

  const hedgeW = new THREE.Group();
  addBox(hedgeW, 4.2, 0.42, 0.55, 0, 0.21, 0, soilMat);
  for (let i = 0; i < 6; i++) {
    addIco(hedgeW, 0.31, -1.75 + i * 0.7, 0.5, 0.0, i % 2 ? greenLightMat : greenMat, 1, [0.4, i, 0.2]);
  }
  place(hedgeW, -3.72, 0.0, 7.4, Math.PI / 2);
  reg(hedgeW, 6, 'pop', { delay: 0.52, dur: 0.4 });

  // ---------------------------------------------------------------- 人物（只出现在首层室内与入口庭院）
  const figureDefs = [
    [9.0, 0.12, 16.75, 2.8, figureMat],
    [6.95, 0.12, 20.45, -0.3, figureLightMat],
    [10.95, GROUND + 0.02, 10.65, -1.6, figureMat],
  ];
  figureDefs.forEach(([x, y, z, ry, mat], i) => {
    const f = makeFigure(mat);
    place(f, x, y, z, ry);
    reg(f, 6, 'pop', { delay: 0.55 + i * 0.04, dur: 0.34 });
  });

  // ================================================================== 第一人称导航数据
  // 楼梯体量（不可穿越；楼层切换用 Q）/ 二层楼梯井 / 庭院水池 的行走阻挡
  addBlocker(0.62, 2.18, 4.1, 7.72, GROUND, UPPER - 0.02, { kind: 'stair' });
  addBlocker(0.32, 2.48, 3.72, 7.76, UPPER, UPPER + 1.8, { kind: 'stairwell' });
  addBlocker(7.02, 9.68, 18.02, 20.28, 0.11, 0.5, { kind: 'pool' });

  // 大件家具 / 盆栽 / 绿篱：从已摆放物件的包围盒生成碰撞（树冠跳过）
  root.updateMatrixWorld(true);
  {
    const box = new THREE.Box3();
    for (const g of placedProps) {
      if (g.userData.noCollide) continue;
      box.setFromObject(g);
      const w = box.max.x - box.min.x;
      const d = box.max.z - box.min.z;
      const hh = box.max.y - box.min.y;
      if (hh < 0.3 || w * d < 0.12) continue;
      // 世界坐标 → 平面坐标（根节点偏移 -9, -10.95）
      addBlocker(box.min.x + 9, box.max.x + 9, box.min.z + 10.95, box.max.z + 10.95, box.min.y, box.max.y, {
        kind: 'prop',
      });
    }
  }

  const regions = {
    1: [
      { x1: -0.05, x2: 12.08, z1: 3.55, z2: 15.82, y: GROUND, name: '主楼一层' },
      { x1: -0.05, x2: 6.05, z1: 15.45, z2: 21.95, y: GROUND, name: '西南房间' },
      { x1: 11.95, x2: 18.05, z1: -0.05, z2: 15.82, y: GROUND, name: '东翼（车库 / 厨房 / 客厅）' },
      { x1: 6.0, x2: 12.25, z1: 15.45, z2: 22.0, y: 0.11, name: '主入口庭院' },
      { x1: SITE.x1 + 0.15, x2: SITE.x2 - 0.15, z1: SITE.z1 + 0.15, z2: SITE.z2 - 0.15, y: 0.0, name: '场地' },
    ],
    2: [
      { x1: -0.05, x2: 12.15, z1: 3.55, z2: 15.82, y: UPPER, name: '二层主楼' },
      { x1: -0.05, x2: 6.05, z1: 15.45, z2: 21.95, y: UPPER, name: '二层主卧 / 过厅' },
      { x1: 11.95, x2: 18.0, z1: 0.2, z2: 15.46, y: MID + 0.22, name: '东翼低屋面' },
    ],
  };
  const floorAt = (px, pz, level) => {
    const list = regions[level] || regions[1];
    for (const r of list) {
      if (px >= r.x1 && px <= r.x2 && pz >= r.z1 && pz <= r.z2) return r.y;
    }
    return null;
  };

  const smoothDoor = (t) => t * t * (3 - 2 * t);
  const updateDoors = (dt) => {
    for (const d of doors) {
      if (d.openAmt !== d.target) {
        const step = Math.min(0.05, dt || 0.016) * 4.4;
        d.openAmt = d.target > d.openAmt ? Math.min(d.target, d.openAmt + step) : Math.max(d.target, d.openAmt - step);
      }
      const e = smoothDoor(d.openAmt);
      for (const l of d.leaves) l.obj.rotation.y = l.baseRot + l.delta * e;
      // 开门指令一下达就放行（不必等门扇转完）；关门时等门扇基本合上才挡人
      d.blocker.active = d.target ? false : d.openAmt < 0.35;
    }
  };
  const toggleDoor = (d) => {
    if (!d) return;
    d.target = d.target ? 0 : 1;
    if (d.target === 1) d.blocker.active = false;
  };
  updateDoors(0.016);

  const nav = {
    colliders,
    doors,
    regions,
    floorAt,
    start: {
      1: [7.2, 17.35, 0],
      2: [4.8, 13.55, 0],
    },
    eyeHeight: 1.62,
    radius: 0.27,
  };

  // ================================================================== 昼夜 / 剖切
  const dayCol = {
    site: new THREE.Color(0xd9d1c3),
    siteNight: new THREE.Color(0x2c323d),
    border: new THREE.Color(0xb9ae9d),
    borderNight: new THREE.Color(0x434a57),
    hemiSky: new THREE.Color(0xfff8ec),
    hemiSkyNight: new THREE.Color(0x4b5f7f),
    hemiGround: new THREE.Color(0x9c8e7c),
    hemiGroundNight: new THREE.Color(0x1b2230),
    sun: new THREE.Color(0xfff2df),
    sunNight: new THREE.Color(0x8798c4),
  };
  const woodMats = [woodFloorMat, woodFurnMat, woodDarkMat];
  const woodBase = woodMats.map((m) => m.color.clone());
  const deckMats = [courtPavingMat, driveMat];

  const setNightMix = (m) => {
    hemi.intensity = lerp(0.95, 0.28, m);
    hemi.color.copy(dayCol.hemiSky).lerp(dayCol.hemiSkyNight, m);
    hemi.groundColor.copy(dayCol.hemiGround).lerp(dayCol.hemiGroundNight, m);
    sun.intensity = lerp(2.35, 0.42, m);
    sun.color.copy(dayCol.sun).lerp(dayCol.sunNight, m);
    fill.intensity = lerp(0.34, 0.12, m);
    siteMat.color.copy(dayCol.site).lerp(dayCol.siteNight, m);
    borderMat.color.copy(dayCol.border).lerp(dayCol.borderNight, m);
    grid.material.opacity = lerp(0.22, 0.1, m);
    shadowMat.opacity = lerp(0.5, 0.55, m);
    interiorLights.forEach((it) => {
      it.light.intensity = lerp(1.2, it.night, m);
    });
    woodMats.forEach((mat, i) => {
      mat.color.copy(woodBase[i]).lerp(new THREE.Color(0xa79d92), m * 0.55);
    });
    deckMats.forEach((mat) => {
      mat.color.copy(new THREE.Color(0xffffff)).lerp(new THREE.Color(0x9c948b), m * 0.7);
    });
    renderer.toneMappingExposure = lerp(1.05, 1.16, m);
  };

  const setCut = (h) => {
    clipPlane.constant = h >= 7.9 ? 100 : h;
  };

  applyTime(STAGES[STAGES.length - 1].end);
  setNightMix(0);
  setCut(8);

  return { applyTime, setNightMix, setCut, clipPlane, root, updateDoors, toggleDoor, nav };
}
