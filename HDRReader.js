/**
 * Parse an RLE-compressed HDR (.hdr) file
 * Converts RGBE to float RGB32F for WebGL
 * @param {ArrayBuffer} arrayBuffer
 * @returns {Object} { width, height, data: Float32Array }
 */
export function parseHDR(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const decoder = new TextDecoder("ascii");

    // --- Parse header ---
    let offset = 0;
    while (true) {
        const lineEnd = bytes.indexOf(10, offset); // find newline
        if (lineEnd === -1) throw new Error("Invalid HDR file");

        const line = decoder.decode(bytes.subarray(offset, lineEnd)).trim();
        offset = lineEnd + 1;

        if (line === "") break; // end of header
    }

    // --- Parse resolution string ---
    const resLineEnd = bytes.indexOf(10, offset);
    const resLine = decoder.decode(bytes.subarray(offset, resLineEnd)).trim();
    offset = resLineEnd + 1;

    const resMatch = resLine.match(/-Y (\d+) \+X (\d+)/);
    if (!resMatch) throw new Error("Invalid HDR resolution line");
    const height = parseInt(resMatch[1]);
    const width = parseInt(resMatch[2]);

    // --- Decode RLE pixels ---
    const data = new Float32Array(width * height * 3);
    let ptr = 0; // index in Float32Array

    for (let y = 0; y < height; y++) {
        // Read scanline header
        if (bytes[offset++] !== 2 || bytes[offset++] !== 2) {
            throw new Error("Unsupported HDR format (old RLE?)");
        }
        const scanlineWidth = (bytes[offset++] << 8) | bytes[offset++];
        if (scanlineWidth !== width) throw new Error("HDR scanline width mismatch");

        // Each color channel is RLE-compressed separately
        const scanline = new Uint8Array(width * 4);
        for (let channel = 0; channel < 4; channel++) {
            let x = 0;
            while (x < width) {
                const b = bytes[offset++];
                if (b > 128) {
                    // run of repeated value
                    const count = b - 128;
                    const val = bytes[offset++];
                    for (let i = 0; i < count; i++) scanline[x * 4 + channel] = val, x++;
                } else {
                    // non-run
                    const count = b;
                    for (let i = 0; i < count; i++) scanline[x * 4 + channel] = bytes[offset++], x++;
                }
            }
        }

        // Convert RGBE -> float
        for (let x = 0; x < width; x++) {
            const r = scanline[x * 4 + 0];
            const g = scanline[x * 4 + 1];
            const b = scanline[x * 4 + 2];
            const e = scanline[x * 4 + 3];

            if (e) {
                const f = Math.pow(2.0, e - 128.0) / 256.0;
                data[ptr++] = r * f;
                data[ptr++] = g * f;
                data[ptr++] = b * f;
            } else {
                data[ptr++] = 0;
                data[ptr++] = 0;
                data[ptr++] = 0;
            }
        }
    }

    return { width, height, data };
}

/**
 * Example usage: load .hdr and upload to WebGL
 */
// async function loadHDRTexture(gl, url) {
//     const response = await fetch(url);
//     const arrayBuffer = await response.arrayBuffer();
//     const hdr = parseHDR(arrayBuffer);

//     const texture = gl.createTexture();
//     gl.bindTexture(gl.TEXTURE_2D, texture);

//     gl.texImage2D(
//         gl.TEXTURE_2D,
//         0,
//         gl.RGB32F,          // internal format
//         hdr.width,
//         hdr.height,
//         0,
//         gl.RGB,             // format
//         gl.FLOAT,           // type
//         hdr.data
//     );

//     gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
//     gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
//     gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
//     gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

//     return texture;
// }
