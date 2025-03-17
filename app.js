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

function setupEventListeners() {
    // Add mouse move event listener for raycasting
    document.addEventListener('mousemove', (event) => {
        mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
        
        // Update placement preview if an asset is selected
        if (selectedAsset && currentPlacementPreview) {
            updatePlacementPreview();
        }
    });
    
    // Add click event listener for object placement and selection
    document.addEventListener('click', (event) => {
        // Don't handle clicks on UI elements
        if (event.target.tagName === 'BUTTON' || 
            event.target.closest('#asset-library') || 
            event.target.closest('#upload-panel')) {
            return;
        }
        
        if (selectedAsset) {
            placeObject();
        } else {
            selectObject();
        }
    });
    
    // Asset library click
    document.getElementById('asset-list').addEventListener('click', (event) => {
        const assetItem = event.target.closest('.asset-item');
        if (assetItem) {
            const assetId = assetItem.dataset.id;
            selectAsset(assetId);
        }
    });
    
    // Upload button
    document.getElementById('upload-btn').addEventListener('click', () => {
        document.getElementById('upload-panel').style.display = 'block';
    });
    
    // Cancel upload
    document.getElementById('cancel-upload').addEventListener('click', () => {
        document.getElementById('upload-panel').style.display = 'none';
    });
    
    // Submit upload
    document.getElementById('submit-upload').addEventListener('click', uploadAsset);
    
    // Remove button
    document.getElementById('remove-btn').addEventListener('click', removeSelectedObject);
}

async function loadAssetLibrary() {
    // Clear existing assets in the UI
    const assetList = document.getElementById('asset-list');
    assetList.innerHTML = '';
    
    // Load default assets
    defaultAssets.forEach(asset => {
        const assetElement = document.createElement('div');
        assetElement.className = 'asset-item';
        assetElement.dataset.id = asset.id;
        assetElement.innerHTML = asset.name;
        assetList.appendChild(assetElement);
    });
    
    // Load custom assets from persistent storage
    try {
        const customAssets = room.collection('assets').getList();
        customAssets.forEach(asset => {
            const assetElement = document.createElement('div');
            assetElement.className = 'asset-item';
            assetElement.dataset.id = asset.id;
            assetElement.innerHTML = asset.name;
            assetList.appendChild(assetElement);
        });
    } catch (error) {
        console.error("Error loading custom assets:", error);
    }
    
    // Load placed objects from persistent storage
    try {
        const placedObjectsData = room.collection('placedObjects').getList();
        placedObjectsData.forEach(objData => {
            createObjectFromData(objData);
        });
    } catch (error) {
        console.error("Error loading placed objects:", error);
    }
}

function setupUserPresence() {
    // Set up client ID and username
    clientId = room.party.client.id;
    username = room.party.client.username;
    
    // Update user list
    updateUserList();
    
    // Set initial presence
    room.party.updatePresence({
        position: { x: 0, y: 1, z: 0 },
        rotation: 0
    });
    
    // Subscribe to presence updates
    room.party.subscribePresence(presence => {
        updateAvatars(presence);
    });
    
    // Subscribe to peer updates
    room.party.subscribe(peers => {
        updateUserList();
    });
    
    // Handle WebSocket messages
    room.onmessage = (event) => {
        const data = event.data;
        
        switch(data.type) {
            case "connected":
                console.log(`User connected: ${data.username}`);
                break;
            case "disconnected":
                console.log(`User disconnected: ${data.username}`);
                break;
            case "placeObject":
                handleObjectPlacement(data);
                break;
            case "removeObject":
                handleObjectRemoval(data);
                break;
            default:
                console.log("Received event:", data);
        }
    };
}

function checkUrlParameters() {
    const urlParams = new URLSearchParams(window.location.search);
    const x = parseFloat(urlParams.get('x') || 0);
    const y = parseFloat(urlParams.get('y') || 1);
    const z = parseFloat(urlParams.get('z') || 0);
    
    // Set camera position if parameters are provided
    if (urlParams.has('x') || urlParams.has('y') || urlParams.has('z')) {
        camera.position.set(x, y, z);
        controls.update();
    }
}

function updateUserList() {
    const userList = document.getElementById('users-online');
    userList.innerHTML = `<strong>Users Online:</strong> ${Object.keys(room.party.peers).length}`;
}

function updateAvatars(presence) {
    // Update or create avatars for each user
    for (const peerId in presence) {
        updatePeerAvatar(peerId, presence[peerId]);
    }
    
    // Remove avatars for disconnected users
    Object.keys(avatars).forEach(peerId => {
        if (!presence[peerId]) {
            scene.remove(avatars[peerId].avatar);
            if (avatars[peerId].label) {
                scene.remove(avatars[peerId].label);
            }
            delete avatars[peerId];
        }
    });
}

function updatePeerAvatar(peerId, presenceData) {
    if (!presenceData.position) return;
    
    if (!avatars[peerId]) {
        // Create a new avatar
        const geometry = new THREE.CapsuleGeometry(0.5, 1, 4, 8);
        const material = new THREE.MeshStandardMaterial({ color: getRandomColor() });
        const avatar = new THREE.Mesh(geometry, material);
        avatar.castShadow = true;
        
        // Create label for username
        const peerName = room.party.peers[peerId]?.username || "Unknown";
        const labelDiv = document.createElement('div');
        labelDiv.className = 'avatar-label';
        labelDiv.textContent = peerName;
        const label = new CSS2DObject(labelDiv);
        label.position.set(0, 2, 0);
        
        avatar.add(label);
        scene.add(avatar);
        
        avatars[peerId] = { avatar, label };
    }
    
    // Update avatar position
    const avatar = avatars[peerId].avatar;
    avatar.position.set(
        presenceData.position.x,
        presenceData.position.y,
        presenceData.position.z
    );
    
    if (presenceData.rotation !== undefined) {
        avatar.rotation.y = presenceData.rotation;
    }
}

function selectAsset(assetId) {
    // Find the asset in our lists
    const asset = [...defaultAssets, ...room.collection('assets').getList()]
        .find(a => a.id === assetId);
    
    if (!asset) {
        console.error("Asset not found:", assetId);
        return;
    }
    
    // Set as selected asset
    selectedAsset = asset;
    console.log("Selected asset:", asset.name);
    
    // Remove any previous preview
    if (currentPlacementPreview) {
        scene.remove(currentPlacementPreview);
    }
    
    // Create a new preview object
    createPlacementPreview();
    
    // Highlight selected asset in UI
    document.querySelectorAll('.asset-item').forEach(item => {
        if (item.dataset.id === assetId) {
            item.style.background = 'rgba(100,100,255,0.6)';
        } else {
            item.style.background = 'rgba(100,100,100,0.3)';
        }
    });
}

function createPlacementPreview() {
    // Create a preview based on the asset type
    if (selectedAsset.type === 'primitive') {
        let geometry;
        
        switch(selectedAsset.id) {
            case 'cube':
                geometry = new THREE.BoxGeometry(2, 2, 2);
                break;
            case 'sphere':
                geometry = new THREE.SphereGeometry(1, 32, 32);
                break;
            case 'cylinder':
                geometry = new THREE.CylinderGeometry(1, 1, 2, 32);
                break;
            default:
                geometry = new THREE.BoxGeometry(1, 1, 1);
        }
        
        const material = new THREE.MeshStandardMaterial({
            color: 0x88aaff,
            transparent: true,
            opacity: 0.5
        });
        
        currentPlacementPreview = new THREE.Mesh(geometry, material);
    } else if (selectedAsset.type === 'model') {
        // Load the 3D model for preview
        gltfLoader.load(selectedAsset.url, (gltf) => {
            currentPlacementPreview = gltf.scene;
            currentPlacementPreview.traverse(child => {
                if (child.isMesh) {
                    // Make the preview semi-transparent
                    child.material = new THREE.MeshStandardMaterial({
                        color: 0x88aaff,
                        transparent: true,
                        opacity: 0.5
                    });
                }
            });
            scene.add(currentPlacementPreview);
        });
    }
    
    if (currentPlacementPreview) {
        scene.add(currentPlacementPreview);
        updatePlacementPreview();
    }
}

function updatePlacementPreview() {
    if (!currentPlacementPreview) return;
    
    // Raycast to find the position on the grid
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(scene.children);
    
    for (let i = 0; i < intersects.length; i++) {
        if (intersects[i].object.name === "ground") {
            const position = intersects[i].point;
            
            // Snap to grid
            position.x = Math.round(position.x / CELL_SIZE) * CELL_SIZE;
            position.z = Math.round(position.z / CELL_SIZE) * CELL_SIZE;
            position.y = 0;
            
            // If it's a model, adjust Y position based on its size
            if (selectedAsset.type === 'model') {
                const box = new THREE.Box3().setFromObject(currentPlacementPreview);
                const height = box.max.y - box.min.y;
                position.y = height / 2;
            } else {
                // For primitives, adjust Y based on geometry
                switch(selectedAsset.id) {
                    case 'cube':
                    case 'cylinder':
                        position.y = 1;
                        break;
                    case 'sphere':
                        position.y = 1;
                        break;
                }
            }
            
            currentPlacementPreview.position.copy(position);
            break;
        }
    }
}

function placeObject() {
    if (!selectedAsset || !currentPlacementPreview) return;
    
    // Get the position from the preview
    const position = currentPlacementPreview.position.clone();
    
    // Create object data
    const objectData = {
        assetId: selectedAsset.id,
        position: { x: position.x, y: position.y, z: position.z },
        type: selectedAsset.type,
        url: selectedAsset.url
    };
    
    // Save to persistent storage
    try {
        room.collection('placedObjects').create(objectData);
    } catch (error) {
        console.error("Error saving object:", error);
    }
    
    // Create the object
    createObjectFromData(objectData);
    
    // Send event to other users
    room.send({
        type: "placeObject",
        objectData
    });
    
    // Clear the selection
    scene.remove(currentPlacementPreview);
    currentPlacementPreview = null;
    selectedAsset = null;
    
    // Reset UI highlight
    document.querySelectorAll('.asset-item').forEach(item => {
        item.style.background = 'rgba(100,100,100,0.3)';
    });
}

function createObjectFromData(objectData) {
    // Create the object based on its type
    let object;
    
    if (objectData.type === 'primitive') {
        let geometry;
        
        switch(objectData.assetId) {
            case 'cube':
                geometry = new THREE.BoxGeometry(2, 2, 2);
                break;
            case 'sphere':
                geometry = new THREE.SphereGeometry(1, 32, 32);
                break;
            case 'cylinder':
                geometry = new THREE.CylinderGeometry(1, 1, 2, 32);
                break;
            default:
                geometry = new THREE.BoxGeometry(1, 1, 1);
        }
        
        const material = new THREE.MeshStandardMaterial({
            color: Math.random() * 0xffffff
        });
        
        object = new THREE.Mesh(geometry, material);
    } else if (objectData.type === 'model') {
        // Load the 3D model
        gltfLoader.load(objectData.url, (gltf) => {
            object = gltf.scene;
            object.position.set(
                objectData.position.x,
                objectData.position.y,
                objectData.position.z
            );
            scene.add(object);
            
            // Store the object reference
            placedObjects[objectData.id] = object;
        });
        
        // Return early as loading is asynchronous
        return;
    }
    
    // Set object position
    object.position.set(
        objectData.position.x,
        objectData.position.y,
        objectData.position.z
    );
    
    object.castShadow = true;
    object.receiveShadow = true;
    
    // Add to scene
    scene.add(object);
    
    // Store the object reference
    placedObjects[objectData.id] = object;
}

function selectObject() {
    // Raycast to find clickable objects
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(scene.children);
    
    // Clear previous selection
    if (selectedObject) {
        selectedObject.material.emissive.setHex(0x000000);
    }
    
    selectedObject = null;
    
    // Find first non-ground object
    for (let i = 0; i < intersects.length; i++) {
        if (intersects[i].object.name !== "ground" && 
            intersects[i].object !== gridHelper &&
            !avatars[Object.keys(avatars).find(id => avatars[id].avatar === intersects[i].object)]) {
            
            selectedObject = intersects[i].object;
            
            // Highlight selected object
            if (selectedObject.material) {
                selectedObject.material.emissive.setHex(0x333333);
            }
            
            break;
        }
    }
}

function removeSelectedObject() {
    if (!selectedObject) return;
    
    // Find the object ID
    const objectId = Object.keys(placedObjects).find(id => 
        placedObjects[id] === selectedObject || placedObjects[id].getObjectById(selectedObject.id)
    );
    
    if (objectId) {
        // Remove from scene
        scene.remove(placedObjects[objectId]);
        
        // Remove from persistent storage
        try {
            room.collection('placedObjects').delete(objectId);
        } catch (error) {
            console.error("Error removing object:", error);
        }
        
        // Send event to other users
        room.send({
            type: "removeObject",
            objectId
        });
        
        // Clear references
        delete placedObjects[objectId];
        selectedObject = null;
    }
}

async function uploadAsset() {
    const fileInput = document.getElementById('asset-file');
    const nameInput = document.getElementById('asset-name');
    
    if (!fileInput.files.length || !nameInput.value) {
        alert("Please select a file and enter a name");
        return;
    }
    
    try {
        // Upload the file
        const file = fileInput.files[0];
        const url = await websim.upload(file);
        
        // Create asset record
        const asset = await room.collection('assets').create({
            name: nameInput.value,
            url: url,
            type: 'model'
        });
        
        // Add to asset library
        const assetList = document.getElementById('asset-list');
        const assetElement = document.createElement('div');
        assetElement.className = 'asset-item';
        assetElement.dataset.id = asset.id;
        assetElement.innerHTML = asset.name;
        assetList.appendChild(assetElement);
        
        // Close panel and reset inputs
        document.getElementById('upload-panel').style.display = 'none';
        fileInput.value = '';
        nameInput.value = '';
        
    } catch (error) {
        console.error("Error uploading asset:", error);
        alert("Error uploading asset: " + error.message);
    }
}

function handleObjectPlacement(data) {
    // Check if we already have this object
    if (placedObjects[data.objectData.id]) return;
    
    // Create the object
    createObjectFromData(data.objectData);
}

function handleObjectRemoval(data) {
    // Remove the object if we have it
    if (placedObjects[data.objectId]) {
        scene.remove(placedObjects[data.objectId]);
        delete placedObjects[data.objectId];
    }
}

function getRandomColor() {
    return Math.random() * 0xffffff;
}

function animate() {
    requestAnimationFrame(animate);
    
    // Update controls
    controls.update();
    
    // Update user position
    if (camera && room) {
        const pos = camera.position;
        room.party.updatePresence({
            position: { x: pos.x, y: pos.y, z: pos.z },
            rotation: camera.rotation.y
        });
    }
    
    // Render scene
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
}