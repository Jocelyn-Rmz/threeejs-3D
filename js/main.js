import * as THREE from 'three';

import Stats from 'three/addons/libs/stats.module.js';

import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GUI } from 'three/addons/libs/lil-gui.module.min.js';

const manager = new THREE.LoadingManager();

let camera, scene, renderer, stats, object, loader, guiMorphsFolder;
let mixer;

const clock = new THREE.Clock();

// =====================================================
// Helpers
// =====================================================
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// =====================================================
// Estado del teclado y movimiento base
// =====================================================
const input = {
  fwd: 0, str: 0, run: false, jump: false, highJump: false,
  // cabeza
  headLeft: false, headRight: false, headUp: false, headDown: false, headReset: false,
  // anim
  staticPose: false // B (toggle) parar/reanudar animación
};

const moveCfg = {
  walkSpeed: 6.0,
  runSpeed: 12.0,
  rotSpeed: 6.0,
  gravity: 28.0,
  jumpVel: 12.0,
  jumpVelHigh: 22.0
};

let velocityY = 0.0;
let isGrounded = true;
let player = null;

// =====================================================
// Huesos y control de cabeza (quaternions)
// =====================================================
let bones = null;                 // huesos Mixamo cacheados
let debugEl = null;               // HUD
// Estado deseado de la cabeza (radianes)
const headState = { yaw: 0, pitch: 0 };
// Límites y velocidad de cambio
const headLimits = { yaw: 0.9, pitchUp: 0.6, pitchDown: 0.7 };
const headSpeed  = { yaw: 1.8, pitch: 1.5 }; // rad/s

// quats temporales para evitar GC
const _qBase = new THREE.Quaternion();
const _qYaw  = new THREE.Quaternion();
const _qPit  = new THREE.Quaternion();
const _qOff  = new THREE.Quaternion();

const params = { asset: 'Samba Dancing' };

const assets = [
  'Samba Dancing',
  'morph_test',
  'monkey',
  'monkey_embedded_texture',
  'vCube',
];

init();

function init() {

  const container = document.createElement( 'div' );
  document.body.appendChild( container );

  camera = new THREE.PerspectiveCamera( 45, window.innerWidth / window.innerHeight, 1, 2000 );
  camera.position.set( 100, 200, 300 );

  scene = new THREE.Scene();
  scene.background = new THREE.Color( 0xa0a0a0 );
  scene.fog = new THREE.Fog( 0xa0a0a0, 200, 1000 );

  const hemiLight = new THREE.HemisphereLight( 0xffffff, 0x444444, 5 );
  hemiLight.position.set( 0, 200, 0 );
  scene.add( hemiLight );

  const dirLight = new THREE.DirectionalLight( 0xffffff, 5 );
  dirLight.position.set( 0, 200, 100 );
  dirLight.castShadow = true;
  dirLight.shadow.camera.top = 180;
  dirLight.shadow.camera.bottom = - 100;
  dirLight.shadow.camera.left = - 120;
  dirLight.shadow.camera.right = 120;
  scene.add( dirLight );

  // ground
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry( 2000, 2000 ),
    new THREE.MeshPhongMaterial( { color: 0x999999, depthWrite: false } )
  );
  mesh.rotation.x = - Math.PI / 2;
  mesh.receiveShadow = true;
  scene.add( mesh );

  const grid = new THREE.GridHelper( 2000, 20, 0x000000, 0x000000 );
  grid.material.opacity = 0.2;
  grid.material.transparent = true;
  scene.add( grid );

  // Ejes (opcional)
  const axes = new THREE.AxesHelper(50);
  scene.add(axes);

  loader = new FBXLoader( manager );
  loadAsset( params.asset );

  renderer = new THREE.WebGLRenderer( { antialias: true } );
  renderer.setPixelRatio( window.devicePixelRatio );
  renderer.setSize( window.innerWidth, window.innerHeight );
  renderer.setAnimationLoop( animate );
  renderer.shadowMap.enabled = true;
  container.appendChild( renderer.domElement );

  const controls = new OrbitControls( camera, renderer.domElement );
  controls.target.set( 0, 100, 0 );
  controls.update();

  window.addEventListener( 'resize', onWindowResize );

  // stats
  stats = new Stats();
  container.appendChild( stats.dom );

  const gui = new GUI();
  gui.add( params, 'asset', assets ).onChange( function ( value ) {
    loadAsset( value );
  } );

  guiMorphsFolder = gui.addFolder( 'Morphs' ).hide();

  // ================================
  // Teclado
  // ================================
  const onKeyDown = (e) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':    input.fwd =  1; break;
      case 'KeyS':
      case 'ArrowDown':  input.fwd = -1; break;
      case 'KeyD':
      case 'ArrowRight': input.str =  1; break;
      case 'KeyA':
      case 'ArrowLeft':  input.str = -1; break;
      case 'ShiftLeft':
      case 'ShiftRight': input.run = true; break;
      case 'Space':      input.jump = true; e.preventDefault(); break;
      case 'KeyJ':       input.highJump = true; break;

      // cabeza
      case 'KeyQ': input.headLeft  = true; break;
      case 'KeyE': input.headRight = true; break;
      case 'KeyR': input.headUp    = true; break;
      case 'KeyF': input.headDown  = true; break;
      case 'KeyT': input.headReset = true; break;

      // anim
      case 'KeyB': input.staticPose = !input.staticPose; break;
    }
  };

  const onKeyUp = (e) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':    if (input.fwd ===  1) input.fwd = 0; break;
      case 'KeyS':
      case 'ArrowDown':  if (input.fwd === -1) input.fwd = 0; break;
      case 'KeyD':
      case 'ArrowRight': if (input.str ===  1) input.str = 0; break;
      case 'KeyA':
      case 'ArrowLeft':  if (input.str === -1) input.str = 0; break;
      case 'ShiftLeft':
      case 'ShiftRight': input.run = false; break;
      case 'KeyJ':       input.highJump = false; break;

      case 'KeyQ': input.headLeft  = false; break;
      case 'KeyE': input.headRight = false; break;
      case 'KeyR': input.headUp    = false; break;
      case 'KeyF': input.headDown  = false; break;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // HUD
  debugEl = document.createElement('div');
  debugEl.style.cssText =
    'position:fixed;left:10px;top:10px;padding:6px 8px;background:rgba(0,0,0,.55);' +
    'color:#fff;font:12px/1.2 monospace;z-index:10;border-radius:6px';
  debugEl.textContent = 'HUD listo…';
  document.body.appendChild(debugEl);
}

function loadAsset( asset ) {

  loader.load( 'models/fbx/' + asset + '.fbx', function ( group ) {

    if ( object ) {

      object.traverse( function ( child ) {

        if ( child.isSkinnedMesh ) {
          child.skeleton.dispose();
        }

        if ( child.material ) {
          const materials = Array.isArray( child.material ) ? child.material : [ child.material ];
          materials.forEach( material => {
            if ( material.map ) material.map.dispose();
            material.dispose();
          } );
        }

        if ( child.geometry ) child.geometry.dispose();

      } );

      scene.remove( object );

    }

    object = group;

    if ( object.animations && object.animations.length ) {
      mixer = new THREE.AnimationMixer( object );
      const action = mixer.clipAction( object.animations[ 0 ] );
      action.play();
    } else {
      mixer = null;
    }

    guiMorphsFolder.children.forEach( ( child ) => child.destroy() );
    guiMorphsFolder.hide();

    object.traverse( function ( child ) {
      if ( child.isMesh ) {
        child.castShadow = true;
        child.receiveShadow = true;

        if ( child.morphTargetDictionary ) {
          guiMorphsFolder.show();
          const meshFolder = guiMorphsFolder.addFolder( child.name || child.uuid );
          Object.keys( child.morphTargetDictionary ).forEach( ( key ) => {
            meshFolder.add( child.morphTargetInfluences, child.morphTargetDictionary[ key ], 0, 1, 0.01 );
          } );
        }
      }
    } );

    scene.add( object );

    // preparar como player
    player = object;
    player.position.set(0, 0, 0);
    player.rotation.y = 0;
    velocityY = 0;
    isGrounded = true;

    // cache de huesos para cabeza
    bones = cacheMixamoBones(player);
    if (bones.Head) {
      bones.Head.rotation.set(0, 0, 0);
    }

    // reset cabeza
    headState.yaw = 0;
    headState.pitch = 0;

    // reset anim speed
    if (mixer) mixer.timeScale = 1;

  } );

}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize( window.innerWidth, window.innerHeight );
}

// =====================================================
// Utilidades de huesos
// =====================================================
function cacheMixamoBones(root) {
  // Nombres típicos de Mixamo; si difieren, dime y lo ajusto
  const map = {
    Hips: null,
    Spine: null,
    Neck: null,
    Head: null
  };
  root.traverse(o => {
    if (!o.isBone) return;
    const n = o.name;
    if (n.includes('Hips'))         map.Hips = o;
    else if (n.includes('Spine'))   map.Spine ??= o; // primer Spine
    else if (n.includes('Neck'))    map.Neck = o;
    else if (n === 'Head' || n.includes('Head')) map.Head = o;
  });
  return map;
}

// MAIN LOOP
function animate() {
  const delta = clock.getDelta();

  // Actualiza animación base (baile)
  if ( mixer ) mixer.update( delta );

  // Pose estática (parar baile)
  if (player && mixer) {
    mixer.timeScale = input.staticPose ? 0 : 1;
  }

  // Movimiento base
  if (player) {
    const speed = input.run ? moveCfg.runSpeed : moveCfg.walkSpeed;

    const dirX = input.str;
    const dirZ = input.fwd;

    let len = Math.hypot(dirX, dirZ);
    if (len > 0) {
      const nx = dirX / len;
      const nz = dirZ / len;

      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(player.quaternion);
      const right   = new THREE.Vector3(1, 0,  0).applyQuaternion(player.quaternion);

      forward.y = 0; right.y = 0;
      forward.normalize(); right.normalize();

      const move = new THREE.Vector3()
        .addScaledVector(forward, nz * speed * delta)
        .addScaledVector(right,   nx * speed * delta);

      player.position.add( move );

      const desiredDir = Math.atan2(move.x, -move.z);
      const currentDir = player.rotation.y;
      let angDiff = desiredDir - currentDir;
      angDiff = Math.atan2(Math.sin(angDiff), Math.cos(angDiff));
      player.rotation.y += angDiff * Math.min(1, moveCfg.rotSpeed * delta);
    }

    // saltos
    if (isGrounded && (input.jump || input.highJump)) {
      velocityY = input.highJump ? moveCfg.jumpVelHigh : moveCfg.jumpVel;
      isGrounded = false;
    }
    input.jump = false;

    velocityY -= moveCfg.gravity * delta;
    player.position.y += velocityY * delta;

    if (player.position.y <= 0) {
      player.position.y = 0;
      velocityY = 0;
      isGrounded = true;
    }
  }

  // ==========================================
  // Cabeza con QUATERNION OFFSET (estable)
  // ==========================================
  if (bones && bones.Head) {
    // 1) Actualiza estado deseado (yaw/pitch)
    if (input.headLeft)  headState.yaw   += headSpeed.yaw   * delta;
    if (input.headRight) headState.yaw   -= headSpeed.yaw   * delta;
    if (input.headUp)    headState.pitch += headSpeed.pitch * delta;
    if (input.headDown)  headState.pitch -= headSpeed.pitch * delta;

    // límites
    headState.yaw   = clamp(headState.yaw,   -headLimits.yaw,  headLimits.yaw);
    headState.pitch = clamp(headState.pitch, -headLimits.pitchDown, headLimits.pitchUp);

    if (input.headReset) {
      headState.yaw = 0;
      headState.pitch = 0;
      input.headReset = false;
    }

    // 2) Tomar la rotación base de la animación de este frame
    _qBase.copy(bones.Head.quaternion);

    // 3) Construir offset local: yaw(Y) luego pitch(X)
    _qYaw.setFromAxisAngle(new THREE.Vector3(0,1,0), headState.yaw);
    _qPit.setFromAxisAngle(new THREE.Vector3(1,0,0), headState.pitch);
    _qOff.multiplyQuaternions(_qYaw, _qPit); // qOff = qYaw * qPitch

    // 4) Aplicar: base * offset (NO acumula entre frames)
    bones.Head.quaternion.copy(_qBase).multiply(_qOff);
  }

  // HUD
  if (debugEl && player) {
    debugEl.textContent =
      `pos: ${player.position.x.toFixed(1)}, ${player.position.y.toFixed(1)}, ${player.position.z.toFixed(1)}  ` +
      `yaw: ${player.rotation.y.toFixed(2)}  run:${input.run?1:0}  ` +
      `ground:${isGrounded?1:0}  vY:${velocityY.toFixed(1)}  ` +
      `head(y:${headState.yaw.toFixed(2)}, x:${headState.pitch.toFixed(2)})  ` +
      `static:${input.staticPose?1:0}`;
  }

  renderer.render( scene, camera );
  stats.update();
}
