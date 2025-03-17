import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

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
    });
}

function setupEventListeners() {
    // Mouse events for placing objects
    renderer.domElement.addEventListener('mousemove', onMouseMove);
    renderer.domElement.addEventListener('click', onMouseClick);
    
    // UI button events
    document.getElementById('upload-btn').addEventListener('click', () => {
        document.getElementById('upload-panel').style.display = 'block';
    });
    
    document.getElementById('cancel-upload').addEventListener('click', () => {
        document.getElementById('upload-panel').style.display = 'none';
    });
    
    document.getElementById('submit-upload').addEventListener('click', uploadAsset);
    
    document.getElementById('remove-btn').addEventListener('click', () => {
        if (selectedObject && selectedObject.userData.id) {
            room.collection('placedObject').delete(selectedObject.userData.id)
                .then(() => {
                    console.log('Object removed');
                })
                .catch(err => {
                    console.error('Failed to remove object:', err);
                });
        }
    });
    
    // Key events for movement
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
}

async function loadAssetLibrary() {
    const assetList = document.getElementById('asset-list');
    
    // Add default assets
    defaultAssets.forEach(asset => {
        const div = document.createElement('div');
        div.className = 'asset-item';
        div.textContent = asset.name;
        div.dataset.id = asset.id;
        div.dataset.type = asset.type;
        div.addEventListener('click', () => selectAsset(asset));
        assetList.appendChild(div);
    });
    
    // Load user-uploaded assets from the database
    try {
        const userAssets = room.collection('asset').getList();
        room.collection('asset').subscribe((assets) => {
            // Clear existing user assets
            const existingUserAssets = document.querySelectorAll('.asset-item[data-type="user"]');
            existingUserAssets.forEach(el => el.remove());
            
            // Add user assets
            assets.forEach(asset => {
                const div = document.createElement('div');
                div.className = 'asset-item';
                div.textContent = asset.name;
                div.dataset.id = asset.id;
                div.dataset.type = 'user';
                div.dataset.url = asset.url;
                div.addEventListener('click', () => selectAsset(asset));
                assetList.appendChild(div);
            });
        });
    } catch (error) {
        console.error('Failed to load user assets:', error);
    }
}

function selectAsset(asset) {
    selectedAsset = asset;
    
    // Remove previous preview if exists
    if (currentPlacementPreview) {
        scene.remove(currentPlacementPreview);
        currentPlacementPreview = null;
    }
    
    // Create preview for the selected asset
    createAssetPreview(asset);
}

function createAssetPreview(asset) {
    if (asset.type === 'primitive') {
        let geometry;
        
        switch (asset.id) {
            case 'cube':
                geometry = new THREE.BoxGeometry(1, 1, 1);
                break;
            case 'sphere':
                geometry = new THREE.SphereGeometry(0.5, 32, 32);
                break;
            case 'cylinder':
                geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
                break;
            default:
                return;
        }
        
        const material = new THREE.MeshStandardMaterial({
            color: 0x5555ff,
            transparent: true,
            opacity: 0.7
        });
        
        currentPlacementPreview = new THREE.Mesh(geometry, material);
        currentPlacementPreview.castShadow = true;
        scene.add(currentPlacementPreview);
        
    } else if (asset.url) {
        // Load GLTF model
        gltfLoader.load(asset.url, (gltf) => {
            currentPlacementPreview = gltf.scene;
            
            // Scale the model appropriately
            const box = new THREE.Box3().setFromObject(currentPlacementPreview);
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z);
            const scale = 1 / maxDim;
            
            currentPlacementPreview.scale.set(scale, scale, scale);
            
            // Make it semi-transparent for preview
            currentPlacementPreview.traverse((child) => {
                if (child.isMesh) {
                    child.material.transparent = true;
                    child.material.opacity = 0.7;
                    child.castShadow = true;
                }
            });
            
            scene.add(currentPlacementPreview);
        });
    }
}

function onMouseMove(event) {
    // Calculate mouse position in normalized device coordinates
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = - (event.clientY / window.innerHeight) * 2 + 1;
    
    // Update the placement preview position
    updatePlacementPreview();
}

function onMouseClick(event) {
    if (!currentPlacementPreview || !selectedAsset) return;
    
    // Get the grid position
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObject(scene.getObjectByName('ground'));
    
    if (intersects.length > 0) {
        const point = intersects[0].point;
        
        // Snap to grid
        const x = Math.round(point.x / CELL_SIZE) * CELL_SIZE;
        const z = Math.round(point.z / CELL_SIZE) * CELL_SIZE;
        
        // Create the object data
        const objectData = {
            assetId: selectedAsset.id,
            assetType: selectedAsset.type,
            position: { x, y: 0, z },
            rotation: { x: 0, y: 0, z: 0 },
            scale: 1,
        };
        
        // If it's a user-uploaded asset, add the URL
        if (selectedAsset.url) {
            objectData.url = selectedAsset.url;
        }
        
        // Save to database
        room.collection('placedObject').create(objectData);
    }
}

function updatePlacementPreview() {
    if (!currentPlacementPreview) return;
    
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObject(scene.getObjectByName('ground'));
    
    if (intersects.length > 0) {
        const point = intersects[0].point;
        
        // Snap to grid
        const x = Math.round(point.x / CELL_SIZE) * CELL_SIZE;
        const z = Math.round(point.z / CELL_SIZE) * CELL_SIZE;
        
        currentPlacementPreview.position.set(x, 0, z);
    }
}

async function uploadAsset() {
    const fileInput = document.getElementById('asset-file');
    const nameInput = document.getElementById('asset-name');
    
    if (!fileInput.files.length) {
        alert('Please select a file');
        return;
    }
    
    const file = fileInput.files[0];
    const name = nameInput.value || file.name;
    
    try {
        const url = await websim.upload(file);
        
        // Save asset to database
        await room.collection('asset').create({
            name: name,
            url: url,
            type: 'model'
        });
        
        // Hide upload panel and reset form
        document.getElementById('upload-panel').style.display = 'none';
        fileInput.value = '';
        nameInput.value = '';
        
        console.log('Asset uploaded successfully');
    } catch (error) {
        console.error('Error uploading asset:', error);
        alert('Failed to upload asset');
    }
}

function setupUserPresence() {
    // Get client info
    clientId = room.party.client.id;
    username = room.party.client.username;
    
    console.log(`Connected as: ${username} (${clientId})`);
    
    // Initialize our avatar position
    updateAvatarPosition();
    
    // Subscribe to presence updates
    room.party.subscribePresence((presence) => {
        Object.keys(presence).forEach(id => {
            if (id === clientId) return; // Skip our own avatar
            
            const peerData = presence[id];
            const peerName = room.party.peers[id]?.username || 'Unknown';
            
            // Create or update avatar
            updatePeerAvatar(id, peerName, peerData);
        });
        
        // Remove avatars of disconnected users
        Object.keys(avatars).forEach(id => {
            if (id === clientId) return;
            if (!presence[id]) {
                removeAvatar(id);
            }
        });
    });
    
    // Subscribe to placed objects
    room.collection('placedObject').subscribe(objects => {
        // Remove all current objects
        Object.keys(placedObjects).forEach(id => {
            if (placedObjects[id] && scene.getObjectById(placedObjects[id].id)) {
                scene.remove(placedObjects[id]);
            }
        });
        placedObjects = {};
        
        // Add all objects from the database
        objects.forEach(obj => {
            createPlacedObject(obj);
        });
    });
}

function updateAvatarPosition() {
    // Update our position in the presence data
    room.party.updatePresence({
        position: {
            x: camera.position.x,
            y: camera.position.y,
            z: camera.position.z
        },
        rotation: {
            x: camera.rotation.x,
            y: camera.rotation.y,
            z: camera.rotation.z
        }
    });
}

function updatePeerAvatar(id, name, data) {
    if (!data.position) return;
    
    if (!avatars[id]) {
        // Create a new avatar for this peer
        const geometry = new THREE.CapsuleGeometry(0.5, 1, 4, 8);
        const material = new THREE.MeshLambertMaterial({ color: getRandomColor(id) });
        const avatar = new THREE.Mesh(geometry, material);
        avatar.castShadow = true;
        
        // Create name label
        const labelDiv = document.createElement('div');
        labelDiv.className = 'avatar-label';
        labelDiv.textContent = name;
        const label = new CSS2DRenderer.CSS2DObject(labelDiv);
        label.position.set(0, 2, 0);
        avatar.add(label);
        
        scene.add(avatar);
        avatars[id] = avatar;
    }
    
    // Update position
    const avatar = avatars[id];
    avatar.position.set(data.position.x, data.position.y, data.position.z);
    
    // Update rotation if available
    if (data.rotation) {
        avatar.rotation.set(data.rotation.x, data.rotation.y, data.rotation.z);
    }
}

function removeAvatar(id) {
    if (avatars[id]) {
        scene.remove(avatars[id]);
        delete avatars[id];
    }
}

function getRandomColor(seed) {
    // Simple hash function for consistent colors based on client ID
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
        hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    }
    
    const color = new THREE.Color();
    color.setHSL((hash % 360) / 360, 0.7, 0.5);
    return color;
}

function createPlacedObject(objectData) {
    if (objectData.assetType === 'primitive') {
        let geometry;
        
        switch (objectData.assetId) {
            case 'cube':
                geometry = new THREE.BoxGeometry(1, 1, 1);
                break;
            case 'sphere':
                geometry = new THREE.SphereGeometry(0.5, 32, 32);
                break;
            case 'cylinder':
                geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
                break;
            default:
                return;
        }
        
        const material = new THREE.MeshStandardMaterial({ color: 0x5555ff });
        const mesh = new THREE.Mesh(geometry, material);
        
        mesh.position.set(
            objectData.position.x,
            objectData.position.y,
            objectData.position.z
        );
        
        if (objectData.rotation) {
            mesh.rotation.set(
                objectData.rotation.x,
                objectData.rotation.y,
                objectData.rotation.z
            );
        }
        
        if (objectData.scale) {
            const scale = typeof objectData.scale === 'number' ? objectData.scale : 1;
            mesh.scale.set(scale, scale, scale);
        }
        
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.id = objectData.id;
        mesh.userData.owner = objectData.username;
        
        scene.add(mesh);
        placedObjects[objectData.id] = mesh;
        
    } else if (objectData.url) {
        // Load GLTF model
        gltfLoader.load(objectData.url, (gltf) => {
            const model = gltf.scene;
            
            // Position, rotate, and scale the model
            model.position.set(
                objectData.position.x,
                objectData.position.y,
                objectData.position.z
            );
            
            if (objectData.rotation) {
                model.rotation.set(
                    objectData.rotation.x,
                    objectData.rotation.y,
                    objectData.rotation.z
                );
            }
            
            // Scale the model appropriately
            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z);
            const scale = (objectData.scale || 1) / maxDim;
            
            model.scale.set(scale, scale, scale);
            
            // Setup shadows
            model.traverse((child) => {
                if (child.isMesh) {
                    child.castShadow = true;
                    child.receiveShadow = true;
                }
            });
            
            model.userData.id = objectData.id;
            model.userData.owner = objectData.username;
            
            scene.add(model);
            placedObjects[objectData.id] = model;
        });
    }
}

// Movement controls
const keysPressed = {};
const moveSpeed = 0.2;

function handleKeyDown(event) {
    keysPressed[event.key.toLowerCase()] = true;
}

function handleKeyUp(event) {
    keysPressed[event.key.toLowerCase()] = false;
}

function processMovement() {
    // Get the camera's forward and right vectors
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    forward.y = 0; // Keep movement along the horizontal plane
    forward.normalize();
    
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    right.y = 0;
    right.normalize();
    
    let moved = false;
    
    // Process WASD movement
    if (keysPressed['w']) {
        camera.position.addScaledVector(forward, moveSpeed);
        moved = true;
    }
    if (keysPressed['s']) {
        camera.position.addScaledVector(forward, -moveSpeed);
        moved = true;
    }
    if (keysPressed['a']) {
        camera.position.addScaledVector(right, -moveSpeed);
        moved = true;
    }
    if (keysPressed['d']) {
        camera.position.addScaledVector(right, moveSpeed);
        moved = true;
    }
    
    // If we moved, update our presence data
    if (moved) {
        updateAvatarPosition();
    }
    
    // Update the list of online users
    updateOnlineUsers();
}

function updateOnlineUsers() {
    const usersDiv = document.getElementById('users-online');
    const peerCount = Object.keys(room.party.peers).length;
    usersDiv.textContent = `Users Online: ${peerCount}`;
}

function checkUrlParameters() {
    const urlParams = new URLSearchParams(window.location.search);
    const x = parseFloat(urlParams.get('x'));
    const y = parseFloat(urlParams.get('y'));
    const z = parseFloat(urlParams.get('z'));
    
    if (!isNaN(x) && !isNaN(z)) {
        camera.position.x = x;
        if (!isNaN(y)) {
            camera.position.y = y;
        } else {
            camera.position.y = 5;
        }
        camera.position.z = z;
        updateAvatarPosition();
    }
}

function animate() {
    requestAnimationFrame(animate);
    
    // Process any movement
    processMovement();
    
    // Update controls
    controls.update();
    
    // Render the scene
    renderer.render(scene, camera);
}

