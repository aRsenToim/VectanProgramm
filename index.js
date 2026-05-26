// ── Scene Setup ──────────────────────────────────────────
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d0d0f);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(5, 5, 8);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

// ── Orbit Controls (manual, no CDN dependency) ───────────
let isDragging = false, prevMouse = { x: 0, y: 0 };
let spherical = { theta: 0.6, phi: 0.9, r: 12 };

function updateCamera() {
    camera.position.set(
        spherical.r * Math.sin(spherical.phi) * Math.cos(spherical.theta),
        spherical.r * Math.cos(spherical.phi),
        spherical.r * Math.sin(spherical.phi) * Math.sin(spherical.theta)
    );
    camera.lookAt(0, 1, 0);
}
updateCamera();

renderer.domElement.addEventListener('mousedown', e => { isDragging = true; prevMouse = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('mouseup', () => isDragging = false);
renderer.domElement.addEventListener('mousemove', e => {
    if (!isDragging) return;
    const dx = e.clientX - prevMouse.x, dy = e.clientY - prevMouse.y;
    spherical.theta -= dx * 0.008;
    spherical.phi = Math.max(0.1, Math.min(Math.PI - 0.1, spherical.phi + dy * 0.008));
    prevMouse = { x: e.clientX, y: e.clientY };
    updateCamera();
});
renderer.domElement.addEventListener('wheel', e => {
    spherical.r = Math.max(3, Math.min(30, spherical.r + e.deltaY * 0.015));
    updateCamera();
}, { passive: true });

let touchStart = null;
renderer.domElement.addEventListener('touchstart', e => {
    if (e.touches.length === 1) { isDragging = true; touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY }; prevMouse = touchStart; }
}, { passive: true });
renderer.domElement.addEventListener('touchend', () => isDragging = false, { passive: true });
renderer.domElement.addEventListener('touchmove', e => {
    if (e.touches.length === 1 && isDragging) {
        const dx = e.touches[0].clientX - prevMouse.x, dy = e.touches[0].clientY - prevMouse.y;
        spherical.theta -= dx * 0.008;
        spherical.phi = Math.max(0.1, Math.min(Math.PI - 0.1, spherical.phi + dy * 0.008));
        prevMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        updateCamera();
    }
}, { passive: true });

// ── Lights ────────────────────────────────────────────────
scene.add(new THREE.AmbientLight(0xffffff, 0.5));
const dirLight = new THREE.DirectionalLight(0xffffff, 0.7);
dirLight.position.set(8, 15, 10);
scene.add(dirLight);

// ── Axes ──────────────────────────────────────────────────
const axisLength = 3.5;
const axesGroup = new THREE.Group();
axesGroup.add(new THREE.ArrowHelper(new THREE.Vector3(1,0,0), new THREE.Vector3(0,0,0), axisLength, 0xff5566, 0.25, 0.12));
axesGroup.add(new THREE.ArrowHelper(new THREE.Vector3(0,1,0), new THREE.Vector3(0,0,0), axisLength, 0x00e5a0, 0.25, 0.12));
axesGroup.add(new THREE.ArrowHelper(new THREE.Vector3(0,0,1), new THREE.Vector3(0,0,0), axisLength, 0x40d0ff, 0.25, 0.12));
scene.add(axesGroup);

const axisPoints3D = {
    x: new THREE.Vector3(axisLength + 0.3, 0, 0),
    y: new THREE.Vector3(0, axisLength + 0.3, 0),
    z: new THREE.Vector3(0, 0, axisLength + 0.3)
};
const labelsContainer = document.getElementById('labels-container');
const labelEls = {};
['x','y','z'].forEach(axis => {
    const el = document.createElement('div');
    el.className = `axis-label ${axis}`;
    el.innerText = axis.toUpperCase();
    labelsContainer.appendChild(el);
    labelEls[axis] = el;
});

function updateAxisLabels() {
    const wp = new THREE.Vector3();
    for (const axis in axisPoints3D) {
        wp.copy(axisPoints3D[axis]);
        wp.project(camera);
        if (wp.z > 1) { labelEls[axis].style.display = 'none'; continue; }
        labelEls[axis].style.display = 'block';
        labelEls[axis].style.left = `${(wp.x * .5 + .5) * window.innerWidth}px`;
        labelEls[axis].style.top  = `${(-(wp.y * .5) + .5) * window.innerHeight}px`;
    }
}

// ── Geometry ──────────────────────────────────────────────
const geometryGroup = new THREE.Group();
scene.add(geometryGroup);
let capMesh = null;
let currentShape = 'paraboloid';
let normalArrows = new THREE.Group();
scene.add(normalArrows);
let fieldLines = new THREE.Group();
scene.add(fieldLines);

const baseMat = () => new THREE.MeshPhongMaterial({ color: 0x3b5bdb, side: THREE.DoubleSide, wireframe: true, transparent: true, opacity: 0.2 });
const capMat  = () => new THREE.MeshPhongMaterial({ color: 0x6c63ff, side: THREE.DoubleSide, transparent: true, opacity: 0.5 });

function evaluateCustomZ(x, y) {
    try { return math.compile(document.getElementById('custom-z-input').value).evaluate({ x, y }); }
    catch(e) { return 0; }
}

function getCustomNormal(x, y, sign = 1) {
    const h = 0.00001;
    const dz_dx = (evaluateCustomZ(x+h, y) - evaluateCustomZ(x-h, y)) / (2*h);
    const dz_dy = (evaluateCustomZ(x, y+h) - evaluateCustomZ(x, y-h)) / (2*h);
    return new THREE.Vector3(-dz_dx * sign, -dz_dy * sign, sign).normalize();
}

function getOrientSign() { return parseInt(document.getElementById('normal-orient').value); }

function buildCustomCap(paramFunc, mat) {
    const geo = new THREE.BufferGeometry();
    const verts = [], idx = [];
    const N = 40;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        const p = paramFunc(i/N, j/N);
        verts.push(p.x, p.y, p.z);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const r1 = i*(N+1), r2 = (i+1)*(N+1);
        idx.push(r1+j, r1+j+1, r2+j);
        idx.push(r1+j+1, r2+j+1, r2+j);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    capMesh = new THREE.Mesh(geo, mat);
    geometryGroup.add(capMesh);
}

function buildBoundaryLine(r, zFunc) {
    const pts = [];
    for (let i = 0; i <= 64; i++) {
        const phi = (i/64) * Math.PI * 2;
        pts.push(new THREE.Vector3(r*Math.cos(phi), r*Math.sin(phi), zFunc(phi)));
    }
    const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xff9040, linewidth: 2 })
    );
    geometryGroup.add(line);
}

function updateGeometry() {
    while (geometryGroup.children.length > 0) geometryGroup.remove(geometryGroup.children[0]);
    capMesh = null;

    currentShape = document.getElementById('geometry-select').value;
    document.getElementById('custom-geometry-inputs').style.display = currentShape === 'custom' ? 'block' : 'none';

    const bm = baseMat(), cm = capMat();

    if (currentShape === 'paraboloid') {
        const R = Math.sqrt(2);
        geometryGroup.add(new THREE.Mesh(new THREE.ParametricGeometry((u, v, t) => {
            let r = u*R, phi = v*2*Math.PI; t.set(r*Math.cos(phi), r*Math.sin(phi), r*r);
        }, 30, 30), bm));
        capMesh = new THREE.Mesh(new THREE.CircleGeometry(R, 32), cm);
        capMesh.position.z = 2;
        geometryGroup.add(capMesh);
        buildBoundaryLine(R, () => 2);

    } else if (currentShape === 'cylinder') {
        geometryGroup.add(new THREE.Mesh(new THREE.ParametricGeometry((u, v, t) => {
            let phi = u*2*Math.PI, x = Math.cos(phi), y = Math.sin(phi); t.set(x, y, v*(y+2));
        }, 40, 20), bm));
        buildCustomCap((u, v) => {
            let r = u, phi = v*2*Math.PI, x = r*Math.cos(phi), y = r*Math.sin(phi);
            return new THREE.Vector3(x, y, y+2);
        }, cm);
        buildBoundaryLine(1, phi => Math.sin(phi)+2);

    } else if (currentShape === 'sphere') {
        const R = 2, zMin = 1;
        geometryGroup.add(new THREE.Mesh(
            new THREE.SphereGeometry(R, 32, 16, 0, Math.PI*2, Math.acos(zMin/R), Math.PI), bm));
        const maxT = Math.acos(zMin/R);
        buildCustomCap((u, v) => {
            let theta = u*maxT, phi = v*2*Math.PI;
            return new THREE.Vector3(R*Math.sin(theta)*Math.cos(phi), R*Math.sin(theta)*Math.sin(phi), R*Math.cos(theta));
        }, cm);
        buildBoundaryLine(Math.sqrt(R*R - zMin*zMin), () => zMin);

    } else if (currentShape === 'cone') {
        const zCap = 2;
        geometryGroup.add(new THREE.Mesh(new THREE.ParametricGeometry((u, v, t) => {
            let r = u*zCap, phi = v*2*Math.PI; t.set(r*Math.cos(phi), r*Math.sin(phi), r);
        }, 30, 30), bm));
        capMesh = new THREE.Mesh(new THREE.CircleGeometry(zCap, 32), cm);
        capMesh.position.z = zCap;
        geometryGroup.add(capMesh);
        buildBoundaryLine(zCap, () => zCap);

    } else if (currentShape === 'saddle') {
        const R = 1;
        const cylG = new THREE.CylinderGeometry(R, R, 4, 32, 1, true);
        cylG.rotateX(Math.PI/2);
        geometryGroup.add(new THREE.Mesh(cylG, bm));
        buildCustomCap((u, v) => {
            let r = u*R, phi = v*2*Math.PI, x = r*Math.cos(phi), y = r*Math.sin(phi);
            return new THREE.Vector3(x, y, x*x - y*y);
        }, cm);
        buildBoundaryLine(R, phi => { let x = R*Math.cos(phi), y = R*Math.sin(phi); return x*x - y*y; });

    } else if (currentShape === 'custom') {
        const R = parseFloat(document.getElementById('custom-r-input').value) || 1;
        buildCustomCap((u, v) => {
            let r = u*R, phi = v*2*Math.PI, x = r*Math.cos(phi), y = r*Math.sin(phi);
            return new THREE.Vector3(x, y, evaluateCustomZ(x, y));
        }, cm);
        buildBoundaryLine(R, phi => { let x = R*Math.cos(phi), y = R*Math.sin(phi); return evaluateCustomZ(x, y); });
    }

    updateNormalVectors();
    updateFieldLines();
    calculateFlux();
}

// ── Field Evaluation ──────────────────────────────────────
function evaluateField(x, y, z) {
    try {
        const s = { x, y, z };
        return new THREE.Vector3(
            math.compile(document.getElementById('ax-input').value).evaluate(s),
            math.compile(document.getElementById('ay-input').value).evaluate(s),
            math.compile(document.getElementById('az-input').value).evaluate(s)
        );
    } catch(e) { return new THREE.Vector3(0, 0, 0); }
}

function getNormalAtPoint(p, sign = 1) {
    let n = new THREE.Vector3(0, 0, sign);
    if (currentShape === 'cylinder') n.set(0, -sign, sign);
    else if (currentShape === 'sphere') n.set(p.x*sign, p.y*sign, p.z*sign);
    else if (currentShape === 'saddle') n.set(-2*p.x*sign, 2*p.y*sign, sign);
    else if (currentShape === 'custom') return getCustomNormal(p.x, p.y, sign);
    return n.normalize();
}

// ── Normal Vector Visualization ───────────────────────────
function updateNormalVectors() {
    while (normalArrows.children.length > 0) normalArrows.remove(normalArrows.children[0]);
    if (!document.getElementById('show-normals-chk').checked) return;

    const sign = getOrientSign();
    const pts = getSampleSurfacePoints(5, 5);
    pts.forEach(p => {
        const n = getNormalAtPoint(p, sign);
        const arrow = new THREE.ArrowHelper(n, p, 0.5, 0xffd060, 0.12, 0.06);
        normalArrows.add(arrow);
    });
}

function getSampleSurfacePoints(stepsU, stepsV) {
    const pts = [];
    for (let i = 0; i < stepsU; i++) {
        for (let j = 0; j < stepsV; j++) {
            let u = (i + 0.5) / stepsU, phi = (j + 0.5) / stepsV * 2 * Math.PI;
            let p = getSurfacePoint(u, phi);
            if (p) pts.push(p);
        }
    }
    return pts;
}

function getSurfacePoint(u, phi) {
    if (currentShape === 'paraboloid') {
        let r = u * Math.sqrt(2); return new THREE.Vector3(r*Math.cos(phi), r*Math.sin(phi), 2);
    } else if (currentShape === 'cylinder') {
        let x = u*Math.cos(phi), y = u*Math.sin(phi); return new THREE.Vector3(x, y, y+2);
    } else if (currentShape === 'sphere') {
        let theta = u * Math.acos(0.5), R = 2;
        return new THREE.Vector3(R*Math.sin(theta)*Math.cos(phi), R*Math.sin(theta)*Math.sin(phi), R*Math.cos(theta));
    } else if (currentShape === 'cone') {
        let r = u * 2; return new THREE.Vector3(r*Math.cos(phi), r*Math.sin(phi), 2);
    } else if (currentShape === 'saddle') {
        let x = u*Math.cos(phi), y = u*Math.sin(phi); return new THREE.Vector3(x, y, x*x-y*y);
    } else if (currentShape === 'custom') {
        let R = parseFloat(document.getElementById('custom-r-input').value) || 1;
        let r = u*R, x = r*Math.cos(phi), y = r*Math.sin(phi);
        return new THREE.Vector3(x, y, evaluateCustomZ(x, y));
    }
    return null;
}

// ── Field Lines Visualization ─────────────────────────────
function updateFieldLines() {
    while (fieldLines.children.length > 0) fieldLines.remove(fieldLines.children[0]);
    if (!document.getElementById('show-fieldlines-chk').checked) return;

    const seeds = [
        new THREE.Vector3(1, 0, 1), new THREE.Vector3(-1, 0, 1),
        new THREE.Vector3(0, 1, 1), new THREE.Vector3(0, -1, 1),
        new THREE.Vector3(1, 1, 0), new THREE.Vector3(-1, -1, 0),
        new THREE.Vector3(0.5, 0.5, 2), new THREE.Vector3(-0.5, 1, 0.5),
    ];

    seeds.forEach(seed => {
        const pts = [seed.clone()];
        let cur = seed.clone();
        for (let i = 0; i < 60; i++) {
            const A = evaluateField(cur.x, cur.y, cur.z);
            const len = A.length();
            if (len < 0.001 || len > 100) break;
            A.multiplyScalar(0.1 / len);
            cur = cur.clone().add(A);
            if (cur.length() > 8) break;
            pts.push(cur.clone());
        }
        if (pts.length < 2) return;
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xff5566, transparent: true, opacity: 0.5 }));
        fieldLines.add(line);
    });
}

// ── Flux Calculation ──────────────────────────────────────
function calculateFlux() {
    try {
        const axE = math.compile(document.getElementById('ax-input').value);
        const ayE = math.compile(document.getElementById('ay-input').value);
        const azE = math.compile(document.getElementById('az-input').value);
        const sign = getOrientSign();
        let flux = 0;
        const N = 60;
        const dr = 1.0/N, dphi = (2*Math.PI)/N;

        for (let i = 0; i < N; i++) {
            const u = (i+0.5)*dr;
            for (let j = 0; j < N; j++) {
                const phi = (j+0.5)*dphi;
                let x=0, y=0, z=0;
                const s = () => ({ x, y, z });

                switch (currentShape) {
                    case 'paraboloid': {
                        const r = u*Math.sqrt(2); x = r*Math.cos(phi); y = r*Math.sin(phi); z = 2;
                        flux += sign * azE.evaluate(s()) * r * (Math.sqrt(2)/N) * dphi; break;
                    }
                    case 'cylinder': {
                        x = u*Math.cos(phi); y = u*Math.sin(phi); z = y+2;
                        const sc = s();
                        flux += sign * (azE.evaluate(sc) - ayE.evaluate(sc)) * u * dr * dphi; break;
                    }
                    case 'sphere': {
                        const maxT = Math.acos(0.5), theta = u*maxT;
                        x = 2*Math.sin(theta)*Math.cos(phi); y = 2*Math.sin(theta)*Math.sin(phi); z = 2*Math.cos(theta);
                        const A = evaluateField(x, y, z);
                        const dot = A.x*(x/2) + A.y*(y/2) + A.z*(z/2);
                        flux += sign * dot * 4*Math.sin(theta)*(maxT/N)*dphi; break;
                    }
                    case 'cone': {
                        const r = u*2; x = r*Math.cos(phi); y = r*Math.sin(phi); z = 2;
                        flux += sign * azE.evaluate(s()) * r * (2/N) * dphi; break;
                    }
                    case 'saddle': {
                        x = u*Math.cos(phi); y = u*Math.sin(phi); z = x*x - y*y;
                        const A = evaluateField(x, y, z);
                        flux += sign * (-A.x*(2*x) - A.y*(-2*y) + A.z) * u * dr * dphi; break;
                    }
                    case 'custom': {
                        const R = parseFloat(document.getElementById('custom-r-input').value)||1;
                        const r = u*R; x = r*Math.cos(phi); y = r*Math.sin(phi); z = evaluateCustomZ(x, y);
                        const h = 0.00001;
                        const dzdx = (evaluateCustomZ(x+h,y) - evaluateCustomZ(x-h,y))/(2*h);
                        const dzdy = (evaluateCustomZ(x,y+h) - evaluateCustomZ(x,y-h))/(2*h);
                        const sc = s();
                        flux += sign * (-axE.evaluate(sc)*dzdx - ayE.evaluate(sc)*dzdy + azE.evaluate(sc)) * r * (R/N) * dphi; break;
                    }
                }
            }
        }
        document.getElementById('result-display').textContent = `Поток Ф = ${flux.toFixed(5)}`;
        return flux;
    } catch(e) {
        document.getElementById('result-display').textContent = 'Ошибка в формулах';
        return null;
    }
}

// Numerical partial derivative ∂f/∂x at point (x,y,z)
function partialDeriv(expr, varName, x, y, z) {
    const h = 1e-5;
    const s1 = { x, y, z }, s2 = { x, y, z };
    s1[varName] += h; s2[varName] -= h;
    return (expr.evaluate(s1) - expr.evaluate(s2)) / (2*h);
}

// Divergence: div A = ∂Ax/∂x + ∂Ay/∂y + ∂Az/∂z
function computeDivergence(x, y, z) {
    try {
        const axE = math.compile(document.getElementById('ax-input').value);
        const ayE = math.compile(document.getElementById('ay-input').value);
        const azE = math.compile(document.getElementById('az-input').value);
        return partialDeriv(axE,'x',x,y,z) + partialDeriv(ayE,'y',x,y,z) + partialDeriv(azE,'z',x,y,z);
    } catch(e) { return NaN; }
}

// Curl / Rot: rot A = (∂Az/∂y − ∂Ay/∂z, ∂Ax/∂z − ∂Az/∂x, ∂Ay/∂x − ∂Ax/∂y)
function computeCurl(x, y, z) {
    try {
        const axE = math.compile(document.getElementById('ax-input').value);
        const ayE = math.compile(document.getElementById('ay-input').value);
        const azE = math.compile(document.getElementById('az-input').value);
        return {
            x: partialDeriv(azE,'y',x,y,z) - partialDeriv(ayE,'z',x,y,z),
            y: partialDeriv(axE,'z',x,y,z) - partialDeriv(azE,'x',x,y,z),
            z: partialDeriv(ayE,'x',x,y,z) - partialDeriv(axE,'y',x,y,z),
        };
    } catch(e) { return { x:NaN, y:NaN, z:NaN }; }
}

// Average div/rot over a sample of points (more robust than single point)
function averageOverSample(fn) {
    const pts = [
        [1,0,0],[0,1,0],[0,0,1],[-1,0,0],[0,-1,0],[0,0,-1],
        [1,1,0],[0,1,1],[1,0,1],[-1,-1,0],[0.5,0.5,0.5]
    ];
    let sum = 0, count = 0;
    pts.forEach(([x,y,z]) => {
        const v = fn(x,y,z);
        if (!isNaN(v) && isFinite(v)) { sum += v; count++; }
    });
    return count > 0 ? sum/count : NaN;
}

function averageCurlOverSample() {
    const pts = [[1,0,0],[0,1,0],[0,0,1],[-1,0,1],[1,-1,0],[0.5,0.5,0.5]];
    let sx=0, sy=0, sz=0, n=0;
    pts.forEach(([x,y,z]) => {
        const c = computeCurl(x,y,z);
        if (!isNaN(c.x)) { sx += c.x; sy += c.y; sz += c.z; n++; }
    });
    if (n === 0) return { x:NaN, y:NaN, z:NaN };
    return { x:sx/n, y:sy/n, z:sz/n };
}

// Volume integral of divergence for Gauss theorem
function volumeIntegralDiv() {
    let total = 0;
    const N = 20;
    const dx = 4/N, dy = 4/N, dz = 4/N;
    for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++)
    for (let k = 0; k < N; k++) {
        const x = -2 + (i+0.5)*dx;
        const y = -2 + (j+0.5)*dy;
        const z = 0 + (k+0.5)*dz;
        if (isInsideVolume(x, y, z)) {
            const d = computeDivergence(x, y, z);
            if (!isNaN(d) && isFinite(d)) total += d * dx * dy * dz;
        }
    }
    return total;
}

function isInsideVolume(x, y, z) {
    switch(currentShape) {
        case 'paraboloid': return z >= x*x+y*y && z <= 2;
        case 'cylinder': return x*x+y*y <= 1 && z >= 0 && z <= y+2;
        case 'sphere': return x*x+y*y+z*z <= 4 && z >= 1;
        case 'cone': return z >= Math.sqrt(x*x+y*y) && z <= 2;
        case 'saddle': return x*x+y*y <= 1 && Math.abs(z) <= Math.abs(x*x - y*y) + 0.1;
        case 'custom': {
            const R = parseFloat(document.getElementById('custom-r-input').value)||1;
            const zSurf = evaluateCustomZ(x,y);
            return x*x+y*y <= R*R && z >= 0 && z <= zSurf;
        }
    }
    return false;
}

function performAnalysis() {
    // --- Divergence ---
    const divAvg = averageOverSample(computeDivergence);
    const divEl = document.getElementById('div-result');
    const divVerdict = document.getElementById('div-verdict');
    divEl.textContent = isNaN(divAvg) ? 'Ошибка вычисления' : `div A ≈ ${divAvg.toFixed(5)} (среднее)`;

    const divFormula = buildDivFormula();
    document.getElementById('div-formula').textContent = divFormula;

    if (!isNaN(divAvg)) {
        if (Math.abs(divAvg) < 0.001) {
            divVerdict.innerHTML = '<span class="verdict-ok">✓ Соленоидальное поле — источников нет (div A ≈ 0)</span>';
        } else if (divAvg > 0) {
            divVerdict.innerHTML = '<span class="verdict-warn">▲ Есть источники (div A > 0)</span>';
        } else {
            divVerdict.innerHTML = '<span class="verdict-warn">▼ Есть стоки (div A < 0)</span>';
        }
    }

    // --- Curl ---
    const curl = averageCurlOverSample();
    const rotEl = document.getElementById('rot-result');
    const rotVerdict = document.getElementById('rot-verdict');
    const curlMag = Math.sqrt(curl.x**2 + curl.y**2 + curl.z**2);
    rotEl.textContent = isNaN(curl.x)
        ? 'Ошибка вычисления'
        : `rot A ≈ (${curl.x.toFixed(3)}, ${curl.y.toFixed(3)}, ${curl.z.toFixed(3)})\n|rot A| ≈ ${curlMag.toFixed(5)}`;

    const rotFormula = buildRotFormula();
    document.getElementById('rot-formula').textContent = rotFormula;

    if (!isNaN(curl.x)) {
        if (curlMag < 0.01) {
            rotVerdict.innerHTML = '<span class="verdict-ok">✓ Безвихревое поле (rot A ≈ 0)</span>';
        } else {
            rotVerdict.innerHTML = '<span class="verdict-warn">⟳ Поле имеет вихри (rot A ≠ 0)</span>';
        }
    }

    // --- Field type ---
    const typeEl = document.getElementById('field-type-result');
    const isSolenoidal = !isNaN(divAvg) && Math.abs(divAvg) < 0.01;
    const isPotential  = !isNaN(curl.x) && curlMag < 0.01;
    let typeStr = '';
    if (isPotential && isSolenoidal) {
        typeStr = '<span class="verdict-ok">✓ Гармоническое поле\n(потенциальное + соленоидальное)\nΔφ = 0 (уравнение Лапласа)</span>';
    } else if (isPotential) {
        typeStr = '<span class="verdict-info">Потенциальное поле\n(rot A = 0, существует потенциал φ)</span>';
    } else if (isSolenoidal) {
        typeStr = '<span class="verdict-info">Соленоидальное поле\n(div A = 0, вихревое)</span>';
    } else {
        typeStr = '<span class="verdict-warn">Общее векторное поле\n(не потенциальное, не соленоидальное)</span>';
    }
    typeEl.innerHTML = typeStr;

    // --- Potential ---
    const potEl = document.getElementById('potential-result');
    if (isPotential) {
        potEl.innerHTML = '<span class="verdict-ok">Поле потенциально.\nПотенциал φ существует.\nОбщий метод: φ = ∫Ax dx + g(y,z)</span>';
    } else {
        potEl.innerHTML = '<span class="verdict-warn">Поле не потенциально (rot A ≠ 0).\nПотенциала не существует.</span>';
    }
}

function buildDivFormula() {
    const ax = document.getElementById('ax-input').value;
    const ay = document.getElementById('ay-input').value;
    const az = document.getElementById('az-input').value;
    return `div A = ∂(${ax})/∂x + ∂(${ay})/∂y + ∂(${az})/∂z`;
}

function buildRotFormula() {
    const ay = document.getElementById('ay-input').value;
    const az = document.getElementById('az-input').value;
    return `rot A = (∂(${az})/∂y − ∂(${ay})/∂z) i − ...`;
}

function checkGaussTheorem() {
    const gaussEl = document.getElementById('gauss-result');
    gaussEl.textContent = 'Считаю...';

    setTimeout(() => {
        try {
            const surfFlux = calculateFlux();
            const volDiv  = volumeIntegralDiv();
            if (surfFlux === null) { gaussEl.textContent = 'Ошибка вычисления потока'; return; }

            const diff = Math.abs(surfFlux - volDiv);
            const relErr = Math.abs(surfFlux) > 0.001 ? (diff / Math.abs(surfFlux) * 100).toFixed(2) : diff.toFixed(5);

            gaussEl.innerHTML =
                `Поток через S: ${surfFlux.toFixed(4)}\n` +
                `∭ div A dV: ${volDiv.toFixed(4)}\n` +
                `Погрешность: ${relErr}%\n` +
                (diff < Math.max(0.5, Math.abs(surfFlux)*0.1)
                    ? '<span class="verdict-ok">✓ Теорема подтверждается</span>'
                    : '<span class="verdict-warn">⚠ Расхождение (незамкн. поверхность?)</span>');
        } catch(e) {
            gaussEl.textContent = 'Ошибка: ' + e.message;
        }
    }, 50);
}

const raycaster = new THREE.Raycaster();
const mouse2D = new THREE.Vector2();
let hoverArrow = null;

function handlePointerMove(cx, cy) {
    mouse2D.x =  (cx / window.innerWidth)  * 2 - 1;
    mouse2D.y = -(cy / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse2D, camera);
    if (!capMesh) return;
    const hits = raycaster.intersectObject(capMesh);

    if (hits.length > 0) {
        const p = hits[0].point;
        const A = evaluateField(p.x, p.y, p.z);
        const n = getNormalAtPoint(p, getOrientSign());
        const density = A.dot(n);

        document.getElementById('hover-coords').textContent =
            `X: ${p.x.toFixed(2)}  Y: ${p.y.toFixed(2)}  Z: ${p.z.toFixed(2)}`;
        document.getElementById('hover-vector').innerHTML =
            `<b>A</b> = (${A.x.toFixed(2)}, ${A.y.toFixed(2)}, ${A.z.toFixed(2)})<br>` +
            `<b>n</b> = (${n.x.toFixed(2)}, ${n.y.toFixed(2)}, ${n.z.toFixed(2)})<br>` +
            `<b>Плотность</b> A·n = ${density.toFixed(3)}`;

        if (hoverArrow) scene.remove(hoverArrow);
        const dir = A.clone().normalize();
        const len = Math.min(A.length() * 0.4, 2);
        if (len > 0.01) {
            hoverArrow = new THREE.ArrowHelper(dir, p, len, 0xff5566, 0.15, 0.08);
            scene.add(hoverArrow);
        }
    } else {
        if (hoverArrow) { scene.remove(hoverArrow); hoverArrow = null; }
        document.getElementById('hover-coords').textContent = 'Наведите курсор на поверхность...';
        document.getElementById('hover-vector').textContent = '';
    }
}

window.addEventListener('mousemove', e => handlePointerMove(e.clientX, e.clientY));
window.addEventListener('touchmove', e => { if (e.touches.length > 0) handlePointerMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
window.addEventListener('touchstart', e => { if (e.touches.length > 0) handlePointerMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });

document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`tab-${target}`).classList.add('active');

        // Mobile: show/hide panel
        const panel = document.getElementById('left-panel');
        if (window.innerWidth <= 768) {
            panel.classList.toggle('mobile-show', true);
        }
    });
});

document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.getElementById('ax-input').value = btn.dataset.ax;
        document.getElementById('ay-input').value = btn.dataset.ay;
        document.getElementById('az-input').value = btn.dataset.az;
        calculateFlux();
    });
});

document.getElementById('geometry-select').addEventListener('change', updateGeometry);
document.getElementById('calculate-btn').addEventListener('click', calculateFlux);
document.getElementById('analyze-btn').addEventListener('click', performAnalysis);
document.getElementById('gauss-btn').addEventListener('click', checkGaussTheorem);
document.getElementById('custom-z-input').addEventListener('input', updateGeometry);
document.getElementById('custom-r-input').addEventListener('input', updateGeometry);
document.getElementById('show-normals-chk').addEventListener('change', updateNormalVectors);
document.getElementById('show-fieldlines-chk').addEventListener('change', updateFieldLines);
document.getElementById('normal-orient').addEventListener('change', () => { updateNormalVectors(); calculateFlux(); });
document.getElementById('ax-input').addEventListener('change', () => { updateFieldLines(); });
document.getElementById('ay-input').addEventListener('change', () => { updateFieldLines(); });
document.getElementById('az-input').addEventListener('change', () => { updateFieldLines(); });

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

function animate() {
    requestAnimationFrame(animate);
    updateAxisLabels();
    renderer.render(scene, camera);
}

updateGeometry();
animate();
