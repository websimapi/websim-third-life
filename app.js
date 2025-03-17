import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

// Initialize WebsimSocket for multiplayer
const room = new WebsimSocket();
let clientId = null;
let username = null;

// Three.js variables
let scene, camera, renderer, controls;
let gridHelper, raycaster, mouse;
let avatars = {};
let placedObjects = {};
let selectedAsset = null;
let selectedObject = null;
let currentPlacementPreview = null;
let labelRenderer; // CSS2D renderer for labels

// Grid size parameters
const GRID_SIZE = 100;
const CELL_SIZE = 2;

// Asset library
const defaultAssets = [
    { id: 'cube', name: 'Cube', type: 'primitive' },
    { id: 'sphere', name: 'Sphere', type: 'primitive' },
    { id: 'cylinder', name: 'Cylinder', type: 'primitive' },
];

// Loading manager for progress tracking
const loadingManager = new THREE.LoadingManager();
const gltfLoader = new GLTFLoader(loadingManager);

// Initialize the application
init();

async function init() {
    // Setup Three.js scene
    setupScene();
    
    // Setup UI event listeners
    setupEventListeners();
    
    // Load the asset library
    await loadAssetLibrary();
    
    // Start the render loop
    animate();
    
    // Setup user presence
    setupUserPresence();
    
    // Check for URL parameters for positioning
    checkUrlParameters();
}

function setupScene() {
    // Create the scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87ceeb);  // Sky blue background
    
    // Add ambient light
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    
    // Add directional light
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(5, 10, 7);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    scene.add(dirLight);
    
    // Create the camera
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 5, 10);
    
    // Create the renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    document.body.appendChild(renderer.domElement);
    
    // Create CSS2D renderer for labels
    labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.domElement.style.position = 'absolute';
    labelRenderer.domElement.style.top = '0';
    labelRenderer.domElement.style.pointerEvents = 'none';
    document.body.appendChild(labelRenderer.domElement);
    
    // Create grid floor
    gridHelper = new THREE.GridHelper(GRID_SIZE, GRID_SIZE / CELL_SIZE, 0x444444, 0x888888);
    scene.add(gridHelper);
    
    // Create the ground plane
    const groundGeometry = new THREE.PlaneGeometry(GRID_SIZE, GRID_SIZE);
    const groundMaterial = new THREE.MeshStandardMaterial({ 
        color: 0x228B22,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8
    });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = Math.PI / 2;
    ground.position.y = -0.01;
    ground.receiveShadow = true;
    ground.name = "ground";
    scene.add(ground);
    
    // Setup mouse raycaster
    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();
    
    // Setup camera controls
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.screenSpacePanning = false;
    controls.minDistance = 1;
    controls.maxDistance = 50;
    controls.maxPolarAngle = Math.PI / 2;
    
    // Handle window resize
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        labelRenderer.setSize(window.innerWidth, window.innerHeight);
    });
}

function setupEventListeners