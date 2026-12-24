#version 450
// FXAA 3.11 (Timothy Lottes, NVIDIA), quality preset, on the game's picture before it is scaled (nvn_present.cpp).
// Compiled into nvn_fxaa_spirv.inc: glslc -O --target-env=vulkan1.0 -mfmt=num nvn_fxaa.frag
layout(set = 0, binding = 0) uniform sampler2D src;
layout(push_constant) uniform P { vec4 region; } p;  // x, y, width, height of the picture in src, in texels
layout(location = 0) out vec4 color;

vec3 rgb(vec2 at) {  // at: pixels within the picture, kept inside it
    return textureLod(src, (p.region.xy + clamp(at, vec2(0.5), p.region.zw - 0.5)) / vec2(textureSize(src, 0)), 0.0).rgb;
}
float brightness(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float luma(vec2 at) { return brightness(rgb(at)); }

void main() {
    vec2 pos = gl_FragCoord.xy;
    vec3 center = rgb(pos);
    float m = brightness(center);
    float n = luma(pos + vec2(0, -1)), s = luma(pos + vec2(0, 1));
    float w = luma(pos + vec2(-1, 0)), e = luma(pos + vec2(1, 0));
    float hi = max(m, max(max(n, s), max(w, e))), lo = min(m, min(min(n, s), min(w, e)));
    float range = hi - lo;
    if (range < max(0.0312, hi * 0.125)) {
        color = vec4(center, 1.0);
        return;
    }
    float nw = luma(pos + vec2(-1, -1)), ne = luma(pos + vec2(1, -1));
    float sw = luma(pos + vec2(-1, 1)), se = luma(pos + vec2(1, 1));
    float edgeH = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e);
    float edgeV = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
    bool horizontal = edgeH >= edgeV;
    float l1 = horizontal ? n : w, l2 = horizontal ? s : e;
    bool first = abs(l1 - m) >= abs(l2 - m);
    float gradient = 0.25 * max(abs(l1 - m), abs(l2 - m));
    float side = first ? -1.0 : 1.0;
    vec2 across = horizontal ? vec2(0.0, side) : vec2(side, 0.0);
    vec2 along = horizontal ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    float edgeLuma = 0.5 * ((first ? l1 : l2) + m);

    // Both ways along the edge to its ends.
    const float steps[10] = float[](1.0, 1.0, 1.0, 1.0, 1.0, 1.5, 2.0, 2.0, 4.0, 8.0);
    vec2 a = pos + 0.5 * across, b = a;
    float da = 0.0, db = 0.0;
    bool doneA = false, doneB = false;
    for (int i = 0; i < 10 && !(doneA && doneB); i++) {
        if (!doneA) a -= along * steps[i], da = luma(a) - edgeLuma, doneA = abs(da) >= gradient;
        if (!doneB) b += along * steps[i], db = luma(b) - edgeLuma, doneB = abs(db) >= gradient;
    }
    float distA = horizontal ? pos.x - a.x : pos.y - a.y;
    float distB = horizontal ? b.x - pos.x : b.y - pos.y;
    float endDelta = distA < distB ? da : db;
    float edgeBlend = (endDelta < 0.0) != (m < edgeLuma) ? 0.5 - min(distA, distB) / (distA + distB) : 0.0;

    // Single-pixel detail (thin branches, wires).
    float average = (2.0 * (n + s + w + e) + nw + ne + sw + se) / 12.0;
    float detail = smoothstep(0.0, 1.0, clamp(abs(average - m) / range, 0.0, 1.0));
    color = vec4(rgb(pos + max(edgeBlend, detail * detail * 0.75) * across), 1.0);
}
