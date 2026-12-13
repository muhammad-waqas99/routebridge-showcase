import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface VanRenderState {
  /** Linear speed along road in px/sec */
  velocity: number;
  /** Target heading in radians (0 = straight down +Y in screen space, + = right, - = left) */
  heading: number;
  /** Whether the van is currently parked at a card stop */
  parked: boolean;
  /** Which side of the road the active card sits on ('left' | 'right' | 'center') */
  cardSide: 'left' | 'right' | 'center';
  /** Whether the sliding passenger door should open (e.g. boarding stop / approved) */
  doorOpen: boolean;
}

export interface RealisticVanController {
  updateState: (next: VanRenderState) => void;
  dispose: () => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  srgb = true,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates an anatomically accurate, real-life commercial high-roof shuttle van
 * (Ford Transit / Mercedes Sprinter style) with sculpted tumblehome upper cabin,
 * sloped aerodynamic hood, recessed panoramic tinted glass revealing full cabin
 * seats & dashboard, slatted front grille, wrap-around LED headlights, dual-arm
 * wing mirrors, roof HVAC unit & illuminated shuttle sign, sliding curb-side door,
 * flared wheel arches, multi-spoke alloy wheels with brake discs/calipers, and
 * rear twin barn doors with vertical tail-lights.
 */
export function mountRealisticVan(
  host: HTMLElement,
  reducedMotion: boolean,
  onReady?: () => void
): RealisticVanController | null {
  const isSoftwareGl = detectSoftwareWebGL();
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  const initW = host.clientWidth || 300;
  const initH = host.clientHeight || 320;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH);
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';

  host.insertBefore(renderer.domElement, host.firstChild);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(27, initW / initH, 0.1, 80);

  // Studio reflection environment (RoomEnvironment) for realistic automotive clearcoat & chrome
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  renderer.toneMappingExposure = 1.08;

  const hemi = new THREE.HemisphereLight(0xfafaf7, 0x3b3d3a, 0.72);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff6e5, 1.1);
  keyLight.position.set(6, 11, 7);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xf4f2eb, 0.68);
  rimLight.position.set(-7, 6, -6);
  scene.add(rimLight);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const contactShadowTex = makeCanvasTexture(
    256,
    256,
    (ctx) => {
      ctx.clearRect(0, 0, 256, 256);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(128, 128, 120, 120, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(128, 128, 92, 92, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.44)';
      ctx.beginPath();
      ctx.ellipse(128, 128, 62, 62, 0, 0, Math.PI * 2);
      ctx.fill();
    },
    true,
    maxAniso
  );
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.35, 6.6),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.008;
  contactShadow.material.opacity = 0.96;
  scene.add(contactShadow);

  let shadowFloor: THREE.Mesh | null = null;
  if (!isSoftwareGl) {
    shadowFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.ShadowMaterial({ opacity: 0.34 })
    );
    shadowFloor.rotation.x = -Math.PI / 2;
    shadowFloor.position.y = 0.01;
    shadowFloor.receiveShadow = true;
    scene.add(shadowFloor);
  }

  // ---------- PBR Automotive Materials (RouteBridge Golden Yellow + Dark Graphite Trim) ----------
  const paintYellow = new THREE.MeshPhysicalMaterial({
    color: 0xeeb014,
    roughness: 0.28,
    metalness: 0.14,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.78,
  });

  const brandYellowMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a1c1f,
    roughness: 0.42,
    metalness: 0.36,
    clearcoat: 0.72,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.85,
  });

  const claddingDark = new THREE.MeshStandardMaterial({
    color: 0x121315,
    roughness: 0.82,
    metalness: 0.1,
  });

  const chassisUnder = new THREE.MeshStandardMaterial({
    color: 0x090a0b,
    roughness: 0.92,
    metalness: 0.12,
  });

  const chromeTrim = new THREE.MeshStandardMaterial({
    color: 0xe6e8ec,
    roughness: 0.14,
    metalness: 0.94,
    envMapIntensity: 1.2,
  });

  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xd9dde2,
    roughness: 0.24,
    metalness: 0.86,
  });

  const tireBumpTex = makeCanvasTexture(
    256,
    64,
    (ctx) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, 256, 64);
      ctx.fillStyle = '#202020';
      for (let x = 0; x < 256; x += 16) {
        ctx.fillRect(x, 6, 7, 22);
        ctx.fillRect(x + 8, 36, 7, 22);
      }
    },
    false,
    maxAniso
  );
  tireBumpTex.wrapS = THREE.RepeatWrapping;
  tireBumpTex.wrapT = THREE.RepeatWrapping;
  tireBumpTex.repeat.set(6, 1);

  const tireRubber = new THREE.MeshStandardMaterial({
    color: 0x17181a,
    roughness: 0.88,
    metalness: 0.02,
    bumpMap: tireBumpTex,
    bumpScale: 0.015,
  });

  const glassTinted = new THREE.MeshPhysicalMaterial({
    color: 0x090b0a,
    roughness: 0.04,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.35,
  });

  const windshieldGlass = new THREE.MeshPhysicalMaterial({
    color: 0x0b0d0c,
    roughness: 0.04,
    metalness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.45,
  });

  const interiorCloth = new THREE.MeshStandardMaterial({
    color: 0x2a2b27,
    roughness: 0.85,
    metalness: 0.0,
  });

  const sageAccent = new THREE.MeshStandardMaterial({
    color: 0xb8d8ba,
    roughness: 0.38,
    metalness: 0.04,
  });

  const hvacWhite = new THREE.MeshStandardMaterial({
    color: 0xf7f6f1,
    roughness: 0.35,
    metalness: 0.08,
  });

  const headlightLed = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3d1,
    emissiveIntensity: 1.4,
    roughness: 0.1,
  });

  const headlightYellowDrl = new THREE.MeshStandardMaterial({
    color: 0xf4c542,
    emissive: 0xf4c542,
    emissiveIntensity: 1.15,
    roughness: 0.16,
  });

  const amberSignal = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.75,
    roughness: 0.2,
  });

  const tailLightRed = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0xdc2626,
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });

  const reverseLens = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    emissive: 0xe2e8f0,
    emissiveIntensity: 0.25,
    roughness: 0.15,
  });

  const brakeCaliperMat = new THREE.MeshStandardMaterial({
    color: 0xf4c542,
    roughness: 0.35,
    metalness: 0.22,
  });

  // ---------- Assemble Real-Life Van Hierarchy ----------
  const vanRoot = new THREE.Group();
  const suspensionBody = new THREE.Group();
  vanRoot.add(suspensionBody);

  const trackDisposables: Array<{ dispose: () => void }> = [
    contactShadowTex,
    tireBumpTex,
    paintYellow,
    brandYellowMat,
    claddingDark,
    chassisUnder,
    chromeTrim,
    alloyMat,
    tireRubber,
    glassTinted,
    windshieldGlass,
    interiorCloth,
    sageAccent,
    hvacWhite,
    headlightLed,
    amberSignal,
    tailLightRed,
    reverseLens,
    brakeCaliperMat,
  ];

  function addPart(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    parent: THREE.Object3D = suspensionBody,
    cast = true
  ): THREE.Mesh {
    trackDisposables.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    if (!isSoftwareGl && cast) m.castShadow = true;
    parent.add(m);
    return m;
  }

  // 1. LOWER CHASSIS & SCULPTED BODY BELTLINE (Z+ = Front, Z- = Rear)
  // Lower body profile from rear (-2.74) to front (+2.76) with wheel arch cutouts and hood nose
  const lowerProfile = new THREE.Shape();
  lowerProfile.moveTo(-2.72, 0.36);
  lowerProfile.lineTo(-1.94, 0.36);
  // Rear wheel arch cutout (center z = -1.48, radius = 0.46)
  lowerProfile.absarc(-1.48, 0.42, 0.46, Math.PI, 0, true);
  lowerProfile.lineTo(1.26, 0.36);
  // Front wheel arch cutout (center z = +1.72, radius = 0.46)
  lowerProfile.absarc(1.72, 0.42, 0.46, Math.PI, 0, true);
  lowerProfile.lineTo(2.64, 0.38);
  lowerProfile.quadraticCurveTo(2.78, 0.42, 2.78, 0.66);
  lowerProfile.lineTo(2.74, 0.96);
  lowerProfile.quadraticCurveTo(2.71, 1.12, 2.52, 1.16);
  lowerProfile.lineTo(1.56, 1.24); // hood cowl
  lowerProfile.lineTo(-2.68, 1.24);
  lowerProfile.quadraticCurveTo(-2.74, 1.22, -2.74, 1.12);
  lowerProfile.lineTo(-2.72, 0.36);

  const lowerGeo = new THREE.ExtrudeGeometry(lowerProfile, {
    depth: 1.84,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 3,
    curveSegments: 16,
  });
  lowerGeo.rotateY(-Math.PI / 2);
  lowerGeo.translate(0.92, 0, 0);
  addPart(lowerGeo, paintYellow, 0, 0, 0);

  // 2. UPPER GREENHOUSE CABIN WITH REAL TUMBLEHOME TAPER (Narrows inward toward roof)
  // Using cross-section extrusion along X? Even cleaner: Extrude the Z-Y greenhouse profile with inward bevel/taper + crowned roof!
  const upperProfile = new THREE.Shape();
  upperProfile.moveTo(-2.66, 1.21);
  upperProfile.lineTo(1.54, 1.21);
  upperProfile.lineTo(1.02, 2.18); // Sleek 32-deg A-pillar windshield rake
  upperProfile.quadraticCurveTo(0.95, 2.31, 0.78, 2.33);
  upperProfile.lineTo(-2.52, 2.33);
  upperProfile.quadraticCurveTo(-2.68, 2.32, -2.7, 2.12);
  upperProfile.lineTo(-2.66, 1.21);

  const upperGeo = new THREE.ExtrudeGeometry(upperProfile, {
    depth: 1.66,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.07,
    bevelSegments: 3,
    curveSegments: 12,
  });
  upperGeo.rotateY(-Math.PI / 2);
  upperGeo.translate(0.83, 0, 0);
  // Apply subtle real-world tumblehome: vertices higher in Y pull slightly inward in X
  const uPos = upperGeo.attributes.position;
  for (let i = 0; i < uPos.count; i++) {
    const py = uPos.getY(i);
    const px = uPos.getX(i);
    if (py > 1.25) {
      const t = Math.min(1, (py - 1.25) / 1.1);
      uPos.setX(i, px * (1 - t * 0.095));
    }
  }
  upperGeo.computeVertexNormals();
  addPart(upperGeo, paintYellow, 0, 0, 0);

  // Crowned Roof Panel Cap (subtle dome like a real Sprinter/Transit roof)
  const roofCapGeo = new THREE.CylinderGeometry(0.84, 0.88, 3.3, 18, 1, false, -Math.PI * 0.25, Math.PI * 0.5);
  roofCapGeo.rotateZ(Math.PI / 2);
  roofCapGeo.rotateY(Math.PI / 2);
  roofCapGeo.scale(1.0, 0.14, 1.0);
  addPart(roofCapGeo, paintYellow, 0, 2.29, -0.84);

  // Dark underbody chassis frame
  addPart(new THREE.BoxGeometry(1.56, 0.16, 4.9), chassisUnder, 0, 0.34, -0.02);

  // 3. REALISTIC INTERIOR CABIN (Visible through front windshield & side windows)
  // Interior dark floor & cabin backing wall behind driver
  addPart(new THREE.BoxGeometry(1.54, 0.06, 4.2), chassisUnder, 0, 0.54, -0.35, 0, 0, 0, suspensionBody, false);
  // Dashboard & instrument binnacle
  addPart(new THREE.BoxGeometry(1.52, 0.34, 0.42), claddingDark, 0, 1.14, 1.25, -0.15, 0, 0, suspensionBody, false);
  addPart(new THREE.BoxGeometry(0.46, 0.16, 0.18), interiorCloth, -0.44, 1.32, 1.22, 0.2, 0, 0, suspensionBody, false);
  // Steering column + wheel (left-hand drive)
  addPart(new THREE.CylinderGeometry(0.03, 0.03, 0.32, 10), claddingDark, -0.44, 1.26, 1.05, 0.85, 0, 0, suspensionBody, false);
  addPart(new THREE.TorusGeometry(0.16, 0.022, 10, 22), claddingDark, -0.44, 1.38, 0.92, -0.65, 0, 0, suspensionBody, false);
  // Driver + Passenger front seats with headrests
  [-0.44, 0.44].forEach((sx) => {
    addPart(new THREE.BoxGeometry(0.42, 0.14, 0.44), interiorCloth, sx, 0.92, 0.66, 0, 0, 0, suspensionBody, false);
    addPart(new THREE.BoxGeometry(0.4, 0.62, 0.14), interiorCloth, sx, 1.24, 0.46, -0.14, 0, 0, suspensionBody, false);
    addPart(new THREE.BoxGeometry(0.22, 0.18, 0.1), interiorCloth, sx, 1.62, 0.42, -0.05, 0, 0, suspensionBody, false);
  });
  // 3 Rows of Shuttle Passenger Seats inside rear cabin
  [-0.1, -0.9, -1.7].forEach((sz) => {
    [-0.44, 0.42].forEach((sx) => {
      addPart(new THREE.BoxGeometry(0.4, 0.12, 0.38), interiorCloth, sx, 0.9, sz, 0, 0, 0, suspensionBody, false);
      addPart(new THREE.BoxGeometry(0.38, 0.56, 0.12), interiorCloth, sx, 1.2, sz - 0.16, -0.12, 0, 0, suspensionBody, false);
      addPart(new THREE.BoxGeometry(0.2, 0.15, 0.09), sageAccent, sx, 1.54, sz - 0.2, -0.05, 0, 0, suspensionBody, false);
    });
  });
  // Interior rearview mirror hanging from top of windshield
  addPart(new THREE.BoxGeometry(0.24, 0.07, 0.05), claddingDark, 0, 1.98, 1.08, 0, 0, 0, suspensionBody, false);

  // 4. FRONT FASCIA: WINDSHIELD, WIPERS, GRILLE, BUMPER, WRAP-AROUND HEADLIGHTS, LICENSE PLATE
  // Recessed Windshield Glass + Urethane Gasket Frame + Subtle Tinted Glass Specular Glint
  addPart(new THREE.BoxGeometry(1.62, 0.98, 0.05), claddingDark, 0, 1.72, 1.32, -0.5, 0, 0);
  addPart(new THREE.BoxGeometry(1.5, 0.86, 0.055), windshieldGlass, 0, 1.72, 1.33, -0.5, 0, 0, suspensionBody, false);
  const windshieldGlareMat = new THREE.MeshBasicMaterial({
    color: 0xe2e6eb,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
  });
  trackDisposables.push(windshieldGlareMat);
  addPart(new THREE.BoxGeometry(0.11, 0.7, 0.012), windshieldGlareMat, -0.36, 1.74, 1.356, -0.5, 0, 0.35, suspensionBody, false);
  [-0.36, 0.28].forEach((wx) => {
    addPart(new THREE.BoxGeometry(0.03, 0.52, 0.028), claddingDark, wx + 0.16, 1.39, 1.54, -0.48, 0, -1.12);
  });

  // Front Hood Sculpted Seam Lines, Cowl Vent & Yellow Hood Emblem Crest
  addPart(new THREE.BoxGeometry(1.36, 0.03, 0.16), claddingDark, 0, 1.25, 1.58, 0.12, 0, 0);
  addPart(new THREE.BoxGeometry(0.28, 0.025, 0.06), brandYellowMat, 0, 1.13, 2.48, -0.35, 0, 0);
  // Front Grille Housing + Slats + Chrome Emblem Bar
  addPart(new THREE.BoxGeometry(1.22, 0.34, 0.07), claddingDark, 0, 0.82, 2.75, -0.06, 0, 0);
  [-0.08, 0, 0.08].forEach((gy) => {
    addPart(new THREE.BoxGeometry(1.12, 0.022, 0.08), chromeTrim, 0, 0.82 + gy, 2.77, -0.06, 0, 0);
  });
  // Center RouteBridge Badge on Grille
  addPart(new THREE.CylinderGeometry(0.088, 0.088, 0.05, 20), chromeTrim, 0, 0.82, 2.79, Math.PI / 2, 0, 0);
  addPart(new THREE.CylinderGeometry(0.068, 0.068, 0.055, 20), brandYellowMat, 0, 0.82, 2.795, Math.PI / 2, 0, 0);
  addPart(new THREE.BoxGeometry(1.16, 0.034, 0.075), brandYellowMat, 0, 0.65, 2.76, -0.06, 0, 0);

  // Heavy-Duty Textured Front Bumper + Lower Air Dam + Fog Lights
  addPart(new THREE.BoxGeometry(1.94, 0.26, 0.24), claddingDark, 0, 0.45, 2.73);
  addPart(new THREE.BoxGeometry(1.06, 0.12, 0.06), chassisUnder, 0, 0.42, 2.83);
  // Bumper wrap-around side corners
  [-1, 1].forEach((s) => {
    addPart(new THREE.BoxGeometry(0.14, 0.26, 0.48), claddingDark, s * 0.94, 0.45, 2.58);
    // Fog lights with yellow lower bezel accent
    addPart(new THREE.CylinderGeometry(0.068, 0.068, 0.05, 16), brandYellowMat, s * 0.72, 0.46, 2.83, Math.PI / 2, 0, 0);
    addPart(new THREE.CylinderGeometry(0.048, 0.048, 0.055, 16), headlightLed, s * 0.72, 0.46, 2.835, Math.PI / 2, 0, 0);

    // Swept-back Wrap-around Headlight Cluster with RouteBridge Yellow DRL Signature
    const hlGroup = new THREE.Group();
    hlGroup.position.set(s * 0.76, 0.86, 2.68);
    hlGroup.rotation.y = s * 0.22;
    suspensionBody.add(hlGroup);
    addPart(new THREE.BoxGeometry(0.38, 0.22, 0.14), claddingDark, 0, 0, 0, 0, 0, 0, hlGroup);
    addPart(new THREE.BoxGeometry(0.32, 0.16, 0.06), chromeTrim, 0, 0, 0.05, 0, 0, 0, hlGroup);
    // RouteBridge Yellow upper DRL brow + white lower LED DRL + projector bulb + yellow corner route light
    addPart(new THREE.BoxGeometry(0.3, 0.026, 0.072), headlightYellowDrl, 0, 0.078, 0.062, 0, 0, 0, hlGroup);
    addPart(new THREE.BoxGeometry(0.28, 0.03, 0.07), headlightLed, 0, -0.055, 0.06, 0, 0, 0, hlGroup);
    addPart(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 16), headlightLed, -s * 0.04, 0.015, 0.06, Math.PI / 2, 0, 0, hlGroup);
    addPart(new THREE.BoxGeometry(0.08, 0.09, 0.07), headlightYellowDrl, s * 0.12, 0.015, 0.06, 0, 0, 0, hlGroup);
  });

  // 5. SIDE PROFILE: FLARED WHEEL ARCHES, LOWER CLADDING, WINDOWS, LIVERY, WING MIRRORS, SLIDING DOOR
  const liveryTex = makeCanvasTexture(
    512,
    256,
    (ctx) => {
      ctx.clearRect(0, 0, 512, 256);
      // Dark graphite belt stripe + light green verified accent line
      ctx.fillStyle = '#181A17';
      ctx.fillRect(10, 168, 492, 16);
      ctx.fillStyle = '#B8D8BA';
      ctx.fillRect(10, 186, 492, 6);
      // RouteBridge mark badge
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.roundRect(22, 44, 92, 92, 16);
      ctx.fill();
      ctx.fillStyle = '#F4C542';
      ctx.beginPath();
      ctx.roundRect(28, 50, 80, 80, 12);
      ctx.fill();
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(44, 108);
      ctx.bezierCurveTo(54, 66, 82, 66, 92, 108);
      ctx.stroke();
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(44, 108, 8, 0, Math.PI * 2);
      ctx.arc(92, 108, 8, 0, Math.PI * 2);
      ctx.fill();
      // Brand wordmark in crisp dark ink on golden-yellow body
      ctx.fillStyle = '#111111';
      ctx.font = '700 54px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('RouteBridge', 130, 84);
      ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = '#242620';
      ctx.fillText('VERIFIED COLLEGE SHUTTLE', 132, 128);
    },
    true,
    maxAniso
  );
  trackDisposables.push(liveryTex);

  // Sliding passenger door group on curb side (+X)
  const slidingDoorGroup = new THREE.Group();
  suspensionBody.add(slidingDoorGroup);

  [-1, 1].forEach((side) => {
    const xBody = side * 0.985;
    const xGlass = side * 0.905;

    // Lower body side cladding panels (between arches, front overhang, rear overhang)
    addPart(new THREE.BoxGeometry(0.06, 0.24, 2.22), claddingDark, xBody, 0.44, 0.12);
    addPart(new THREE.BoxGeometry(0.06, 0.22, 0.48), claddingDark, xBody, 0.44, 2.38);
    addPart(new THREE.BoxGeometry(0.06, 0.22, 0.68), claddingDark, xBody, 0.44, -2.35);

    // Flared molded wheel arch trims (front & rear)
    [1.72, -1.48].forEach((wz) => {
      const flareGeo = new THREE.TorusGeometry(0.47, 0.045, 10, 24, Math.PI);
      flareGeo.rotateY(Math.PI / 2);
      addPart(flareGeo, claddingDark, side * 0.985, 0.42, wz);
    });

    // Side amber marker LEDs along lower cladding
    [-2.2, 0.15, 2.35].forEach((mz) => {
      addPart(new THREE.BoxGeometry(0.03, 0.035, 0.12), amberSignal, side * 1.015, 0.45, mz);
    });

    // Cab Door Window (tapered forward edge + quarter glass)
    const cabWin = new THREE.Shape();
    cabWin.moveTo(0.45, 0);
    cabWin.lineTo(1.26, 0);
    cabWin.lineTo(0.92, 0.58);
    cabWin.lineTo(0.45, 0.58);
    cabWin.closePath();
    const cabWinGeo = new THREE.ExtrudeGeometry(cabWin, { depth: 0.03, bevelEnabled: false });
    cabWinGeo.rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
    // Align cab window into Z-Y plane along side wall
    const cwFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.62, 0.78),
      claddingDark
    );
    cwFrame.position.set(xGlass, 1.66, 0.88);
    cwFrame.rotation.z = side * 0.09;
    suspensionBody.add(cwFrame);
    trackDisposables.push(cwFrame.geometry);

    const cwGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.52, 0.68),
      glassTinted
    );
    cwGlass.position.set(xGlass, 1.66, 0.88);
    cwGlass.rotation.z = side * 0.09;
    suspensionBody.add(cwGlass);
    trackDisposables.push(cwGlass.geometry);

    // Front cab door shut lines & handle
    addPart(new THREE.BoxGeometry(0.02, 0.72, 0.015), claddingDark, xBody, 0.88, 0.42);
    addPart(new THREE.BoxGeometry(0.05, 0.055, 0.18), claddingDark, side * 1.005, 1.12, 0.58);

    // Dual-arm Commercial Wing Mirrors
    const mGroup = new THREE.Group();
    mGroup.position.set(side * 1.02, 1.46, 1.38);
    suspensionBody.add(mGroup);
    addPart(new THREE.BoxGeometry(0.24, 0.035, 0.04), claddingDark, side * 0.11, 0.12, 0, 0, 0, side * 0.12, mGroup);
    addPart(new THREE.BoxGeometry(0.24, 0.035, 0.04), claddingDark, side * 0.11, -0.08, 0, 0, 0, -side * 0.1, mGroup);
    addPart(new THREE.BoxGeometry(0.11, 0.34, 0.18), claddingDark, side * 0.22, 0.03, -0.02, 0, 0, 0, mGroup);
    addPart(new THREE.BoxGeometry(0.02, 0.18, 0.14), chromeTrim, side * 0.22, 0.09, -0.1, 0, 0, 0, mGroup);
    addPart(new THREE.BoxGeometry(0.02, 0.09, 0.13), chromeTrim, side * 0.22, -0.08, -0.1, 0, 0, 0, mGroup);
    // Side turn signal & RouteBridge yellow trim strip on mirror housing
    addPart(new THREE.BoxGeometry(0.03, 0.04, 0.11), headlightYellowDrl, side * 0.268, 0.03, 0.02, 0, 0, 0, mGroup);
    addPart(new THREE.BoxGeometry(0.11, 0.028, 0.184), brandYellowMat, side * 0.22, 0.185, -0.02, 0, 0, 0, mGroup);

    if (side > 0) {
      // CURB SIDE (+X): Animated Sliding Passenger Door + Retracted Step + Track Rail
      addPart(new THREE.BoxGeometry(0.03, 0.025, 1.65), chromeTrim, side * 0.995, 1.24, -0.55); // stainless sliding rail
      addPart(new THREE.BoxGeometry(0.14, 0.04, 1.06), alloyMat, side * 1.03, 0.3, -0.22); // passenger side step
      // Sliding door body + yellow beltline trim + window + handle inside slidingDoorGroup
      addPart(new THREE.BoxGeometry(0.045, 0.72, 1.1), paintYellow, side * 0.992, 0.88, -0.2, 0, 0, 0, slidingDoorGroup);
      addPart(new THREE.BoxGeometry(0.052, 0.038, 1.08), brandYellowMat, side * 0.996, 1.2, -0.2, 0, 0, 0, slidingDoorGroup);
      addPart(new THREE.BoxGeometry(0.04, 0.62, 1.1), claddingDark, side * 0.915, 1.66, -0.2, 0, 0, side * 0.09, slidingDoorGroup);
      addPart(new THREE.BoxGeometry(0.046, 0.52, 1.0), glassTinted, side * 0.915, 1.66, -0.2, 0, 0, side * 0.09, slidingDoorGroup, false);
      addPart(new THREE.BoxGeometry(0.05, 0.055, 0.18), claddingDark, side * 1.015, 1.12, 0.2, 0, 0, 0, slidingDoorGroup);
      // Rear fixed passenger bay window behind sliding door + yellow rear quarter belt stripe
      addPart(new THREE.BoxGeometry(0.04, 0.62, 1.56), claddingDark, xGlass, 1.66, -1.62, 0, 0, side * 0.09);
      addPart(new THREE.BoxGeometry(0.045, 0.52, 1.46), glassTinted, xGlass, 1.66, -1.62, 0, 0, side * 0.09, suspensionBody, false);
      addPart(new THREE.BoxGeometry(0.05, 0.036, 1.62), brandYellowMat, side * 0.994, 1.2, -1.68);
    } else {
      // DRIVER SIDE (-X): Two full passenger bay windows + fuel cap + continuous yellow beltline stripe
      addPart(new THREE.BoxGeometry(0.04, 0.62, 1.22), claddingDark, xGlass, 1.66, -0.24, 0, 0, side * 0.09);
      addPart(new THREE.BoxGeometry(0.045, 0.52, 1.12), glassTinted, xGlass, 1.66, -0.24, 0, 0, side * 0.09, suspensionBody, false);
      addPart(new THREE.BoxGeometry(0.04, 0.62, 1.44), claddingDark, xGlass, 1.66, -1.66, 0, 0, side * 0.09);
      addPart(new THREE.BoxGeometry(0.045, 0.52, 1.34), glassTinted, xGlass, 1.66, -1.66, 0, 0, side * 0.09, suspensionBody, false);
      addPart(new THREE.BoxGeometry(0.05, 0.036, 2.9), brandYellowMat, side * 0.994, 1.2, -1.04);
      // Fuel filler flap
      addPart(new THREE.BoxGeometry(0.025, 0.18, 0.18), claddingDark, xBody, 0.88, 0.12);
    }

    // Side RouteBridge Livery Decal (placed cleanly on rear lower side panel)
    const liveryPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 0.85),
      new THREE.MeshBasicMaterial({ map: liveryTex, transparent: true })
    );
    liveryPlane.position.set(side * 1.002, 0.9, -1.62);
    liveryPlane.rotation.y = side * (Math.PI / 2);
    suspensionBody.add(liveryPlane);
    trackDisposables.push(liveryPlane.geometry);
    trackDisposables.push(liveryPlane.material);
  });

  // 6. ROOF EQUIPMENT: HVAC CLIMATE POD, ROOF RAILS, YELLOW SHUTTLE HEADER SIGN, ROUTE LIGHTS, ANTENNA
  const hvacGroup = new THREE.Group();
  hvacGroup.position.set(0, 2.38, -0.65);
  suspensionBody.add(hvacGroup);
  addPart(new THREE.BoxGeometry(1.06, 0.16, 1.18), claddingDark, 0, 0.06, 0, 0, 0, 0, hvacGroup);
  addPart(new THREE.BoxGeometry(0.84, 0.08, 0.96), hvacWhite, 0, 0.14, -0.04, 0, 0, 0, hvacGroup);
  addPart(new THREE.BoxGeometry(0.98, 0.032, 1.1), brandYellowMat, 0, 0.016, 0, 0, 0, 0, hvacGroup);
  addPart(new THREE.BoxGeometry(0.7, 0.04, 0.18), claddingDark, 0, 0.15, 0.42, 0, 0, 0, hvacGroup);

  [-0.64, 0.64].forEach((rx) => {
    addPart(new THREE.BoxGeometry(0.055, 0.06, 3.32), claddingDark, rx, 2.36, -0.82);
    addPart(new THREE.BoxGeometry(0.025, 0.025, 0.18), headlightYellowDrl, rx, 2.38, 0.62);
    addPart(new THREE.BoxGeometry(0.025, 0.025, 0.18), headlightYellowDrl, rx, 2.38, -2.18);
  });

  addPart(new THREE.BoxGeometry(0.84, 0.12, 0.25), claddingDark, 0, 2.35, 0.68);
  addPart(new THREE.BoxGeometry(0.7, 0.068, 0.045), headlightYellowDrl, 0, 2.35, 0.805);
  [-0.58, 0.58].forEach((cx) => {
    addPart(new THREE.BoxGeometry(0.1, 0.05, 0.065), headlightYellowDrl, cx, 2.34, 0.86);
  });

  // Rear Roof Shark-Fin Antenna
  addPart(new THREE.ConeGeometry(0.045, 0.16, 6), claddingDark, 0, 2.42, -2.32, -0.35, 0, 0);

  // RouteBridge yellow lower rocker sill trim + rear door yellow step trim
  [-1, 1].forEach((side) => {
    addPart(new THREE.BoxGeometry(0.072, 0.052, 2.2), brandYellowMat, side * 0.992, 0.56, 0.12);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff3d1,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    trackDisposables.push(beamMat);
    const beamMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 1.75), beamMat);
    beamMesh.rotation.x = -Math.PI / 2;
    beamMesh.position.set(side * 0.68, 0.017, 3.72);
    vanRoot.add(beamMesh);
    trackDisposables.push(beamMesh.geometry);
  });

  // 7. REAR FASCIA: TWIN BARN DOORS, WINDOWS, VERTICAL TAIL-LIGHTS, STEP BUMPER, EXHAUST
  // Twin Barn Door Vertical Seam & Hinges
  addPart(new THREE.BoxGeometry(0.018, 1.72, 0.02), claddingDark, 0, 1.38, -2.79);
  [-0.86, 0.86].forEach((hx) => {
    [0.85, 1.85].forEach((hy) => {
      addPart(new THREE.BoxGeometry(0.06, 0.06, 0.05), claddingDark, hx, hy, -2.79);
    });
  });
  // Rear Windows + Rear Wiper
  [-0.42, 0.42].forEach((wx) => {
    addPart(new THREE.BoxGeometry(0.68, 0.62, 0.03), claddingDark, wx, 1.76, -2.76, 0.08, 0, 0);
    addPart(new THREE.BoxGeometry(0.6, 0.54, 0.04), glassTinted, wx, 1.76, -2.765, 0.08, 0, 0, suspensionBody, false);
  });
  addPart(new THREE.BoxGeometry(0.025, 0.28, 0.02), claddingDark, -0.36, 1.56, -2.78, 0, 0, 0.7);
  // High-mount 3rd Brake Light (CHMSL)
  addPart(new THREE.BoxGeometry(0.36, 0.055, 0.05), tailLightRed, 0, 2.26, -2.74);

  // Vertical Stacked Tail-Light Clusters
  [-1, 1].forEach((s) => {
    const tx = s * 0.88;
    addPart(new THREE.BoxGeometry(0.16, 0.68, 0.08), claddingDark, tx, 1.04, -2.77);
    addPart(new THREE.BoxGeometry(0.11, 0.34, 0.09), tailLightRed, tx, 1.19, -2.78);
    addPart(new THREE.BoxGeometry(0.11, 0.14, 0.09), amberSignal, tx, 0.94, -2.78);
    addPart(new THREE.BoxGeometry(0.11, 0.11, 0.09), reverseLens, tx, 0.8, -2.78);
  });

  // Rear Step Bumper + Anti-Slip Tread + Exhaust Pipe
  addPart(new THREE.BoxGeometry(1.94, 0.24, 0.22), claddingDark, 0, 0.45, -2.76);
  addPart(new THREE.BoxGeometry(1.24, 0.04, 0.16), alloyMat, 0, 0.58, -2.8);
  // Exhaust tailpipe under rear-left
  addPart(new THREE.CylinderGeometry(0.038, 0.038, 0.34, 12), chromeTrim, -0.58, 0.3, -2.68, Math.PI / 2, 0, 0);

  // Rear bumper RouteBridge yellow accent band
  addPart(new THREE.BoxGeometry(1.78, 0.038, 0.06), brandYellowMat, 0, 0.54, -2.84);
  addPart(new THREE.BoxGeometry(0.36, 0.04, 0.04), brandYellowMat, 0, 1.38, -2.79);

  // License Plates ("RB 01") Front & Rear
  const plateTex = makeCanvasTexture(
    192,
    64,
    (ctx) => {
      ctx.fillStyle = '#FAFAF7';
      ctx.fillRect(0, 0, 192, 64);
      ctx.fillStyle = '#F4C542';
      ctx.fillRect(0, 0, 26, 64);
      ctx.fillStyle = '#111111';
      ctx.fillRect(26, 0, 4, 64);
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, 188, 60);
      ctx.fillStyle = '#111111';
      ctx.font = '700 34px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RB 01', 109, 34);
    },
    true,
    maxAniso
  );
  trackDisposables.push(plateTex);
  const plateMat = new THREE.MeshBasicMaterial({ map: plateTex });
  trackDisposables.push(plateMat);

  [
    { z: 2.86, y: 0.47, ry: 0 },
    { z: -2.81, y: 0.98, ry: Math.PI },
  ].forEach((p) => {
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.18), plateMat);
    pm.position.set(p.ry === 0 ? 0 : -0.34, p.y, p.z);
    pm.rotation.y = p.ry;
    suspensionBody.add(pm);
    trackDisposables.push(pm.geometry);
  });

  // 8. REALISTIC MULTI-PART WHEELS, BRAKE DISCS, CALIPERS & ALLOY RIMS
  // Lathed tire cross-section for real rounded shoulder profile
  const tirePts = [
    new THREE.Vector2(0.24, -0.115),
    new THREE.Vector2(0.35, -0.125),
    new THREE.Vector2(0.39, -0.095),
    new THREE.Vector2(0.395, 0),
    new THREE.Vector2(0.39, 0.095),
    new THREE.Vector2(0.35, 0.125),
    new THREE.Vector2(0.24, 0.115),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 28);
  tireGeo.rotateZ(Math.PI / 2);
  trackDisposables.push(tireGeo);

  const rimDrumGeo = new THREE.CylinderGeometry(0.245, 0.245, 0.22, 24);
  rimDrumGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.24, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.03, 20);
  discGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.06, 0.12, 0.08);
  const spokeGeo = new THREE.BoxGeometry(0.03, 0.44, 0.045);
  const lugGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.23, 8);
  lugGeo.rotateZ(Math.PI / 2);
  const rimRingGeo = new THREE.TorusGeometry(0.238, 0.017, 10, 28);
  rimRingGeo.rotateY(Math.PI / 2);
  trackDisposables.push(rimDrumGeo, hubGeo, discGeo, caliperGeo, spokeGeo, lugGeo, rimRingGeo);

  const wheelSpins: THREE.Group[] = [];
  const frontSteerPivots: THREE.Group[] = [];

  const wheelOffsets: Array<[number, number, boolean]> = [
    [-0.92, 1.72, true],
    [0.92, 1.72, true],
    [-0.92, -1.48, false],
    [0.92, -1.48, false],
  ];

  wheelOffsets.forEach(([wx, wz, isFront]) => {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, 0.395, wz);
    vanRoot.add(steerPivot);

    // Stationary brake disc + yellow caliper inside wheel
    const disc = new THREE.Mesh(discGeo, chromeTrim);
    disc.position.x = wx > 0 ? -0.05 : 0.05;
    steerPivot.add(disc);

    const caliper = new THREE.Mesh(caliperGeo, brakeCaliperMat);
    caliper.position.set(wx > 0 ? -0.055 : 0.055, 0.08, -0.09);
    steerPivot.add(caliper);

    const spinGroup = new THREE.Group();
    steerPivot.add(spinGroup);

    const tireMesh = new THREE.Mesh(tireGeo, tireRubber);
    if (!isSoftwareGl) tireMesh.castShadow = true;
    spinGroup.add(tireMesh);

    const rimDrum = new THREE.Mesh(rimDrumGeo, alloyMat);
    spinGroup.add(rimDrum);

    const hub = new THREE.Mesh(hubGeo, headlightYellowDrl);
    spinGroup.add(hub);

    const rimAccentRing = new THREE.Mesh(rimRingGeo, headlightYellowDrl);
    rimAccentRing.position.x = wx > 0 ? 0.114 : -0.114;
    spinGroup.add(rimAccentRing);

    // 6-spoke star alloy rim + 6 lug nuts
    for (let k = 0; k < 3; k++) {
      const spoke = new THREE.Mesh(spokeGeo, alloyMat);
      spoke.rotation.x = (k * Math.PI) / 3;
      spoke.position.x = wx > 0 ? 0.09 : -0.09;
      spinGroup.add(spoke);
    }
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      const lug = new THREE.Mesh(lugGeo, chromeTrim);
      lug.position.set(wx > 0 ? 0.015 : -0.015, Math.sin(a) * 0.095, Math.cos(a) * 0.095);
      spinGroup.add(lug);
    }

    wheelSpins.push(spinGroup);
    if (isFront) frontSteerPivots.push(steerPivot);
  });

  scene.add(vanRoot);

  // ---------- Camera Fit & Resize + WebGL Context Guard ----------
  let disposed = false;
  let readyNotified = false;
  function fitCamera() {
    const w = host.clientWidth || initW;
    const h = host.clientHeight || initH;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = w / h < 1.1 ? 27.5 : 24.5;
    camera.position.set(-5.3, 3.85, 9.15);
    camera.lookAt(0, 1.05, 0.05);
    camera.updateProjectionMatrix();
    if (readyNotified && !disposed) {
      renderer.render(scene, camera);
    }
  }
  const onContextLost = (e: Event) => {
    e.preventDefault();
  };
  const onContextRestored = () => {
    fitCamera();
    if (!disposed) renderer.render(scene, camera);
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

  const ro = new ResizeObserver(fitCamera);
  ro.observe(host);
  fitCamera();

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  // ---------- Smooth Damped Animation & Software-WebGL Loop ----------
  let state: VanRenderState = {
    velocity: 0,
    heading: 0,
    parked: true,
    cardSide: 'center',
    doorOpen: false,
  };

  let curVel = 0;
  let prevVel = 0;
  let curYaw = -0.22;
  let curRoll = 0;
  let curPitch = 0;
  let curDoorZ = 0;
  let bouncePhase = 0;
  let lastTime = performance.now();
  let frameId = 0;

  function stepScene(now: number) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const dampK = reducedMotion ? 1 : 1 - Math.exp(-8 * dt);
    curVel += (state.velocity - curVel) * dampK;
    const accel = (curVel - prevVel) / dt;
    prevVel = curVel;

    // Determine target 3D yaw:
    // Moving down (+Y screen) corresponds to +Z forward in Three.js view.
    // Steering left/right along zig-zag road rotates yaw smoothly; when parked beside a card,
    // subtly angle the van nose toward the card!
    let targetYaw = state.heading * 0.92;
    if (state.parked) {
      if (state.cardSide === 'left') targetYaw = -0.28;
      else if (state.cardSide === 'right') targetYaw = 0.28;
      else targetYaw = -0.22;
    }

    const yawDamp = reducedMotion ? 1 : 1 - Math.exp(-6.5 * dt);
    const prevYaw = curYaw;
    curYaw += (targetYaw - curYaw) * yawDamp;
    const yawRate = (curYaw - prevYaw) / dt;

    // Front wheel steering follows turn rate + road curve
    const steerAngle = THREE.MathUtils.clamp((targetYaw - curYaw) * 2.2 + state.heading * 0.35, -0.52, 0.52);
    frontSteerPivots.forEach((p) => {
      p.rotation.y = steerAngle;
    });

    // Wheel spin proportional to road speed
    const wheelAngle = (curVel * dt) / (58 * 0.395);
    wheelSpins.forEach((w) => {
      w.rotation.x += wheelAngle;
    });

    // Suspension pitch under braking/accel, body roll on zig-zag turns, subtle road heave
    bouncePhase += Math.abs(curVel) * dt * 0.045;
    const speedFactor = Math.min(1, Math.abs(curVel) / 160);
    const targetPitch = THREE.MathUtils.clamp(-accel * 0.000032, -0.055, 0.055);
    const targetRoll = THREE.MathUtils.clamp(-yawRate * 0.045, -0.075, 0.075);

    curPitch += (targetPitch - curPitch) * (1 - Math.exp(-10 * dt));
    curRoll += (targetRoll - curRoll) * (1 - Math.exp(-10 * dt));

    vanRoot.rotation.y = curYaw;
    suspensionBody.position.y = Math.abs(Math.sin(bouncePhase * 2.8)) * 0.015 * speedFactor;
    suspensionBody.rotation.x = curPitch;
    suspensionBody.rotation.z = curRoll;

    // Sliding passenger door slides backward (-Z) smoothly when boarding!
    const targetDoorZ = state.doorOpen ? -0.92 : 0;
    curDoorZ += (targetDoorZ - curDoorZ) * (1 - Math.exp(-6 * dt));
    slidingDoorGroup.position.z = curDoorZ;
    slidingDoorGroup.position.x = curDoorZ < -0.02 ? 0.055 : 0;
  }

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (status === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick(now: number) {
    if (disposed) return;
    stepScene(now);
    renderer.render(scene, camera);
    if (!readyNotified) {
      readyNotified = true;
      onReady?.();
    }
    if (reducedMotion) return;
    if (isSoftwareGl) {
      afterDraw(() => tick(performance.now()));
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick(performance.now());

  return {
    updateState(next: VanRenderState) {
      state = next;
      if (reducedMotion) {
        stepScene(performance.now());
        renderer.render(scene, camera);
      }
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      envRT.dispose();
      trackDisposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
