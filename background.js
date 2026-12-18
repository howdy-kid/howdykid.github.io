window.addEventListener('load', () => {
    const scrambleCharacters = '!<>-_\/[]{}=+*^???####123456789?????#_______              _???"';
    const scrambleElements = [...document.querySelectorAll('[scramble]')];
    const scrambleCyclesPerCharacter = 5;
    const longestTextLength = Math.max(...scrambleElements.map((element) => element.getAttribute('scramble').length));
    const totalScrambleFrames = longestTextLength * scrambleCyclesPerCharacter;

    scrambleElements.forEach((element) => {
        const targetText = element.getAttribute('scramble');
        const characterOrder = [...targetText].map((_, index) => index).sort(() => Math.random() - 0.5);
        const revealFrame = new Array(targetText.length);
        characterOrder.forEach((index, order) => {
            revealFrame[index] = Math.ceil(((order + 1) * totalScrambleFrames) / targetText.length);
        });
        let frame = 0;

        const scramble = () => {
            element.textContent = targetText
                .split('')
                .map((character, index) => {
                    if (frame >= revealFrame[index]) return character;
                    let scrambledCharacter;
                    do {
                        scrambledCharacter = scrambleCharacters[Math.floor(Math.random() * scrambleCharacters.length)];
                    } while (scrambledCharacter === character);
                    return scrambledCharacter;
                })
                .join('');

            frame += 1;
            if (frame <= totalScrambleFrames) requestAnimationFrame(scramble);
            else element.textContent = targetText;
        };

        scramble();
    });

    const container = document.getElementById('background');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);

    const baseFogDensity = 0.0008;
    scene.fog = new THREE.FogExp2(0x000000, baseFogDensity);

    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 2000);
    camera.position.z = 0;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);

    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);

    const particleCount = 1000;
    const r = 1100;
    const halfR = r * 0.5;
    const speedScale = 1;
    const particlesPerAxis = Math.ceil(Math.cbrt(particleCount));
    const particleCellSize = r / particlesPerAxis;

    const particlePositions = new Float32Array(particleCount * 3);
    const renderPositions = new Float32Array(particleCount * 3);
    const velocities = new Float32Array(particleCount * 3);
    const pointVisible = new Uint8Array(particleCount);

    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ff0000';
    ctx.beginPath(); ctx.arc(32, 32, 30, 0, Math.PI * 2); ctx.fill();
    const dotTexture = new THREE.CanvasTexture(canvas);

    for (let i = 0; i < particleCount; i++) {
        const base = i * 3;
        const cellX = i % particlesPerAxis;
        const cellY = Math.floor(i / particlesPerAxis) % particlesPerAxis;
        const cellZ = Math.floor(i / (particlesPerAxis * particlesPerAxis));
        particlePositions[base] = (cellX + Math.random()) * particleCellSize - halfR;
        particlePositions[base + 1] = (cellY + Math.random()) * particleCellSize - halfR;
        particlePositions[base + 2] = (cellZ + Math.random()) * particleCellSize - halfR;
        velocities[base] = (Math.random() - 0.5) * speedScale;
        velocities[base + 1] = (Math.random() - 0.5) * speedScale;
        velocities[base + 2] = (Math.random() - 0.5) * speedScale;
    }

    const pointGeometry = new THREE.BufferGeometry();
    pointGeometry.setAttribute('position', new THREE.BufferAttribute(renderPositions, 3).setUsage(THREE.DynamicDrawUsage));

    const clipPlane = new THREE.Plane();
    const clipNormal = new THREE.Vector3();
    const cameraPositionWithOffset = new THREE.Vector3();
    const worldPoint = new THREE.Vector3();
    const cameraToPoint = new THREE.Vector3();

    const pointMaterial = new THREE.PointsMaterial({
        color: 0xFF0000,
        size: 0,
        map: dotTexture,
        transparent: true,
        alphaTest: 0.5,
        clippingPlanes: [clipPlane],
    });
    const pointCloud = new THREE.Points(pointGeometry, pointMaterial);
    scene.add(pointCloud);

    const triMat = new THREE.MeshBasicMaterial({
        color: 0xFF0000,
        transparent: true,
        opacity: 0.3,
        wireframe: true,
        clippingPlanes: [clipPlane],
    });
    const triGeo = new THREE.BufferGeometry();
    const triPos = new Float32Array(particleCount * 3 * 3);
    const triAttr = new THREE.BufferAttribute(triPos, 3).setUsage(THREE.DynamicDrawUsage);
    triGeo.setAttribute('position', triAttr);
    const triMesh = new THREE.Mesh(triGeo, triMat);
    scene.add(triMesh);

    const lineMat = new THREE.LineBasicMaterial({
        color: 0xFF0000,
        transparent: true,
        opacity: 0.2,
        clippingPlanes: [clipPlane],
    });
    const lineGeo = new THREE.BufferGeometry();
    const linePos = new Float32Array(particleCount * 6 * 3);
    const lineAttr = new THREE.BufferAttribute(linePos, 3).setUsage(THREE.DynamicDrawUsage);
    lineGeo.setAttribute('position', lineAttr);
    const lineMesh = new THREE.LineSegments(lineGeo, lineMat);
    scene.add(lineMesh);

    const maxTriangleDistSq = 90000;
    const cellSize = 200;
    const cellScale = 1 / cellSize;
    const cellsPerAxis = Math.ceil(r / cellSize);
    const cellsPerAxisMax = cellsPerAxis - 1;
    const cellCount = cellsPerAxis * cellsPerAxis * cellsPerAxis;
    const gridHead = new Int32Array(cellCount);
    const gridNext = new Int32Array(particleCount);
    const nearest1 = new Int32Array(particleCount);
    const nearest2 = new Int32Array(particleCount);
    const nearest1Dist = new Float32Array(particleCount);

    const clock = new THREE.Clock();
    let opacityPhase = 0;
    const opacitySpeed = 0.03;
    const throbSpeed = 2;
    const throbAmount = 0.00003;

    function animate() {
        let triIdx = 0;
        let lineIdx = 0;
        let pointIdx = 0;
        const delta = clock.getDelta();
        const elapsed = clock.getElapsedTime();
        const moveScale = delta * 60;

        scene.fog.density = baseFogDensity + (Math.sin(elapsed * throbSpeed) * throbAmount);

        for (let i = 0; i < particleCount; i++) {
            const base = i * 3;
            let x = particlePositions[base] + velocities[base] * moveScale;
            let y = particlePositions[base + 1] + velocities[base + 1] * moveScale;
            let z = particlePositions[base + 2] + velocities[base + 2] * moveScale;
            if (x > halfR || x < -halfR) { velocities[base] *= -1; x = particlePositions[base] + velocities[base] * moveScale; }
            if (y > halfR || y < -halfR) { velocities[base + 1] *= -1; y = particlePositions[base + 1] + velocities[base + 1] * moveScale; }
            if (z > halfR || z < -halfR) { velocities[base + 2] *= -1; z = particlePositions[base + 2] + velocities[base + 2] * moveScale; }
            particlePositions[base] = x;
            particlePositions[base + 1] = y;
            particlePositions[base + 2] = z;
        }

        gridHead.fill(-1);
        for (let i = 0; i < particleCount; i++) {
            const base = i * 3;
            const cx = Math.min(cellsPerAxisMax, Math.max(0, ((particlePositions[base] + halfR) * cellScale) | 0));
            const cy = Math.min(cellsPerAxisMax, Math.max(0, ((particlePositions[base + 1] + halfR) * cellScale) | 0));
            const cz = Math.min(cellsPerAxisMax, Math.max(0, ((particlePositions[base + 2] + halfR) * cellScale) | 0));
            const cellIndex = (cx * cellsPerAxis + cy) * cellsPerAxis + cz;
            gridNext[i] = gridHead[cellIndex];
            gridHead[cellIndex] = i;
        }

        for (let i = 0; i < particleCount; i++) {
            const base = i * 3;
            const ix = particlePositions[base], iy = particlePositions[base + 1], iz = particlePositions[base + 2];
            const gx = ((ix + halfR) * cellScale) | 0, gy = ((iy + halfR) * cellScale) | 0, gz = ((iz + halfR) * cellScale) | 0;
            let lN1 = -1, lN2 = -1, lN1D = Infinity, lN2D = Infinity;

            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dz = -1; dz <= 1; dz++) {
                        const nx = gx + dx, ny = gy + dy, nz = gz + dz;
                        if (nx < 0 || nx >= cellsPerAxis || ny < 0 || ny >= cellsPerAxis || nz < 0 || nz >= cellsPerAxis) continue;
                        let j = gridHead[(nx * cellsPerAxis + ny) * cellsPerAxis + nz];
                        while (j !== -1) {
                            if (j !== i) {
                                const ob = j * 3;
                                const dist = (ix - particlePositions[ob]) ** 2 + (iy - particlePositions[ob + 1]) ** 2 + (iz - particlePositions[ob + 2]) ** 2;
                                if (dist < lN1D) { lN2D = lN1D; lN2 = lN1; lN1D = dist; lN1 = j; }
                                else if (dist < lN2D) { lN2D = dist; lN2 = j; }
                            }
                            j = gridNext[j];
                        }
                    }
                }
            }
            nearest1[i] = lN1; nearest2[i] = lN2; nearest1Dist[i] = lN1D;
        }

        scene.updateMatrixWorld();
        camera.updateMatrixWorld();
        camera.getWorldDirection(clipNormal);

        cameraPositionWithOffset.copy(camera.position).addScaledVector(clipNormal, 0.1);
        clipPlane.setFromNormalAndCoplanarPoint(clipNormal, cameraPositionWithOffset);

        for (let i = 0; i < particleCount; i++) {
            const base = i * 3;
            const ix = particlePositions[base], iy = particlePositions[base + 1], iz = particlePositions[base + 2];
            worldPoint.set(ix, iy, iz).applyMatrix4(pointCloud.matrixWorld);
            cameraToPoint.copy(worldPoint).sub(camera.position);
            pointVisible[i] = cameraToPoint.dot(clipNormal) > 0 ? 1 : 0;
            if (pointVisible[i]) {
                renderPositions[pointIdx++] = ix;
                renderPositions[pointIdx++] = iy;
                renderPositions[pointIdx++] = iz;
            }
        }

        for (let i = 0; i < particleCount; i++) {
            if (!pointVisible[i] || nearest1[i] < 0 || !pointVisible[nearest1[i]]) continue;
            const base = i * 3;
            const n1 = nearest1[i] * 3;
            linePos[lineIdx++] = particlePositions[base]; linePos[lineIdx++] = particlePositions[base + 1]; linePos[lineIdx++] = particlePositions[base + 2];
            linePos[lineIdx++] = particlePositions[n1]; linePos[lineIdx++] = particlePositions[n1 + 1]; linePos[lineIdx++] = particlePositions[n1 + 2];
            if (nearest1Dist[i] < maxTriangleDistSq && nearest2[i] !== -1 && pointVisible[nearest2[i]]) {
                const n2 = nearest2[i] * 3;
                triPos[triIdx++] = particlePositions[base]; triPos[triIdx++] = particlePositions[base + 1]; triPos[triIdx++] = particlePositions[base + 2];
                triPos[triIdx++] = particlePositions[n1]; triPos[triIdx++] = particlePositions[n1 + 1]; triPos[triIdx++] = particlePositions[n1 + 2];
                triPos[triIdx++] = particlePositions[n2]; triPos[triIdx++] = particlePositions[n2 + 1]; triPos[triIdx++] = particlePositions[n2 + 2];
            }
        }

        lineGeo.setDrawRange(0, lineIdx / 3); lineAttr.needsUpdate = true;
        triGeo.setDrawRange(0, triIdx / 3); triAttr.needsUpdate = true;
        pointGeometry.setDrawRange(0, pointIdx / 3);
        pointGeometry.attributes.position.needsUpdate = true;

        opacityPhase += opacitySpeed;
        triMat.opacity = 0.1 + (Math.sin(opacityPhase) * 0.5 + 0.5) * 0.6;
        scene.rotation.y += 0.001;

        renderer.render(scene, camera);
        requestAnimationFrame(animate);
    }

    animate();
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });
});
