// @ts-check
import { parseHDR } from './HDRReader.js'


function initializeContext() {
    const c = document.getElementById("c");
    if (!(c instanceof HTMLCanvasElement)) return;
    /** @type {HTMLCanvasElement} */
    const canvas = c;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    /** @type {WebGL2RenderingContext} */
    const gl = canvas.getContext("webgl2");

    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');

    return {canvas, gl};
}

async function loadText(url) {
    const res = await fetch(url);
    return res.text();
}

async function createShaderProgram(gl) {
    const [vertexShaderSource, fragmentShaderSource] = await Promise.all([
        loadText("shaders/vertex.glsl"),
        loadText("shaders/fragment.glsl")
    ]);

    function compile(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);

        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const info = gl.getShaderInfoLog(shader);
            console.error("Shader compile error:\n", info);
            gl.deleteShader(shader);
            throw new Error("Shader compilation failed");
        }
        
        return shader;
    }

    const shaderProgram = gl.createProgram();
    gl.attachShader(shaderProgram, compile(gl.VERTEX_SHADER, vertexShaderSource));
    gl.attachShader(shaderProgram, compile(gl.FRAGMENT_SHADER, fragmentShaderSource));
    gl.linkProgram(shaderProgram);
    gl.useProgram(shaderProgram);

    return shaderProgram;
}

function setupVertexShader(gl, canvas, shaderProgram) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 3, -1, -1, 3]),
        gl.STATIC_DRAW
    );

    const loc = gl.getAttribLocation(shaderProgram, "position");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    gl.uniform2f(
        gl.getUniformLocation(shaderProgram, "resolution"),
        canvas.width,
        canvas.height
    );
}

let hdriSkybox;
let hdriSkyboxLocation;

async function loadHDRSkybox(gl, canvas, shaderProgram) {
    const response = await fetch("assets/skyboxHDR2.hdr");
    const arrayBuffer = await response.arrayBuffer();
    const hdr = parseHDR(arrayBuffer);

    hdriSkybox = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, hdriSkybox);

    gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGB32F,          // internal format
        hdr.width,
        hdr.height,
        0,
        gl.RGB,             // format
        gl.FLOAT,           // type
        hdr.data
    );

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    hdriSkyboxLocation = gl.getUniformLocation(shaderProgram, "hdriSkybox");

    gl.bindTexture(gl.TEXTURE_2D, hdriSkybox);
    gl.uniform1i(hdriSkyboxLocation, 0);
}

const fpsTitle = document.getElementById("fps_title");
function showFPS(fps) {
    fpsTitle.innerText = "FPS : " + fps;
}

let lastTime = 0;
let runningFPS = 100;
function run(gl, canvas, shaderProgram) {
    init(gl, canvas, shaderProgram);

    function loop(time) {
        let dT = (time - lastTime) / 1000;
        lastTime = time;
        runningFPS = runningFPS * 0.95 + 0.05 / dT;
        showFPS(Math.round(runningFPS));

        if (running || !updated) {
            update(gl, canvas, shaderProgram);
            frameCount++;
            updated = true;
        }

        requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);
}

class SceneObject {
    constructor(color) {
        this.color = color;
        this.emissionColor= [0.0, 0.0, 0.0];
        this.emission = 0.0;
        this.smoothness = 0.0;
        this.specularColor = color;
        this.specularProbability = 1.0;
    }

    setEmissive(emissionColor, emission) {
        this.emissionColor = emissionColor;
        this.emission = emission;
        return this;
    }

    setSmoothness(smoothness) {
        this.smoothness = smoothness;
        return this;
    }

    setSpecular(specularColor, specularProbability) {
        this.specularColor = specularColor;
        this.specularProbability = specularProbability;
        return this;
    }

    toData() {
        const data = [
            [0.0, this.smoothness, 0.0, 0.0],
            [0.0, 0.0, 0.0, 0.0],
            [this.color[0], this.color[1], this.color[2], 0.0],
            [this.emissionColor[0], this.emissionColor[1], this.emissionColor[2], this.emission],
            [this.specularColor[0], this.specularColor[1], this.specularColor[2], this.specularProbability]
        ];
        return data;
    }
}

class Sphere extends SceneObject {
    constructor(center, radius, color) {
        super(color);
        this.center = center;
        this.radius = radius;
    }

    toData() {
        const data = super.toData();
        data[0][0] = 0.0;
        data[1][0] = this.center[0];
        data[1][1] = this.center[1];
        data[1][2] = this.center[2];
        data[1][3] = this.radius;
        return data;
    }
}

class Plane extends SceneObject {
    constructor(normal, offset, color) {
        super(color);
        this.normal = normal;
        this.offset = offset;
    }

    toData() {
        const data = super.toData();
        data[0][0] = 1.0;
        data[1][0] = this.normal[0];
        data[1][1] = this.normal[1];
        data[1][2] = this.normal[2];
        data[1][3] = this.offset;
        return data;
    }
}

function createSlider(parentId, title, value, min, max, step) {
    const container = document.getElementById(parentId);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = min;
    slider.max = max;
    slider.step = step;
    slider.value = value;

    const valueDisplay = document.createElement("span");
    valueDisplay.textContent = slider.value;
    valueDisplay.style.marginLeft = "10px"; // space between slider and value

    slider.addEventListener("input", () => {
        valueDisplay.textContent = slider.value;
        updated = false;
        frameCount = 0;
    });
    if (title !== "") {
        const t = document.createElement("p");
        t.innerText = title;
        container.appendChild(t);
    }
    container.appendChild(slider);
    container.appendChild(valueDisplay);

    return () => {return slider.value};
}

function initializeTAACheckbox() {
    const check = document.getElementById("taa");
    if (!(check instanceof HTMLInputElement)) return;

    check.addEventListener("change", (e) => {
        running = check.checked;
    });
}

let updated = false;
let running = false;

let read;
let write;

const dt = 0.01;

let frameCount = 0;

let yaw = createSlider("params", "Yaw & Pitch", 0.0, -3.15, 3.15, 0.01);
let pitch = createSlider("params", "", 0.0, -3.15, 3.15, 0.01);

let raysPerPixel = createSlider("params", "Rays per Pixel", 10, 1, 50, 1);
let maxDistance = createSlider("params", "Max Distance", 1000, 1, 10000, 1);
let maxReflections = createSlider("params", "Max Reflections", 10, 1, 30, 1);
let skyEmission = createSlider("params", "Sky Emission", 1.0, 0.0, 5.0, 0.1);
initializeTAACheckbox();

let objectsDataChanged = true;
let objectsUBO;
const MAX_OBJECTS = 200;
const objectSize = 5;
const BYTES_PER_OBJECT = 4 * 4 * objectSize;
const bufferSize = MAX_OBJECTS * BYTES_PER_OBJECT;

let objects = [
    new Sphere([0.0, 1.0, 5.0], 1.0, [0.8, 0.2, 0.8]).setSmoothness(0.8).setSpecular([1.0, 1.0, 1.0], 0.4),
    new Sphere([-0.6, 0.3, 3.5], 0.3, [0.5, 0.5, 0.5]).setEmissive([0.2, 1.0, 1.0], 2.0),
    // new Sphere([0.0, 10.0, 4.5], 1.0, [0.5, 0.5, 0.5]).setEmissive([1.0, 1.0, 1.0], 4.0),
    
    new Plane([0.0, 1.0, 0.0], 0.0, [0.9, 0.9, 0.9]).setSmoothness(0.2),
    new Plane([0.0, -1.0, 0.0], -3.0, [0.0, 0.0, 0.0]).setEmissive([1.0, 1.0, 0.8], 1.0),
    
    new Plane([0.0, 0.0, -1.0], -6.0, [1.0, 1.0, 1.0]),
    new Plane([0.0, 0.0, 1.0], -1.0, [1.0, 1.0, 1.0]),
    
    new Plane([1.0, 0.0, 0.0], -2.5, [0.2, 1.0, 0.2]).setSmoothness(0.999),
    new Plane([-1.0, 0.0, 0.0], -2.5, [1.0, 0.2, 0.2]).setSmoothness(0.999),
];

let cameraAnglesLocation;

let objectsCountLocation;

let frameCountLocation;
let previousFrameLocation;

let raysPerPixelLocation;
let maxDistanceLocation;
let maxReflectionsLocation;
let skyEmissionLocation;

function generateObjectsData() {
    const array = new Float32Array(bufferSize / 4);
    const lineOffset = 4 * MAX_OBJECTS;
    objects.forEach((object, oIndex) => {
        const lines = object.toData();
        lines.forEach((line, lIndex) => {
            array.set(line, lineOffset * lIndex + oIndex * 4);
        });
    });
    return array;
}

function createRenderTarget(gl, w, h) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D, 0, gl.RGBA,
    w, h, 0,
    gl.RGBA, gl.UNSIGNED_BYTE, null
  );

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    tex,
    0
  );

  return { tex, fbo };
}

function init(gl, canvas, shaderProgram) {
    objectsUBO = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, objectsUBO);

    gl.bufferData(gl.UNIFORM_BUFFER, bufferSize, gl.DYNAMIC_DRAW);

    const blockIndex = gl.getUniformBlockIndex(shaderProgram, "Objects");
    gl.uniformBlockBinding(shaderProgram, blockIndex, 0);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, objectsUBO);

    read = createRenderTarget(gl, canvas.width, canvas.height);
    write = createRenderTarget(gl, canvas.width, canvas.height);

    gl.bindFramebuffer(gl.FRAMEBUFFER, read.fbo);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo);
    gl.clear(gl.COLOR_BUFFER_BIT);

    cameraAnglesLocation = gl.getUniformLocation(shaderProgram, "cameraAngles");
    objectsCountLocation = gl.getUniformLocation(shaderProgram, "objectsCount");

    raysPerPixelLocation = gl.getUniformLocation(shaderProgram, "raysPerPixel");
    maxDistanceLocation = gl.getUniformLocation(shaderProgram, "maxDistance");
    maxReflectionsLocation = gl.getUniformLocation(shaderProgram, "maxReflections");
    skyEmissionLocation = gl.getUniformLocation(shaderProgram, "skyEmission");

    frameCountLocation = gl.getUniformLocation(shaderProgram, "frameCount");
    previousFrameLocation = gl.getUniformLocation(shaderProgram, "previousFrame");
}

function sendUniforms(gl, shaderProgram) {
    gl.uniform2f(
        cameraAnglesLocation,
        yaw(),
        -pitch()
    );

    gl.uniform1i(objectsCountLocation, objects.length);
    gl.uniform1i(frameCountLocation, frameCount);

    gl.uniform1f(raysPerPixelLocation, raysPerPixel());
    gl.uniform1f(maxDistanceLocation, maxDistance());
    gl.uniform1f(maxReflectionsLocation, maxReflections());
    gl.uniform1f(skyEmissionLocation, skyEmission());
}

function sendObjectsBuffer(gl, shaderProgram) {
    const objectsData = generateObjectsData();

    gl.bindBuffer(gl.UNIFORM_BUFFER, objectsUBO);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, objectsData);
}

function drawFrame(gl, canvas, shaderProgram) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo);
    gl.viewport(0, 0, canvas.width, canvas.height);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, read.tex);
    gl.uniform1i(previousFrameLocation, 2);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, hdriSkybox);
    gl.uniform1i(hdriSkyboxLocation, 0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    [read, write] = [write, read];

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, read.tex);
    gl.uniform1i(previousFrameLocation, 2);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
}

function update(gl, canvas, shaderProgram) {
    sendUniforms(gl, shaderProgram);
    
    if (objectsDataChanged) {
        sendObjectsBuffer(gl, shaderProgram);
        objectsDataChanged = false;
    }

    drawFrame(gl, canvas, shaderProgram);
}

async function main() {
    const {canvas, gl} = initializeContext();

    const shaderProgram = await createShaderProgram(gl);

    setupVertexShader(gl, canvas, shaderProgram);

    await loadHDRSkybox(gl, canvas, shaderProgram);

    //loadSkyboxThenRun(gl, canvas, shaderProgram);

    run(gl, canvas, shaderProgram);
}

main();