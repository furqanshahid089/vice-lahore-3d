import * as THREE from 'three';
import { createDayNightCycle } from './daynight.js';
import { addCityDetails } from './city-details.js';
import { createGroundGlowMaterial } from './city-materials.js';
import { SKY_CLOUD_GLSL } from './visual-surfaces.js';
import { createPalmCrownGeometry } from './foliage.js';

/**
 * Vice Coast World Builder
 * - Golden-hour sky dome + dynamic PMREM environment reflections
 * - Coastal boulevard with bike lanes, crosswalks, drainage grates, curb bevels, overhead gantries
 * - Custom wet-asphalt shader parameters (dry -> damp -> puddle reflections)
 * - Pastel Art Deco architecture, swaying palm trees, beach, ocean, elevated overlook ramp
 * - Analytical surface query (height, normal, surfaceType, grip) for Foot-IK & vehicle suspension
 * - Speed zones, vaultable obstacles, collidable AABBs, and cycling traffic signals
 */

export const SURFACE_GRIP = {
  asphalt: 1.0,
  wet: 0.72,
  gravel: 0.62,
  sand: 0.48,
  concrete: 0.94,
};

export const WORLD_BOUNDS = { minX: -72, maxX: 158, minZ: -148, maxZ: 148 };

// Road center coordinates shared with traffic & minimap (WIDE grand Lahore boulevards!)
export const ROAD_LAYOUT = {
  oceanBlvdX: 0,
  oceanBlvdW: 36,
  eastBlvdX: 112,
  eastBlvdW: 26,
  aveNorthZ: -84,
  aveMidZ: 0,
  aveSouthZ: 84,
  aveW: 26,
  overpassX: 60,
  overpassZStart: -64,
  overpassZEnd: 64,
  overpassW: 14,
  overpassPeakY: 4.8,
};

// Waypoint destinations for the minimap route spline (Gulberg III, Lahore — 31.5057°N, 74.3445°E)
export const WAYPOINTS = [
  { name: 'LIBERTY CHOWK', x: 0, z: -84 },
  { name: 'KALMA CHOWK FLYOVER', x: 60, z: 0 },
  { name: 'M.M. ALAM ROAD', x: 112, z: -28 },
  { name: 'GADDAFI STADIUM', x: -24, z: 42 },
  { name: 'LAHORE CANAL BANK', x: -25, z: -22 },
  { name: 'LIBERTY PARKING', x: 34, z: 40 },
];

export function createWorld(scene, renderer) {
  const dayNight = createDayNightCycle();
  const world = {
    wetness: 0.62, // Start in gorgeous damp/puddle golden-hour state
    targetWetness: 0.62,
    wetnessModeIndex: 1, // 0: dry, 1: damp, 2: puddles
    wetnessModes: [
      { id: 'DRY', target: 0.06, label: 'DRY' },
      { id: 'DAMP', target: 0.58, label: 'DAMP' },
      { id: 'PUDDLES', target: 0.96, label: 'PUDDLES' },
    ],
    timeOfDay: 17.7, // 17:42 golden hour
    colliders: [], // Static AABBs: { minX, maxX, minZ, maxZ, maxY, tag }
    vaultables: [], // Low walls/planters: { x, z, halfX, halfZ, topY, baseY }
    speedZones: [
      { name: 'LAHORE CANAL BANK', limit: 35, minX: -72, maxX: -19, minZ: -160, maxZ: -10 },
      { name: 'GADDAFI STADIUM', limit: 30, minX: -72, maxX: -19, minZ: -10, maxZ: 160 },
      { name: 'LIBERTY CHOWK', limit: 35, minX: -22, maxX: 22, minZ: -102, maxZ: -64 },
      { name: 'KALMA FLYOVER', limit: 60, minX: 50, maxX: 70, minZ: -68, maxZ: 68 },
      { name: 'LIBERTY PARKING', limit: 25, minX: 20, maxX: 48, minZ: 18, maxZ: 62 },
      { name: 'M.M. ALAM ROAD', limit: 45, minX: 96, maxX: 164, minZ: -160, maxZ: 160 },
      { name: 'GULBERG III', limit: 40, minX: 19, maxX: 96, minZ: -160, maxZ: 160 },
      { name: 'MAIN BLVD GULBERG', limit: 50, minX: -19, maxX: 19, minZ: -160, maxZ: 160 },
    ],
    palms: [],
    trafficSignals: [], // Intersections with live phase
    signalMeshes: [],
    wetMaterials: [],
    wetUniforms: {
      uWetness: { value: 0.62 },
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(-0.78, 0.24, -0.57).normalize() },
    },
    waypoints: WAYPOINTS,
    activeWaypointIndex: 0,
    oceanMesh: null,
    skyMesh: null,
    sunLight: null,
    hemiLight: null,
    dayNight,
    dayNightLabel: 'GOLDEN HOUR',
    streetLightBulbs: [],
    windowMats: [],
    facadeMats: [],
    lampPositions: [],
    roadSegmentsForMap: [],
    lodDetails: [],
    thunderFlash: 0,
  };

  // --- 1. Golden Hour Sky Dome & Dynamic Environment Reflections ---
  const sunDir = world.wetUniforms.uSunDir.value;
  const skyGeo = new THREE.SphereGeometry(420, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: world.wetUniforms.uSunDir,
      uWetness: world.wetUniforms.uWetness,
      uNight: { value: 0 },
      uTime: world.wetUniforms.uTime,
      uClouds: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldDir;
      uniform vec3 uSunDir;
      uniform float uWetness;
      uniform float uNight;
      uniform float uTime;
      uniform float uClouds;
      ${SKY_CLOUD_GLSL}
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Vivid crisp golden-hour sky: tangerine coral horizon -> bright rose -> deep cobalt zenith
        vec3 horizon = mix(vec3(1.0, 0.62, 0.36), vec3(0.84, 0.56, 0.52), uWetness * 0.35);
        vec3 mid = mix(vec3(0.95, 0.48, 0.52), vec3(0.48, 0.46, 0.66), uWetness * 0.38);
        vec3 zenith = mix(vec3(0.08, 0.42, 0.72), vec3(0.08, 0.28, 0.52), uWetness * 0.35);

        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.26, h));
        col = mix(col, zenith, smoothstep(0.18, 0.85, h));

        // Subtle warm coastal cloud bands
        float cloud = uClouds > 0.0 ? skyClouds(d, uTime) * uClouds : 0.0;
        col = mix(col, mix(vec3(1.0, 0.80, 0.66), vec3(0.55, 0.48, 0.56), uWetness * 0.6), cloud * 0.42);

        // Sun glow & crisp disc
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        col += vec3(1.0, 0.72, 0.45) * pow(sunAmt, 10.0) * (0.48 - uWetness * 0.16);
        col += vec3(1.0, 0.90, 0.75) * smoothstep(0.997, 0.9992, sunAmt) * (1.3 - uWetness * 0.45);

        vec3 nightSky = mix(vec3(0.045, 0.065, 0.13), vec3(0.008, 0.014, 0.045), h);
        gl_FragColor = vec4(mix(col, nightSky, uNight * 0.96), 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyMesh);
  world.skyMesh = skyMesh;

  // Bake golden-hour sky into PMREM envMap so puddles, car paint & Art Deco glass reflect the real sky
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(40, 24, 16), skyMat));
  const envRT = pmrem.fromScene(envScene, 0.02);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.78;
  pmrem.dispose();

  // Razor-sharp clear horizon (no blurry haze!)
  scene.fog = new THREE.FogExp2(0xffb485, 0.00085);

  // Rich golden-hour contrast (no washed-out road exposure!)
  const hemiLight = new THREE.HemisphereLight(0x7cc4e8, 0xd88255, 0.68);
  scene.add(hemiLight);
  world.hemiLight = hemiLight;

  const sunLight = new THREE.DirectionalLight(0xffbd7a, 1.95);
  sunLight.position.copy(sunDir).multiplyScalar(140);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(4096, 4096);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 360;
  const sc = 135;
  sunLight.shadow.camera.left = -sc;
  sunLight.shadow.camera.right = sc;
  sunLight.shadow.camera.top = sc;
  sunLight.shadow.camera.bottom = -sc;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
  world.sunLight = sunLight;

  // Warm rim/fill light from East for pastel Art Deco facades
  const fillLight = new THREE.DirectionalLight(0x74b5bd, 0.52);
  fillLight.position.set(80, 45, 70);
  scene.add(fillLight);

  // --- 3. Procedural Wet-Asphalt & Puddle Roughness Textures ---
  const puddleTex = createPuddleRoughnessTexture();
  const roadNoiseBump = createAsphaltBumpTexture();
  const sandTex = createSandTexture();
  const gravelTex = createGravelTexture();
  const sidewalkTex = createSidewalkTexture();

  // Helper to upgrade road materials with live golden-hour puddle reflection shader
  function applyWetShader(mat) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWetness = world.wetUniforms.uWetness;
      shader.uniforms.uSunDir = world.wetUniforms.uSunDir;
      shader.uniforms.uTime = world.wetUniforms.uTime;
      shader.uniforms.uNight = skyMat.uniforms.uNight;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWetWorldPos;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvWetWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uWetness;
          uniform vec3 uSunDir;
          uniform float uTime;
          uniform float uNight;
          varying vec3 vWetWorldPos;
          float vcHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
          float vcNoise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = vcHash(i);
            float b = vcHash(i + vec2(1.0, 0.0));
            float c = vcHash(i + vec2(0.0, 1.0));
            float d = vcHash(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }
          `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
          #include <roughnessmap_fragment>
          float pNoise = vcNoise(vWetWorldPos.xz * 0.12) * 0.65 + vcNoise(vWetWorldPos.xz * 0.34) * 0.35;
          float puddleMask = smoothstep(0.62 - uWetness * 0.42, 0.78 - uWetness * 0.36, pNoise) * smoothstep(0.12, 0.45, uWetness);
          float dampMask = clamp(uWetness * 0.85, 0.0, 1.0);
          diffuseColor.rgb *= mix(1.0, 0.68, dampMask * 0.75 + puddleMask * 0.25);
          roughnessFactor = mix(roughnessFactor, 0.28, dampMask * 0.7);
          roughnessFactor = mix(roughnessFactor, 0.045, puddleMask);
          `
        )
        .replace(
          '#include <dithering_fragment>',
          /* glsl */ `
          vec3 wetView = normalize(cameraPosition - vWetWorldPos);
          float wetN = vcNoise(vWetWorldPos.xz * 0.12) * 0.65 + vcNoise(vWetWorldPos.xz * 0.34) * 0.35;
          float pM = smoothstep(0.62 - uWetness * 0.42, 0.78 - uWetness * 0.36, wetN) * smoothstep(0.14, 0.45, uWetness);
          // Subtle ripple rings inside puddles when wet
          float ripple = sin(length(fract(vWetWorldPos.xz * 0.42) - 0.5) * 42.0 - uTime * 7.5) * 0.015 * step(0.8, uWetness);
          vec3 reflDir = reflect(-wetView, normalize(vec3(ripple, 1.0, ripple)));
          float fres = pow(1.0 - max(dot(wetView, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
          vec3 skyRefl = mix(vec3(0.98, 0.66, 0.48), vec3(0.18, 0.38, 0.48), clamp(reflDir.y * 2.2, 0.0, 1.0));
          skyRefl = mix(skyRefl, vec3(0.035, 0.06, 0.13), uNight);
          float sunSpec = pow(max(dot(reflDir, normalize(uSunDir)), 0.0), 38.0) * (1.0 - uNight);
          gl_FragColor.rgb += (skyRefl * 0.34 + vec3(1.0, 0.80, 0.58) * sunSpec * 0.95) * pM * (0.28 + fres * 0.72);
          #include <dithering_fragment>
          `
        );
    };
    world.wetMaterials.push(mat);
  }

  // --- 4. Ground Base, Beach & Animated Ocean ---
  // City base slab (warm concrete/turf under blocks)
  const cityGroundMat = new THREE.MeshStandardMaterial({
    color: 0xe6d4b8,
    map: sidewalkTex,
    roughness: 0.86,
    metalness: 0.04,
  });
  const cityGround = new THREE.Mesh(new THREE.PlaneGeometry(240, 340), cityGroundMat);
  cityGround.rotation.x = -Math.PI / 2;
  cityGround.position.set(82, -0.02, 0);
  cityGround.receiveShadow = true;
  scene.add(cityGround);

  // Beach sand sloping smoothly to ocean
  const beachGeo = new THREE.PlaneGeometry(26, 340, 8, 1);
  beachGeo.rotateX(-Math.PI / 2);
  const bPos = beachGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const wx = bPos.getX(i) - 39; // world x from -52 to -26
    const t = THREE.MathUtils.clamp((-26 - wx) / 22, 0, 1);
    bPos.setY(i, -t * 1.75);
  }
  beachGeo.computeVertexNormals();
  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xf0d2a8,
    map: sandTex,
    roughness: 0.92,
    metalness: 0.0,
  });
  const beach = new THREE.Mesh(beachGeo, beachMat);
  beach.position.set(-39, 0.0, 0);
  beach.receiveShadow = true;
  scene.add(beach);

  // Ocean with golden-hour animated waves & sun shimmer
  const oceanGeo = new THREE.PlaneGeometry(280, 420, 40, 40);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: world.wetUniforms.uTime,
      uSunDir: world.wetUniforms.uSunDir,
      uWetness: world.wetUniforms.uWetness,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWPos;
      varying float vWave;
      void main() {
        vec3 p = position;
        float w = sin(p.x * 0.14 + uTime * 1.1) * 0.16 + cos(p.z * 0.11 - uTime * 0.85) * 0.14;
        p.y += w;
        vWave = w;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uWetness;
      varying vec3 vWPos;
      varying float vWave;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWPos);
        vec3 normal = normalize(vec3(sin(vWPos.x * 0.3 + uTime * 1.4) * 0.1, 1.0, cos(vWPos.z * 0.25 - uTime) * 0.1));
        vec3 refl = reflect(-viewDir, normal);
        float fres = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);
        vec3 deepCol = vec3(0.02, 0.44, 0.62);
        vec3 shallowCol = vec3(0.08, 0.78, 0.68);
        float shore = smoothstep(-95.0, -45.0, vWPos.x);
        vec3 base = mix(deepCol, shallowCol, shore);
        vec3 skyCol = mix(vec3(0.99, 0.67, 0.49), vec3(0.55, 0.48, 0.58), uWetness * 0.45);
        float spec = pow(max(dot(refl, normalize(uSunDir)), 0.0), 90.0);
        vec3 col = mix(base, skyCol, clamp(fres * 0.72 + 0.12, 0.0, 0.85));
        col += vec3(1.0, 0.84, 0.60) * spec * (1.8 - uWetness * 0.6);
        // Subtle foam near beach line
        float foam = smoothstep(-49.5, -46.8, vWPos.x + sin(vWPos.z * 0.22 + uTime * 1.8) * 1.1);
        col = mix(col, vec3(0.96, 0.92, 0.86), foam * 0.55);
        gl_FragColor = vec4(col, 0.96);
      }
    `,
    transparent: true,
  });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(-186, -1.18, 0);
  scene.add(ocean);
  world.oceanMesh = ocean;

  // Gravel parking lot (for surface grip demo!)
  const gravelMat = new THREE.MeshStandardMaterial({
    color: 0xa49989,
    map: gravelTex,
    roughness: 0.96,
    metalness: 0.0,
  });
  const gravelLot = new THREE.Mesh(new THREE.PlaneGeometry(24, 38), gravelMat);
  gravelLot.rotation.x = -Math.PI / 2;
  gravelLot.position.set(36, 0.01, 40);
  gravelLot.receiveShadow = true;
  scene.add(gravelLot);

  // Subtle curb framing around gravel lot
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xe3d8c9, roughness: 0.85 });
  const lotBorder = new THREE.Mesh(new THREE.BoxGeometry(24.6, 0.12, 0.4), curbMat);
  lotBorder.position.set(36, 0.06, 59.2);
  scene.add(lotBorder);

  // --- 5. Multi-Lane Ocean Boulevard (Bike Lanes, Crosswalks, Grates, Curb Bevels) ---
  const oceanBlvdTex = createOceanBlvdTexture();
  const oceanBlvdMat = new THREE.MeshStandardMaterial({
    map: oceanBlvdTex,
    roughnessMap: puddleTex,
    bumpMap: roadNoiseBump,
    bumpScale: 0.04,
    roughness: 0.72,
    metalness: 0.18,
  });
  applyWetShader(oceanBlvdMat);
  const oceanBlvd = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_LAYOUT.oceanBlvdW, 320), oceanBlvdMat);
  oceanBlvd.rotation.x = -Math.PI / 2;
  oceanBlvd.position.set(0, 0.02, 0);
  oceanBlvd.receiveShadow = true;
  scene.add(oceanBlvd);
  world.roadSegmentsForMap.push({ x: 0, z: 0, w: ROAD_LAYOUT.oceanBlvdW, h: 320, isMain: true });

  // East Boulevard (M.M. Alam Road — WIDE!)
  const eastRoadTex = createGenericRoadTexture(false);
  const eastRoadMat = new THREE.MeshStandardMaterial({
    map: eastRoadTex,
    roughnessMap: puddleTex,
    bumpMap: roadNoiseBump,
    bumpScale: 0.035,
    roughness: 0.72,
    metalness: 0.18,
  });
  applyWetShader(eastRoadMat);
  const eastBlvd = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_LAYOUT.eastBlvdW, 290), eastRoadMat);
  eastBlvd.rotation.x = -Math.PI / 2;
  eastBlvd.position.set(ROAD_LAYOUT.eastBlvdX, 0.02, 0);
  eastBlvd.receiveShadow = true;
  scene.add(eastBlvd);
  world.roadSegmentsForMap.push({ x: ROAD_LAYOUT.eastBlvdX, z: 0, w: ROAD_LAYOUT.eastBlvdW, h: 290, isMain: false });

  // 3 Wide East-West Avenues connecting Main Blvd and M.M. Alam Rd
  const aveTex = createGenericRoadTexture(true);
  const aveMat = new THREE.MeshStandardMaterial({
    map: aveTex,
    roughnessMap: puddleTex,
    bumpMap: roadNoiseBump,
    bumpScale: 0.035,
    roughness: 0.72,
    metalness: 0.18,
  });
  applyWetShader(aveMat);
  const aveZs = [ROAD_LAYOUT.aveNorthZ, ROAD_LAYOUT.aveMidZ, ROAD_LAYOUT.aveSouthZ];
  aveZs.forEach((az) => {
    const ave = new THREE.Mesh(new THREE.PlaneGeometry(176, ROAD_LAYOUT.aveW), aveMat);
    ave.rotation.x = -Math.PI / 2;
    ave.position.set(68, 0.018, az);
    ave.receiveShadow = true;
    scene.add(ave);
    world.roadSegmentsForMap.push({ x: 68, z: az, w: 176, h: ROAD_LAYOUT.aveW, isMain: false });
  });

  // Painted intersection boxes + zebra crosswalks
  const crosswalkTex = createCrosswalkTexture();
  const crosswalkMat = new THREE.MeshBasicMaterial({ map: crosswalkTex, transparent: true, depthWrite: false });
  const grateMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.55, metalness: 0.75 });
  const patchAsphaltMat = new THREE.MeshStandardMaterial({
    color: 0x2b2f36,
    roughness: 0.65,
    metalness: 0.2,
  });
  applyWetShader(patchAsphaltMat);

  aveZs.forEach((az) => {
    // Clean dark asphalt intersection square
    const ixMesh = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_LAYOUT.oceanBlvdW, ROAD_LAYOUT.aveW), patchAsphaltMat);
    ixMesh.rotation.x = -Math.PI / 2;
    ixMesh.position.set(0, 0.03, az);
    ixMesh.receiveShadow = true;
    scene.add(ixMesh);

    // 4 crosswalks around Ocean Blvd intersection
    const cwOffsets = [
      { x: 0, z: az - ROAD_LAYOUT.aveW / 2 - 1.7, rot: 0, w: ROAD_LAYOUT.oceanBlvdW - 3.6 },
      { x: 0, z: az + ROAD_LAYOUT.aveW / 2 + 1.7, rot: 0, w: ROAD_LAYOUT.oceanBlvdW - 3.6 },
      { x: ROAD_LAYOUT.oceanBlvdW / 2 + 1.7, z: az, rot: Math.PI / 2, w: ROAD_LAYOUT.aveW - 2.4 },
    ];
    cwOffsets.forEach((cw) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(cw.w, 2.8), crosswalkMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = cw.rot;
      m.position.set(cw.x, 0.036, cw.z);
      scene.add(m);
    });

    // Traffic intersection state
    world.trafficSignals.push({
      id: `ix_${az}`,
      x: 0,
      z: az,
      phase: 0, // 0: NS green, 1: NS yellow, 2: EW green, 3: EW yellow
      timer: (az === 0 ? 0 : 4.5),
      reservedBy: null,
    });
    buildTrafficSignalRig(scene, world, 0, az);

    // East intersection too — visible traffic signal + crosswalks!
    const eix = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_LAYOUT.eastBlvdW, ROAD_LAYOUT.aveW), patchAsphaltMat);
    eix.rotation.x = -Math.PI / 2;
    eix.position.set(ROAD_LAYOUT.eastBlvdX, 0.03, az);
    eix.receiveShadow = true;
    scene.add(eix);
    const ecw1 = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_LAYOUT.eastBlvdW - 3, 2.6), crosswalkMat);
    ecw1.rotation.x = -Math.PI / 2;
    ecw1.position.set(ROAD_LAYOUT.eastBlvdX, 0.036, az - ROAD_LAYOUT.aveW / 2 - 1.5);
    scene.add(ecw1);
    const ecw2 = ecw1.clone();
    ecw2.position.z = az + ROAD_LAYOUT.aveW / 2 + 1.5;
    scene.add(ecw2);
    world.trafficSignals.push({
      id: `eix_${az}`,
      x: ROAD_LAYOUT.eastBlvdX,
      z: az,
      phase: 2,
      timer: 1.5,
      reservedBy: null,
    });
    // East Blvd signal rig — one call only (FIX: was duplicated causing z-fighting)
    buildTrafficSignalRig(scene, world, ROAD_LAYOUT.eastBlvdX, az, `eix_${az}`);

    // East Blvd crosswalks
    const eastCwOffsets = [
      { x: ROAD_LAYOUT.eastBlvdX, z: az - ROAD_LAYOUT.aveW / 2 - 1.7, rot: 0, w: ROAD_LAYOUT.eastBlvdW - 2.4 },
      { x: ROAD_LAYOUT.eastBlvdX, z: az + ROAD_LAYOUT.aveW / 2 + 1.7, rot: 0, w: ROAD_LAYOUT.eastBlvdW - 2.4 },
      { x: ROAD_LAYOUT.eastBlvdX + ROAD_LAYOUT.eastBlvdW / 2 + 1.7, z: az, rot: Math.PI / 2, w: ROAD_LAYOUT.aveW - 2.4 },
    ];
    eastCwOffsets.forEach((cw) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(cw.w, 2.8), crosswalkMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = cw.rot;
      m.position.set(cw.x, 0.036, cw.z);
      scene.add(m);
    });
  });

  // Drainage grates along Ocean Blvd curbs — at actual curb edge (±17m) not road centre
  for (let z = -90; z <= 90; z += 18) {
    if (aveZs.some((az) => Math.abs(z - az) < 11)) continue;
    [-17.2, 17.2].forEach((gx) => {
      const grate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.03, 1.5), grateMat);
      grate.position.set(gx, 0.025, z);
      scene.add(grate);
    });
  }

  // Beveled Coastal Promenade & Sidewalks along Ocean Blvd
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xe6dac9,
    map: sidewalkTex,
    roughness: 0.78,
    metalness: 0.05,
  });
  const bevelMat = new THREE.MeshStandardMaterial({ color: 0xcabaa4, roughness: 0.85 });

  // West Promenade (continuous along canal/stadium edge — shifted cleanly outside wide 36m road!)
  const prom = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.22, 320), sidewalkMat);
  prom.position.set(-23.0, 0.11, 0);
  prom.receiveShadow = true;
  scene.add(prom);

  // Curb bevel strip along west road edge
  const westBevel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 320), bevelMat);
  westBevel.position.set(-18.0, 0.10, 0);
  westBevel.rotation.z = -0.35;
  scene.add(westBevel);

  // Seawall & Beach Stairs (for Foot-IK adaptation!)
  const stairZones = [-22, 16, 42];
  for (let z = -96; z < 96; z += 8) {
    const isStair = stairZones.some((sz) => Math.abs(z + 4 - sz) < 4.1);
    if (isStair) continue;
    // Low pastel Art Deco seawall/planter — placed at western edge of promenade (x=-28.2)
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.0, 7.6),
      new THREE.MeshStandardMaterial({ color: z % 16 === 0 ? 0xf6dfd4 : 0xdfe8e4, roughness: 0.7 })
    );
    wall.position.set(-28.2, 0.72, z + 4);
    wall.castShadow = true;
    wall.receiveShadow = true;
    scene.add(wall);
    world.vaultables.push({ x: -28.2, z: z + 4, halfX: 0.45, halfZ: 3.8, baseY: 0.22, topY: 1.22 });
    world.colliders.push({ minX: -28.65, maxX: -27.75, minZ: z + 0.2, maxZ: z + 7.8, maxY: 1.22, tag: 'vaultable' });
  }

  // Stairs descending from promenade to sandy beach (start at promenade west edge x=-28)
  stairZones.forEach((sz) => {
    for (let s = 0; s < 5; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 6.2), sidewalkMat);
      step.position.set(-28.5 - s * 0.85, 0.11 - s * 0.14, sz);
      step.receiveShadow = true;
      step.castShadow = true;
      scene.add(step);
    }
  });

  // East sidewalk blocks along wide Main Blvd Gulberg (leaving gaps for cross avenues)
  const blockSpans = [
    { z1: -152, z2: -97 },
    { z1: -71, z2: -13 },
    { z1: 13, z2: 71 },
    { z1: 97, z2: 152 },
  ];
  blockSpans.forEach((sp) => {
    const len = sp.z2 - sp.z1;
    const zc = (sp.z1 + sp.z2) / 2;
    const sw = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.2, len), sidewalkMat);
    sw.position.set(20.5, 0.1, zc);
    sw.receiveShadow = true;
    scene.add(sw);
    const eb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, len), bevelMat);
    eb.position.set(18.0, 0.09, zc);
    eb.rotation.z = 0.35;
    scene.add(eb);
  });

  // Extra low vaultable colorful plaza planters along the wide boulevard
  const planterCoords = [
    { x: -20.5, z: -26, hx: 0.7, hz: 2.6, col: 0xff6f61 },
    { x: -20.5, z: 18, hx: 0.7, hz: 2.6, col: 0x06d6a0 },
    { x: -20.5, z: 46, hx: 0.7, hz: 2.6, col: 0xffbe0b },
    { x: 20.5, z: -26, hx: 0.65, hz: 2.2, col: 0xffbe0b },
    { x: 20.5, z: 26, hx: 0.65, hz: 2.2, col: 0xff6f61 },
  ];
  planterCoords.forEach((p) => {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(p.hx * 2, 0.92, p.hz * 2),
      new THREE.MeshStandardMaterial({ color: p.col, roughness: 0.68 })
    );
    body.position.set(p.x, 0.2 + 0.46, p.z);
    body.castShadow = true;
    body.receiveShadow = true;
    scene.add(body);
    const shrub = new THREE.Mesh(
      new THREE.BoxGeometry(p.hx * 1.4, 0.22, p.hz * 1.65),
      new THREE.MeshStandardMaterial({ color: 0x2e7d67, roughness: 0.85 })
    );
    shrub.position.set(p.x, 1.18, p.z);
    scene.add(shrub);
    world.vaultables.push({ x: p.x, z: p.z, halfX: p.hx, halfZ: p.hz, baseY: 0.2, topY: 1.12 });
    world.colliders.push({
      minX: p.x - p.hx,
      maxX: p.x + p.hx,
      minZ: p.z - p.hz,
      maxZ: p.z + p.hz,
      maxY: 1.12,
      tag: 'vaultable',
    });
  });

  // --- 6. Elevated Coastal Overpass Ramp (for elevation cues & high-speed crests) ---
  buildOverpass(scene, world, puddleTex, roadNoiseBump, applyWetShader);

  // --- 7. Overhead Highway Gantries (Lahore Gulberg III Signage) ---
  buildHighwayGantry(scene, -42, 'MAIN BLVD GULBERG · 50', 'LIBERTY CHOWK  ▸');
  buildHighwayGantry(scene, 42, 'KALMA CHOWK FLYOVER', 'GADDAFI STADIUM ◂');

  // --- 7b. Iconic Lahore Landmarks: Liberty Chowk Fountain + Gaddafi Stadium Floodlights ---
  buildLibertyMonument(scene, 0, -84);
  // Circular roundabout asphalt island at Liberty Chowk
  const roundaboutMat = new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.72, metalness: 0.15 });
  const roundabout = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 0.06, 32), roundaboutMat);
  roundabout.position.set(0, 0.025, -84);
  roundabout.receiveShadow = true;
  scene.add(roundabout);
  // Collider for monument centre (player/car cannot drive through monument basin)
  world.colliders.push({ minX: -2.5, maxX: 2.5, minZ: -86.5, maxZ: -81.5, maxY: 4.0, tag: 'monument' });

  buildGaddafiStadium(scene, -44, 42);
  // Collider ring for stadium outer wall
  world.colliders.push({ minX: -61, maxX: -27, minZ: 25, maxZ: 59, maxY: 8.5, tag: 'stadium' });

  // --- 8. Vibrant Pastel & Jewel-Toned Gulberg Architecture (pushed outside wide 36m boulevard!) ---
  const artDecoSpecs = [
    // Mid-West City Blocks (between wide Main Blvd and Kalma Flyover)
    { x: 36, z: -48, w: 16, d: 22, h: 20, col: 0xff6f61, trim: 0xffd166, accent: 0x06d6a0 },
    { x: 36, z: -20, w: 15, d: 14, h: 14, col: 0x2ec4b6, trim: 0xffffff, accent: 0xff6f61 },
    { x: 36, z: -116, w: 18, d: 22, h: 26, col: 0xffb703, trim: 0xff5a5f, accent: 0x3ce3ce },
    { x: 36, z: 116, w: 18, d: 22, h: 18, col: 0x4ea8de, trim: 0xffd166, accent: 0xff7b72 },

    // Mid-East Blocks (between Kalma Flyover and wide M.M. Alam Rd)
    { x: 84, z: -44, w: 18, d: 30, h: 28, col: 0xff9f68, trim: 0xff4d6d, accent: 0x06d6a0 },
    { x: 84, z: 42, w: 18, d: 30, h: 22, col: 0x00c9b7, trim: 0xffd166, accent: 0xff5a5f },
    { x: 84, z: -116, w: 20, d: 22, h: 32, col: 0xe76f51, trim: 0xffd166, accent: 0x2ec4b6 },
    { x: 84, z: 116, w: 20, d: 22, h: 20, col: 0x9b5de5, trim: 0xffd166, accent: 0x00f5d4 },

    // Far East Skyline behind wide M.M. Alam Road
    { x: 142, z: -96, w: 22, d: 24, h: 38, col: 0xff7b72, trim: 0xffd166, accent: 0x06d6a0 },
    { x: 142, z: -44, w: 22, d: 26, h: 46, col: 0x3a86ff, trim: 0x3ce3ce, accent: 0xffbe0b },
    { x: 142, z: 8, w: 22, d: 22, h: 32, col: 0xffbe0b, trim: 0xff4d6d, accent: 0x00c9b7 },
    { x: 142, z: 52, w: 22, d: 24, h: 34, col: 0xff5d8f, trim: 0xffffff, accent: 0xffd166 },
    { x: 142, z: 104, w: 22, d: 24, h: 26, col: 0x06d6a0, trim: 0xff7b72, accent: 0xffd166 },
  ];

  artDecoSpecs.forEach((b) => buildArtDecoBuilding(scene, world, b));

  // --- 8b. Iconic Lahore Skyline Landmarks + Enterable Interiors ---
  buildMinarEPakistan(scene, -10, -172);
  buildDataDarbar(scene, -68, -96);
  buildBadshahiMosque(scene, -108, -148);
  buildPetrolTuckShop(scene, -22, -38);
  buildCarGarageBay(scene, 36, 40);

  // --- 9. Instanced Tropical Palm Trees (50+ palms in 2 draw calls!) & Streetlights ---
  const palmPositions = [];
  for (let z = -136; z <= 136; z += 12) {
    if (aveZs.some((az) => Math.abs(z - az) < 15)) continue;
    palmPositions.push({ x: -20.2, y: 0.22, z, s: 1.0 + Math.sin(z) * 0.14 });
    palmPositions.push({ x: 20.2, y: 0.2, z: z + 4, s: 1.0 + Math.cos(z) * 0.14 });
    if (Math.abs(z % 36) < 12) {
      palmPositions.push({ x: 96, y: 0.0, z, s: 0.95 });
    }
    if (Math.abs(z % 32) < 12) {
      addStreetLight(scene, world, -19.2, z, 1);
      addStreetLight(scene, world, 19.2, z, -1);
    }
  }
  addInstancedPalms(scene, palmPositions);
  const poolMaterial = createGroundGlowMaterial();
  const poolGeometry = new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeometry, poolMaterial, world.lampPositions.length);
  const poolMatrix = new THREE.Matrix4();
  world.lampPositions.forEach((p, i) => pools.setMatrixAt(i, poolMatrix.makeTranslation(p.x, 0.09, p.z)));
  scene.add(pools);
  world.poolMaterial = poolMaterial;

  // Subtle ambient waypoint beacon in 3D space
  const beaconGeo = new THREE.CylinderGeometry(0.18, 0.18, 22, 12);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xf4978e,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  const beaconRing = new THREE.Mesh(
    new THREE.RingGeometry(1.6, 2.1, 32),
    new THREE.MeshBasicMaterial({ color: 0xf4978e, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
  );
  beaconRing.rotation.x = -Math.PI / 2;
  beaconRing.position.y = 0.08;
  beacon.add(beaconRing);
  scene.add(beacon);
  world.waypointBeacon = beacon;

  const updateBeaconPos = () => {
    const wp = world.waypoints[world.activeWaypointIndex];
    const h = world.getSurfaceAt(wp.x, wp.z).y;
    beacon.position.set(wp.x, h + 11, wp.z);
    beaconRing.position.y = -10.85;
  };

  // --- 10. Analytical Surface & Height Query (for Foot-IK, Suspension, Grip) ---
  world.getSurfaceAt = (x, z, currentY = -999) => {
    // Check elevated overpass — only snap to ramp when entity is already above ground level
    // This prevents ground-level traffic/player from teleporting onto the deck
    const ox = ROAD_LAYOUT.overpassX;
    const hw = ROAD_LAYOUT.overpassW / 2;
    if (x >= ox - hw && x <= ox + hw && z >= ROAD_LAYOUT.overpassZStart && z <= ROAD_LAYOUT.overpassZEnd) {
      const len = ROAD_LAYOUT.overpassZEnd - ROAD_LAYOUT.overpassZStart;
      const t = (z - ROAD_LAYOUT.overpassZStart) / len; // 0..1
      const rampY = Math.sin(t * Math.PI) * ROAD_LAYOUT.overpassPeakY;
      const dyDz = (Math.PI / len) * Math.cos(t * Math.PI) * ROAD_LAYOUT.overpassPeakY;
      const normal = new THREE.Vector3(0, 1, -dyDz).normalize();
      const surfaceType = world.wetness > 0.48 ? 'wet' : 'asphalt';
      // Only return ramp height if entity is above mid-height threshold (on the ramp)
      if (currentY > rampY * 0.35 || currentY === -999) {
        return { y: rampY, normal, surfaceType, grip: getGrip(surfaceType, world.wetness) };
      }
      // Otherwise fall through to ground-level road check below
    }

    // Ocean Blvd
    if (Math.abs(x - ROAD_LAYOUT.oceanBlvdX) <= ROAD_LAYOUT.oceanBlvdW / 2) {
      const isWet = world.wetness > 0.48;
      return {
        y: 0.02,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: isWet ? 'wet' : 'asphalt',
        grip: getGrip(isWet ? 'wet' : 'asphalt', world.wetness),
      };
    }

    // East Blvd or Avenues — extended to world bounds so surface type is correct everywhere
    const onEast = Math.abs(x - ROAD_LAYOUT.eastBlvdX) <= ROAD_LAYOUT.eastBlvdW / 2 && Math.abs(z) <= 148;
    const onAve = aveZs.some((az) => Math.abs(z - az) <= ROAD_LAYOUT.aveW / 2) && x >= -14 && x <= 125;
    if (onEast || onAve) {
      const isWet = world.wetness > 0.48;
      return {
        y: 0.02,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: isWet ? 'wet' : 'asphalt',
        grip: getGrip(isWet ? 'wet' : 'asphalt', world.wetness),
      };
    }

    // Gravel parking lot (shifted outside wide 36m Main Blvd)
    if (x >= 24 && x <= 48 && z >= 21 && z <= 59) {
      return {
        y: 0.01,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'gravel',
        grip: SURFACE_GRIP.gravel,
      };
    }

    // West Promenade sidewalk (matches prom x = -28 .. -18)
    if (x >= -28.0 && x < -18.0) {
      return { y: 0.22, normal: new THREE.Vector3(0, 1, 0), surfaceType: 'concrete', grip: SURFACE_GRIP.concrete };
    }

    // Beach stairs (smooth slope/step feel for IK) — matches stair x=-28.5 to -32.7
    if (x >= -32.7 && x < -28.2 && stairZones.some((sz) => Math.abs(z - sz) < 3.1)) {
      const t = (-28.2 - x) / 4.5;
      const stepY = 0.22 - Math.floor(t * 5) * 0.14;
      return { y: stepY, normal: new THREE.Vector3(-0.18, 0.98, 0).normalize(), surfaceType: 'concrete', grip: 0.88 };
    }

    // Sandy beach
    if (x < -28.2) {
      const t = THREE.MathUtils.clamp((-28.2 - x) / 22, 0, 1);
      return {
        y: -t * 1.75,
        normal: new THREE.Vector3(0.08, 0.996, 0).normalize(),
        surfaceType: 'sand',
        grip: SURFACE_GRIP.sand,
      };
    }

    // East sidewalks along wide Main Blvd Gulberg
    if (x > 18.0 && x <= 23.0 && blockSpans.some((sp) => z >= sp.z1 && z <= sp.z2)) {
      return { y: 0.2, normal: new THREE.Vector3(0, 1, 0), surfaceType: 'concrete', grip: SURFACE_GRIP.concrete };
    }

    return { y: 0.0, normal: new THREE.Vector3(0, 1, 0), surfaceType: 'concrete', grip: 0.9 };
  };

  updateBeaconPos();

  world.getSpeedZone = (x, z) => {
    for (const sz of world.speedZones) {
      if (x >= sz.minX && x <= sz.maxX && z >= sz.minZ && z <= sz.maxZ) return sz;
    }
    return { name: 'GULBERG, LAHORE', limit: 45 };
  };

  world.cycleWetness = () => {
    world.wetnessModeIndex = (world.wetnessModeIndex + 1) % world.wetnessModes.length;
    const mode = world.wetnessModes[world.wetnessModeIndex];
    world.targetWetness = mode.target;
    return mode;
  };

  world.fastForwardTime = (hours = 4) => {
    world.timeOfDay = ((world.timeOfDay + hours) % 24 + 24) % 24;
    const dn = world.dayNight.update(world.timeOfDay);
    return dn;
  };

  world.advanceWaypoint = () => {
    world.activeWaypointIndex = (world.activeWaypointIndex + 1) % world.waypoints.length;
    updateBeaconPos();
    return world.waypoints[world.activeWaypointIndex];
  };

  world.update = (dt, elapsed, focusPos = null) => {
    world.wetUniforms.uTime.value = elapsed;

    // Day/night cycle lighting + thunder flash
    const dn = world.dayNight.update(world.timeOfDay);
    world.nightFactor = dn.night;
    world.dayNightLabel = dn.label;
    skyMat.uniforms.uNight.value = dn.night;
    world.wetUniforms.uSunDir.value.copy(dn.sunDir);
    world.thunderFlash = Math.max(0, world.thunderFlash - dt * 2.5);

    if (sunLight) {
      sunLight.color.copy(dn.sunColor);
      sunLight.intensity = dn.sunIntensity * THREE.MathUtils.lerp(1.0, 0.65, world.wetness) + world.thunderFlash * 3.5;
      if (focusPos) {
        sunLight.position.set(
          focusPos.x + dn.sunDir.x * 130,
          Math.max(25, dn.sunDir.y * 130),
          focusPos.z + dn.sunDir.z * 130
        );
        sunLight.target.position.set(focusPos.x, 0, focusPos.z);
        sunLight.target.updateMatrixWorld();
      }
    }
    if (hemiLight) {
      hemiLight.color.copy(dn.skyColor);
      hemiLight.groundColor.copy(dn.groundColor);
      hemiLight.intensity = dn.hemiIntensity + world.thunderFlash * 1.4;
    }
    if (focusPos) {
      for (const lod of world.lodDetails) {
        const dSq = (lod.x - focusPos.x) ** 2 + (lod.z - focusPos.z) ** 2;
        const distance = world.detailDistance ?? 135;
        lod.group.visible = dSq < distance * distance;
      }
    }

    // Smooth weather wetness transition
    world.wetness = THREE.MathUtils.lerp(world.wetness, world.targetWetness, Math.min(1, dt * 0.9));
    world.wetUniforms.uWetness.value = world.wetness;

    // Streetlight glow intensifies at night or puddles
    const lampGlow = Math.max(
      THREE.MathUtils.smoothstep(world.wetness, 0.25, 0.95) * 1.6 + 0.4,
      dn.streetLightsOn ? 2.2 + dn.night * 2.0 : 0.3
    );
    world.streetLightBulbs.forEach((m) => {
      m.emissiveIntensity = lampGlow;
    });
    if (world.poolMaterial) {
      world.poolMaterial.opacity = dn.night * 0.8;
      world.poolMaterial.visible = dn.night > 0.01;
    }

    // Building windows glow at night
    world.facadeMats.forEach(m => { m.emissiveIntensity = 0.25 + dn.night * 1.6; });
    world.windowMats.forEach((m) => {
      m.envMapIntensity = THREE.MathUtils.lerp(2.1, 0.4, dn.night);
    });

    // Subtle palm frond breeze
    for (let i = 0; i < world.palms.length; i++) {
      const p = world.palms[i];
      p.crown.rotation.z = Math.sin(elapsed * 1.15 + p.phase) * (0.045 + world.wetness * 0.03);
      p.crown.rotation.x = Math.cos(elapsed * 0.85 + p.phase) * 0.03;
    }

    // Traffic signal phase cycle (NS green 7s -> NS yellow 1.8s -> EW green 5.5s -> EW yellow 1.8s)
    world.trafficSignals.forEach((sig) => {
      sig.timer += dt;
      const durations = [7.0, 1.8, 5.5, 1.8];
      if (sig.timer >= durations[sig.phase]) {
        sig.timer = 0;
        sig.phase = (sig.phase + 1) % 4;
      }
    });

    // Update visible signal lamps
    world.signalMeshes.forEach((rig) => {
      const sig = world.trafficSignals.find((s) => s.id === rig.id);
      if (!sig) return;
      const nsColor = sig.phase === 0 ? 0x2de09f : sig.phase === 1 ? 0xffc857 : 0xff5a5f;
      rig.lampMat.color.setHex(nsColor);
      rig.lampMat.emissive.setHex(nsColor);
    });

    // Pulse active waypoint beacon
    if (world.waypointBeacon) {
      world.waypointBeacon.rotation.y += dt * 0.8;
      world.waypointBeacon.children[0].scale.setScalar(1 + Math.sin(elapsed * 3.5) * 0.12);
    }
  };

  addCityDetails(scene, world);
  return world;
}

function getGrip(surfaceType, wetness) {
  if (surfaceType === 'wet' || surfaceType === 'asphalt') {
    return THREE.MathUtils.lerp(SURFACE_GRIP.asphalt, SURFACE_GRIP.wet, wetness);
  }
  return SURFACE_GRIP[surfaceType] ?? 0.9;
}

function buildOverpass(scene, world, puddleTex, roadNoiseBump, applyWetShader) {
  const { overpassX: ox, overpassZStart: z0, overpassZEnd: z1, overpassW: w, overpassPeakY: peak } = ROAD_LAYOUT;
  const segs = 28;
  const len = z1 - z0;
  const deckGeo = new THREE.PlaneGeometry(w, len, 1, segs);
  deckGeo.rotateX(-Math.PI / 2);
  const pos = deckGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const lz = pos.getZ(i);
    const t = (lz + len / 2) / len;
    pos.setY(i, Math.sin(t * Math.PI) * peak + 0.04);
  }
  deckGeo.computeVertexNormals();

  const deckMat = new THREE.MeshStandardMaterial({
    map: createGenericRoadTexture(false),
    roughnessMap: puddleTex,
    bumpMap: roadNoiseBump,
    bumpScale: 0.03,
    roughness: 0.72,
    metalness: 0.18,
    side: THREE.DoubleSide,
  });
  applyWetShader(deckMat);
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(ox, 0, (z0 + z1) / 2);
  deck.receiveShadow = true;
  deck.castShadow = true;
  scene.add(deck);

  // Side concrete parapets & support columns
  const railMat = new THREE.MeshStandardMaterial({ color: 0xe6d9c9, roughness: 0.72 });
  const coralStrip = new THREE.MeshStandardMaterial({ color: 0xf4978e, roughness: 0.5 });
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const tm = (t0 + t1) / 2;
    const y = Math.sin(tm * Math.PI) * peak;
    const z = z0 + tm * len;
    const dz = len / segs;
    const slope = Math.atan2(
      (Math.sin(t1 * Math.PI) - Math.sin(t0 * Math.PI)) * peak,
      dz
    );
    [-w / 2 - 0.18, w / 2 + 0.18].forEach((side) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.72, dz + 0.12), railMat);
      rail.position.set(ox + side, y + 0.36, z);
      rail.rotation.x = -slope;
      rail.castShadow = true;
      scene.add(rail);
    });
    if (i % 6 === 3 && y > 0.9) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, y, 10), railMat);
      pillar.position.set(ox, y / 2, z);
      pillar.castShadow = true;
      scene.add(pillar);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.25, 10), coralStrip);
      band.position.set(ox, y - 0.5, z);
      scene.add(band);
    }
  }

  world.roadSegmentsForMap.push({ x: ox, z: 0, w, h: len, isOverpass: true });
}

function buildArtDecoBuilding(scene, world, spec) {
  const { x, z, w, d, h, col, trim, accent } = spec;
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  // High-detail procedural architectural facade (window mullions, warm interiors, spandrels!)
  const facadeTex = createBuildingFacadeTexture(col, trim, accent, h > 25);
  const facadeMat = new THREE.MeshPhysicalMaterial({
    map: facadeTex.map,
    emissiveMap: facadeTex.emissiveMap,
    emissive: new THREE.Color(0xffd29d),
    emissiveIntensity: 0.42,
    roughnessMap: facadeTex.roughnessMap,
    roughness: 0.45,
    metalness: 0.55,
    clearcoat: 0.45,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.55,
  });
  world.facadeMats.push(facadeMat);

  const trimMat = new THREE.MeshPhysicalMaterial({
    color: trim,
    roughness: 0.32,
    metalness: 0.25,
    clearcoat: 0.5,
  });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xf4eee6, roughness: 0.65, metalness: 0.08 });
  const darkFrameMat = new THREE.MeshStandardMaterial({ color: 0x1a222d, roughness: 0.42, metalness: 0.65 });
  const neonMat = new THREE.MeshStandardMaterial({
    color: accent,
    emissive: accent,
    emissiveIntensity: 2.1, // triggers subtle crisp UnrealBloom halo!
    roughness: 0.2,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b3c50,
    roughness: 0.05,
    metalness: 0.88,
    clearcoat: 1.0,
    envMapIntensity: 2.1,
  });
  world.windowMats.push(glassMat);

  // 1. Ground-floor Commercial Retail Podium
  const podiumH = 4.4;
  const podium = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, podiumH, d + 0.6), darkFrameMat);
  podium.position.y = podiumH / 2;
  podium.castShadow = true;
  podium.receiveShadow = true;
  g.add(podium);

  // Detailed storefront arcade — individual bays with dark steel frames, glass and warm interior glow
  const shopGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a2d3a,
    roughness: 0.04,
    metalness: 0.3,
    clearcoat: 1.0,
    envMapIntensity: 1.8,
    transparent: true,
    opacity: 0.72,
  });
  const shopInteriorMat = new THREE.MeshStandardMaterial({
    color: 0xffcc88,
    emissive: 0xffaa55,
    emissiveIntensity: 0.9,
    roughness: 0.65,
  });
  const shopFrameMat = new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.42, metalness: 0.75 });
  const awningColors = [col, trim, accent];
  const shopBayW = Math.min(3.2, w / Math.round(w / 3.0));
  const shopCount = Math.round(w / shopBayW);
  for (let si = 0; si < shopCount; si++) {
    const bx = -w / 2 + shopBayW * (si + 0.5);
    // Recessed interior glow
    const interior = new THREE.Mesh(new THREE.BoxGeometry(shopBayW - 0.3, 2.4, 0.18), shopInteriorMat);
    interior.position.set(bx, 1.5, d / 2 + 0.32);
    g.add(interior);
    // Transparent glass panel
    const glass = new THREE.Mesh(new THREE.BoxGeometry(shopBayW - 0.32, 2.42, 0.08), shopGlassMat);
    glass.position.set(bx, 1.5, d / 2 + 0.42);
    g.add(glass);
    // Dark vertical frame pillars
    [-shopBayW / 2 + 0.1, shopBayW / 2 - 0.1].forEach((fx) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.6, 0.22), shopFrameMat);
      pillar.position.set(bx + fx, 1.5, d / 2 + 0.42);
      g.add(pillar);
    });
    // Coloured awning stripe above each bay
    const awningMat = new THREE.MeshStandardMaterial({ color: awningColors[si % awningColors.length], roughness: 0.6 });
    const awningStripe = new THREE.Mesh(new THREE.BoxGeometry(shopBayW - 0.1, 0.22, 1.4), awningMat);
    awningStripe.position.set(bx, 2.95, d / 2 + 1.1);
    awningStripe.rotation.x = 0.28;
    g.add(awningStripe);
  }

  // Sleek cantilevered awning canopy above ground retail
  const awning = new THREE.Mesh(new THREE.BoxGeometry(w + 2.2, 0.34, d + 2.2), trimMat);
  awning.position.y = podiumH + 0.12;
  awning.castShadow = true;
  g.add(awning);

  // Crisp glowing boulevard-facing storefront neon sign strip
  const signStrip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, d + 1.2), neonMat);
  signStrip.position.set(-w / 2 - 1.12, podiumH + 0.14, 0);
  g.add(signStrip);

  // 2. Main Sculpted Tower Shaft with Procedural Glass Curtain-Wall Facade
  const baseH = (h - podiumH) * 0.76;
  const tower = new THREE.Mesh(new THREE.BoxGeometry(w, baseH, d), facadeMat);
  tower.position.y = podiumH + baseH / 2;
  tower.castShadow = true;
  tower.receiveShadow = true;
  g.add(tower);

  // Architectural vertical corner fins (classic GTA 6 / Vice high-rise silhouette!)
  const finGeo = new THREE.BoxGeometry(0.85, baseH + 1.4, 0.85);
  [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]].forEach(([fx, fz]) => {
    const cornerFin = new THREE.Mesh(finGeo, concreteMat);
    cornerFin.position.set(fx, podiumH + baseH / 2, fz);
    cornerFin.castShadow = true;
    g.add(cornerFin);
  });

  // Balcony slab bands every few floors (wrapped in LOD group!)
  const detailLod = new THREE.Group();
  const bands = Math.max(2, Math.floor(baseH / 5.5));
  for (let i = 1; i <= bands; i++) {
    const by = podiumH + (i / (bands + 1)) * baseH;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.75, 0.34, d + 0.75), concreteMat);
    slab.position.y = by;
    slab.castShadow = true;
    detailLod.add(slab);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.78, 0.55, d + 0.78), glassMat);
    rail.position.y = by + 0.42;
    detailLod.add(rail);
  }
  g.add(detailLod);
  world.lodDetails.push({ x, z, group: detailLod });

  // 3. Upper Setback Penthouse Tier
  const topH = (h - podiumH) * 0.24;
  const topY = podiumH + baseH;
  const penthouse = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, topH, d * 0.72), facadeMat);
  penthouse.position.y = topY + topH / 2;
  penthouse.castShadow = true;
  g.add(penthouse);

  // Glowing crown neon cornice ring (makes skyline POP like GTA 6 at golden hour!)
  const crownTrim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.45, d * 0.78), trimMat);
  crownTrim.position.y = topY + topH + 0.22;
  g.add(crownTrim);
  const crownNeon = new THREE.Mesh(new THREE.BoxGeometry(w * 0.80, 0.22, d * 0.80), neonMat);
  crownNeon.position.y = topY + topH + 0.52;
  g.add(crownNeon);

  // 4. Rooftop Detail: Mechanical Penthouse, Glass Parapet & Aviation Mast
  const mech = new THREE.Mesh(new THREE.BoxGeometry(w * 0.26, 2.2, d * 0.26), darkFrameMat);
  mech.position.set(w * 0.12, topY + topH + 1.4, -d * 0.1);
  g.add(mech);
  if (h >= 24) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 8.5, 8), darkFrameMat);
    mast.position.set(-w * 0.12, topY + topH + 4.4, d * 0.12);
    g.add(mast);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xff3b5c, emissive: 0xff2235, emissiveIntensity: 3.5 })
    );
    beacon.position.set(-w * 0.12, topY + topH + 8.7, d * 0.12);
    g.add(beacon);
  }

  // Vertical boulevard-facing LED spine strip
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.26, baseH * 0.92, 0.28), neonMat);
  spine.position.set(-w / 2 - 0.16, podiumH + baseH * 0.5, 0);
  g.add(spine);

  scene.add(g);
  world.colliders.push({
    minX: x - w / 2,
    maxX: x + w / 2,
    minZ: z - d / 2,
    maxZ: z + d / 2,
    maxY: h,
    tag: 'building',
  });
}

function createBuildingFacadeTexture(baseHex, trimHex, accentHex, isHighRise) {
  const c = document.createElement('canvas');
  const e = document.createElement('canvas');
  const r = document.createElement('canvas');
  c.width = e.width = r.width = 256;
  c.height = e.height = r.height = 512;
  const ctx = c.getContext('2d');
  const eCtx = e.getContext('2d');
  const rCtx = r.getContext('2d');

  const baseColor = '#' + new THREE.Color(baseHex).getHexString();
  const trimColor = '#' + new THREE.Color(trimHex).getHexString();

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 512);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 512);
  rCtx.fillStyle = '#d8d8d8'; // matte wall spandrels
  rCtx.fillRect(0, 0, 256, 512);

  const cols = isHighRise ? 6 : 4;
  const rows = isHighRise ? 12 : 8;
  const padX = 8;
  const padY = 10;
  const cellW = 256 / cols;
  const cellH = 512 / rows;

  for (let row = 0; row < rows; row++) {
    // Crisp horizontal spandrel shadow line
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, row * cellH, 256, 4);
    ctx.fillStyle = trimColor;
    ctx.fillRect(0, row * cellH + cellH - 3, 256, 3);

    for (let col = 0; col < cols; col++) {
      const wx = col * cellW + padX * 0.5;
      const wy = row * cellH + padY * 0.5;
      const ww = cellW - padX;
      const wh = cellH - padY;

      // Reflective golden-hour glass gradient inside each individual window!
      const wg = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      const lit = Math.random() > 0.52;
      if (lit) {
        wg.addColorStop(0, '#ffd49b');
        wg.addColorStop(0.55, '#6b8fa3');
        wg.addColorStop(1, '#1e3a4c');
        eCtx.fillStyle = Math.random() > 0.4 ? '#c98842' : '#4fa3a0';
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      } else {
        wg.addColorStop(0, '#2a6b8a');
        wg.addColorStop(0.45, '#598fa3');
        wg.addColorStop(1, '#142636');
      }
      ctx.fillStyle = wg;
      ctx.fillRect(wx, wy, ww, wh);

      // Subtle crisp dark mullion divider
      ctx.strokeStyle = 'rgba(18,22,28,0.65)';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx, wy, ww, wh);

      // Mirror-smooth roughness on glass panes!
      rCtx.fillStyle = '#141414';
      rCtx.fillRect(wx, wy, ww, wh);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(e);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(r);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap, roughnessMap };
}

function buildHighwayGantry(scene, z, leftLabel, rightLabel) {
  const g = new THREE.Group();
  g.position.set(0, 0, z);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x263240, roughness: 0.4, metalness: 0.72 });

  // Wide-span gantry pillars cleanly outside the 36m Main Blvd!
  [-19.2, 19.2].forEach((px) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 10.2, 10), steelMat);
    pole.position.set(px, 5.1, 0);
    pole.castShadow = true;
    g.add(pole);
  });

  // Overhead truss beam
  const beam = new THREE.Mesh(new THREE.BoxGeometry(39.6, 0.68, 0.7), steelMat);
  beam.position.set(0, 9.6, 0);
  beam.castShadow = true;
  g.add(beam);

  // Vibrant coastal/Lahore gantry sign panel
  const signTex = createGantrySignTexture(leftLabel, rightLabel);
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    emissive: 0x0b5f52,
    emissiveIntensity: 0.65,
    roughness: 0.3,
  });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(20.0, 2.7, 0.28), signMat);
  sign.position.set(0, 9.65, 0.44);
  g.add(sign);
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(20.0, 2.7, 0.28), signMat);
  signBack.position.set(0, 9.65, -0.44);
  signBack.rotation.y = Math.PI;
  g.add(signBack);

  scene.add(g);
}

function buildTrafficSignalRig(scene, world, x, z, sigId) {
  const id = sigId ?? `ix_${z}`;
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x232d3b, roughness: 0.45, metalness: 0.65 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 7.0, 8), steelMat);
  pole.position.set(x + 19.0, 3.5, z + 13.8);
  scene.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.2, 0.2), steelMat);
  arm.position.set(x + 14.5, 6.8, z + 13.8);
  scene.add(arm);

  const lampMat = new THREE.MeshStandardMaterial({
    color: 0x06f5a3,
    emissive: 0x06f5a3,
    emissiveIntensity: 2.2,
  });
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.2, 0.38), steelMat);
  housing.position.set(x + 11.4, 6.4, z + 13.8);
  scene.add(housing);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), lampMat);
  lamp.position.set(x + 11.4, 6.35, z + 13.55);
  scene.add(lamp);

  world.signalMeshes.push({ id, lampMat });
}

function addPalmTree(scene, world, x, y, z, scale = 1) {
  const g = new THREE.Group();
  g.position.set(x, y, z);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7e5f47, roughness: 0.9 });
  const h = (8.8 + (Math.abs(Math.sin(x * 0.3 + z * 0.2)) * 2.2)) * scale;
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(Math.sin(z) * 0.9 * scale, h * 0.55, Math.cos(x) * 0.6 * scale),
    new THREE.Vector3(Math.sin(z) * 1.45 * scale, h, Math.cos(x) * 0.9 * scale)
  );
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.23 * scale, 6, false), trunkMat);
  trunk.castShadow = true;
  g.add(trunk);

  const top = curve.getPoint(1);
  const crown = new THREE.Group();
  crown.position.copy(top);
  // Vivid emerald green arching tropical palm crowns (9 full drooping fronds!)
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.58, side: THREE.DoubleSide });

  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.95 * scale, 4.8 * scale, 5), frondMat);
    frond.scale.set(0.62, 1, 0.16);
    frond.position.set(Math.cos(angle) * 1.9 * scale, -0.15 * scale, Math.sin(angle) * 1.9 * scale);
    frond.rotation.order = 'YXZ';
    frond.rotation.y = -angle + Math.PI / 2;
    frond.rotation.x = 1.38 + (i % 3) * 0.12;
    frond.castShadow = true;
    crown.add(frond);
  }
  g.add(crown);
  scene.add(g);
  world.palms.push({ crown, phase: x * 0.17 + z * 0.11 });
}

function addStreetLight(scene, world, x, z, dirX) {
  world.lampPositions.push({ x: x + dirX * 1.32, z });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a313b, roughness: 0.45, metalness: 0.7 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.8, 8), poleMat);
  pole.position.set(x, 2.9, z);
  scene.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.08), poleMat);
  arm.position.set(x + dirX * 0.7, 5.75, z);
  scene.add(arm);

  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffd19e,
    emissive: 0xffb978,
    emissiveIntensity: 1.0,
  });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), bulbMat);
  bulb.position.set(x + dirX * 1.32, 5.65, z);
  scene.add(bulb);
  world.streetLightBulbs.push(bulbMat);
}

// =========================================================================
// Procedural Canvas Textures (Zero External Assets, Instant Crisp Load)
// =========================================================================

function createOceanBlvdTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Rich deep coastal charcoal tarmac so white stripes, emerald bike lanes & golden reflections POP!
  ctx.fillStyle = '#1d222a';
  ctx.fillRect(0, 0, 512, 512);

  // Fine mineral grain
  for (let i = 0; i < 6000; i++) {
    const v = 24 + Math.floor(Math.random() * 20);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  // Subtle tire wear darkening in 4 lanes
  [112, 198, 314, 400].forEach((lx) => {
    const grad = ctx.createLinearGradient(lx - 24, 0, lx + 24, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(12,14,18,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(lx - 24, 0, 48, 512);
  });

  // Dedicated bright emerald green bike lanes on both sides!
  ctx.fillStyle = '#0f9f7a';
  ctx.fillRect(10, 0, 50, 512);
  ctx.fillRect(452, 0, 50, 512);
  // Bike lane white edge borders
  ctx.fillStyle = '#ebeef2';
  ctx.fillRect(60, 0, 5, 512);
  ctx.fillRect(447, 0, 5, 512);
  // Subtle bike lane icon mark
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.lineWidth = 3;
  [35, 477].forEach((bx) => {
    ctx.beginPath();
    ctx.arc(bx - 6, 250, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx + 8, 250, 7, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Double amber center divider
  ctx.fillStyle = '#e8b85a';
  ctx.fillRect(249, 0, 4, 512);
  ctx.fillRect(259, 0, 4, 512);

  // Dashed lane lines
  ctx.fillStyle = 'rgba(242,245,249,0.82)';
  for (let y = 0; y < 512; y += 64) {
    ctx.fillRect(154, y + 8, 4, 34);
    ctx.fillRect(354, y + 8, 4, 34);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 10);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGenericRoadTexture(horizontal) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1e232b';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2400; i++) {
    const v = 26 + Math.floor(Math.random() * 20);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  ctx.fillStyle = '#e8b85a';
  if (horizontal) {
    ctx.fillRect(0, 125, 256, 5);
    ctx.fillStyle = 'rgba(245,247,250,0.65)';
    ctx.fillRect(0, 18, 256, 4);
    ctx.fillRect(0, 234, 256, 4);
  } else {
    ctx.fillRect(125, 0, 5, 256);
    ctx.fillStyle = 'rgba(245,247,250,0.65)';
    ctx.fillRect(18, 0, 4, 256);
    ctx.fillRect(234, 0, 4, 256);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(horizontal ? 8 : 1, horizontal ? 1 : 9);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrosswalkTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(246, 248, 250, 0.86)';
  for (let x = 16; x < 496; x += 48) {
    ctx.fillRect(x, 10, 26, 108);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPuddleRoughnessTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cfcfcf';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 36; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 18 + Math.random() * 38;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, 'rgba(18,18,18,0.85)');
    g.addColorStop(1, 'rgba(205,205,205,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  return tex;
}

function createAsphaltBumpTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const v = Math.floor(Math.random() * 255);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 24);
  return tex;
}

function createSandTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efd2aa';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3500; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,244,224,0.35)' : 'rgba(196,158,112,0.28)';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGravelTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9d9487';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const v = 110 + Math.floor(Math.random() * 90);
    ctx.fillStyle = `rgb(${v},${v - 5},${v - 12})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSidewalkTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e4d8c6';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(160,145,126,0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 18);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGantrySignTexture(line1, line2) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#194f47';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = '#f4978e';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 88);
  ctx.fillStyle = '#f7f9fc';
  ctx.font = '700 30px Rajdhani, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(line1, 256, 44);
  ctx.fillStyle = '#f4d3a5';
  ctx.font = '600 20px Inter, sans-serif';
  ctx.fillText(line2, 256, 74);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildLibertyMonument(scene, x, z) {
  // Compact central roundabout island ring at Liberty Chowk (does not block outer lanes)
  const g = new THREE.Group();
  g.position.set(x, 0.04, z);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xeadbcc, roughness: 0.72 });
  const coralMat = new THREE.MeshStandardMaterial({ color: 0xf4978e, emissive: 0xf4978e, emissiveIntensity: 0.45, roughness: 0.35 });
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.12, metalness: 0.4 });

  const basin = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.42, 24), stoneMat);
  basin.position.y = 0.21;
  basin.receiveShadow = true;
  g.add(basin);

  const pool = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.12, 24), waterMat);
  pool.position.y = 0.44;
  g.add(pool);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.48, 3.6, 12), stoneMat);
  spire.position.y = 2.1;
  spire.castShadow = true;
  g.add(spire);

  const crown = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.1, 10, 24), coralMat);
  crown.rotation.x = Math.PI / 2;
  crown.position.y = 3.6;
  g.add(crown);

  scene.add(g);
}

function buildGaddafiStadium(scene, x, z) {
  // Iconic Lahore brick-terracotta & cream stadium bowl with 4 golden-hour floodlight pylons
  const g = new THREE.Group();
  g.position.set(x, -0.45, z);
  const brickMat = new THREE.MeshStandardMaterial({ color: 0xb85e4c, roughness: 0.8 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xf2e4d3, roughness: 0.7 });
  const turfMat = new THREE.MeshStandardMaterial({ color: 0x2f7d57, roughness: 0.92 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.45, metalness: 0.7 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff3d4, emissive: 0xffd28c, emissiveIntensity: 2.1 });

  const bowlOuter = new THREE.Mesh(new THREE.CylinderGeometry(15.5, 13.8, 7.6, 28, 1, true), brickMat);
  bowlOuter.position.y = 3.8;
  bowlOuter.castShadow = true;
  g.add(bowlOuter);

  const roofRim = new THREE.Mesh(new THREE.TorusGeometry(15.2, 0.9, 8, 28), creamMat);
  roofRim.rotation.x = Math.PI / 2;
  roofRim.position.y = 7.6;
  g.add(roofRim);

  const pitch = new THREE.Mesh(new THREE.CircleGeometry(13.0, 24), turfMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0.55;
  g.add(pitch);

  // 4 Floodlight towers
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const tx = Math.cos(a) * 16.5;
    const tz = Math.sin(a) * 16.5;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 18, 8), poleMat);
    tower.position.set(tx, 9, tz);
    tower.castShadow = true;
    g.add(tower);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.8, 0.35), lampMat);
    panel.position.set(tx, 18.2, tz);
    panel.lookAt(x, 4, z);
    g.add(panel);
  }

  scene.add(g);
}

function buildMinarEPakistan(scene, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const marbleMat = new THREE.MeshStandardMaterial({ color: 0xf7f4ef, roughness: 0.45, metalness: 0.1 });
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.55 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xf4978e, emissive: 0xf4978e, emissiveIntensity: 0.6 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 10.5, 2.5, 5), greenMat);
  base.position.y = 1.25;
  g.add(base);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 7.5, 5.5, 10), marbleMat);
  plinth.position.y = 5.2;
  g.add(plinth);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 3.6, 36, 10), marbleMat);
  shaft.position.y = 25;
  shaft.castShadow = true;
  g.add(shaft);
  const gallery = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.4, 8, 16), accentMat);
  gallery.rotation.x = Math.PI / 2;
  gallery.position.y = 32;
  g.add(gallery);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 10), marbleMat);
  dome.position.y = 43.5;
  g.add(dome);
  scene.add(g);
}

function buildDataDarbar(scene, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfaf7f2, roughness: 0.5 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd166, metalness: 0.75, roughness: 0.25 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(22, 10, 18), whiteMat);
  body.position.y = 5;
  g.add(body);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5.5, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), goldMat);
  dome.position.y = 10;
  g.add(dome);
  [[-10, -8], [10, -8], [-10, 8], [10, 8]].forEach(([mx, mz]) => {
    const min = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.0, 22, 10), whiteMat);
    min.position.set(mx, 11, mz);
    g.add(min);
  });
  scene.add(g);
}

function buildBadshahiMosque(scene, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const redMat = new THREE.MeshStandardMaterial({ color: 0x9e4332, roughness: 0.8 });
  const marbleMat = new THREE.MeshStandardMaterial({ color: 0xf8f5f0, roughness: 0.45 });
  const hall = new THREE.Mesh(new THREE.BoxGeometry(34, 14, 18), redMat);
  hall.position.y = 7;
  g.add(hall);
  [0, -9, 9].forEach((dx, idx) => {
    const r = idx === 0 ? 5.8 : 4.2;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), marbleMat);
    dome.position.set(dx, 14, 0);
    g.add(dome);
  });
  [[-18, -10], [18, -10], [-18, 10], [18, 10]].forEach(([mx, mz]) => {
    const min = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 32, 12), redMat);
    min.position.set(mx, 16, mz);
    g.add(min);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1.3, 10, 8), marbleMat);
    cap.position.set(mx, 32.5, mz);
    g.add(cap);
  });
  scene.add(g);
}

function buildPetrolTuckShop(scene, x, z) {
  // Open-front Fuel Canopy + Tuck Shop interior you can walk/drive right into!
  const g = new THREE.Group();
  g.position.set(x, 0.22, z);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x1FB5A3, roughness: 0.4 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf4eee6, roughness: 0.7 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xffb703, emissiveIntensity: 1.4 });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.4, 8.5), canopyMat);
  roof.position.y = 3.8;
  roof.castShadow = true;
  g.add(roof);
  [[-2.6, -3.4], [2.6, -3.4], [-2.6, 3.4], [2.6, 3.4]].forEach(([px, pz]) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.8, 8), wallMat);
    p.position.set(px, 1.9, pz);
    g.add(p);
  });
  const counter = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 3.6), glowMat);
  counter.position.set(-2.2, 0.55, 0);
  g.add(counter);
  scene.add(g);
}

function buildCarGarageBay(scene, x, z) {
  // Open Drive-In Repair Garage Bay at Liberty Parking
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x232d3b, roughness: 0.4, metalness: 0.7 });
  const neonMat = new THREE.MeshStandardMaterial({ color: 0x3ce3ce, emissive: 0x3ce3ce, emissiveIntensity: 2.0 });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.4, 10.0), steelMat);
  roof.position.y = 4.2;
  roof.castShadow = true;
  g.add(roof);
  [[-3.6, -4.4], [3.6, -4.4], [-3.6, 4.4], [3.6, 4.4]].forEach(([px, pz]) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.35, 4.2, 0.35), steelMat);
    col.position.set(px, 2.1, pz);
    g.add(col);
  });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.4, 0.25), neonMat);
  sign.position.set(0, 4.1, -5.05);
  g.add(sign);
  scene.add(g);
}

function addInstancedPalms(scene, positions) {
  const count = positions.length;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.30, 9.2, 8, 38);
  const trunkColors = [];
  const bark = new THREE.Color(0x8a7153), ring = new THREE.Color(0x574432);
  const trunkPos = trunkGeo.getAttribute('position');
  for (let i = 0; i < trunkPos.count; i++) {
    const c = (Math.round((trunkPos.getY(i) + 4.6) / 9.2 * 38) % 3 === 0 ? ring : bark);
    trunkColors.push(c.r, c.g, c.b);
  }
  trunkGeo.setAttribute('color', new THREE.Float32BufferAttribute(trunkColors, 3));
  trunkGeo.translate(0, 4.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  trunkInst.castShadow = true;

  // Lush multi-frond merged crown cone cluster
  const crownGeo = createPalmCrownGeometry();
  const crownMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide });
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, count);
  crownInst.castShadow = true;

  const dummy = new THREE.Object3D();
  positions.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.scale.set(p.s, p.s, p.s);
    dummy.rotation.set(0, (i * 1.1) % Math.PI, 0);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x, p.y + 9.2 * p.s, p.z);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  scene.add(trunkInst);
  scene.add(crownInst);
}
