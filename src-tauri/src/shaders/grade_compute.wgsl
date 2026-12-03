// AETHER Studio — 32-bit Float Linear / ACES-inspired GPU Compute Color Grading Shader
// Used by Rust wgpu headless compute pipeline for high-precision frame processing & export.

struct GradeUniforms {
    // x: exposure (-3..3), y: contrast (0.5..2.0), z: saturation (0..2.0), w: temperature (-1..1)
    primary_a: vec4<f32>,
    // x: tint (-1..1), y: highlights (-1..1), z: shadows (-1..1), w: lut_intensity (0..1)
    primary_b: vec4<f32>,
    // Lift RGB + Master (w)
    lift: vec4<f32>,
    // Gamma RGB + Master (w)
    gamma: vec4<f32>,
    // Gain RGB + Master (w)
    gain: vec4<f32>,
    // 5-point luminance curve offsets: black, shadow, mid, high, white (packed into 2 vec4s)
    curve_a: vec4<f32>,
    // x: curve_white, y: split_pos (0..1), z: split_enabled (0/1), w: lut_preset_id (0..4)
    curve_b: vec4<f32>,
    // x: vignette (0..1), y: film_grain (0..1), z: width, w: height
    effects: vec4<f32>,
};

@group(0) @binding(0) var input_tex: texture_2d<f32>;
@group(0) @binding(1) var output_tex: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var<uniform> params: GradeUniforms;

fn srgb_to_linear(c: vec3<f32>) -> vec3<f32> {
    let low = c / 12.92;
    let high = pow((c + vec3<f32>(0.055)) / 1.055, vec3<f32>(2.4));
    return select(high, low, c <= vec3<f32>(0.04045));
}

fn linear_to_srgb(c: vec3<f32>) -> vec3<f32> {
    let clamped = max(c, vec3<f32>(0.0));
    let low = clamped * 12.92;
    let high = 1.055 * pow(clamped, vec3<f32>(1.0 / 2.4)) - vec3<f32>(0.055);
    return clamp(select(high, low, clamped <= vec3<f32>(0.0031308)), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn luma_rec709(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

// Filmic ACES-like RRT + ODT soft shoulder tone mapping
fn aces_filmic(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn apply_5point_curve(l: f32) -> f32 {
    let x = clamp(l, 0.0, 1.0);
    let p0 = params.curve_a.x;
    let p1 = params.curve_a.y;
    let p2 = params.curve_a.z;
    let p3 = params.curve_a.w;
    let p4 = params.curve_b.x;

    if (x < 0.25) {
        return mix(p0, p1, smoothstep(0.0, 0.25, x));
    } else if (x < 0.5) {
        return mix(p1, p2, smoothstep(0.25, 0.5, x));
    } else if (x < 0.75) {
        return mix(p2, p3, smoothstep(0.5, 0.75, x));
    }
    return mix(p3, p4, smoothstep(0.75, 1.0, x));
}

fn apply_film_lut(c: vec3<f32>, preset: i32) -> vec3<f32> {
    if (preset == 1) {
        // Kodak 2383 Warm Print: rich teal shadows, warm skin/highlights
        let lum = luma_rec709(c);
        let warm_high = vec3<f32>(c.r * 1.08, c.g * 1.01, c.b * 0.90);
        let cool_shad = vec3<f32>(c.r * 0.92, c.g * 1.01, c.b * 1.07);
        return mix(cool_shad, warm_high, smoothstep(0.15, 0.75, lum));
    } else if (preset == 2) {
        // Silver Halide Editorial: high-microcontrast neutral silver monochrome + subtle red pop
        let lum = luma_rec709(c);
        let red_mask = clamp((c.r - max(c.g, c.b)) * 3.5, 0.0, 1.0);
        let mono = vec3<f32>(pow(lum, 0.95));
        return mix(mono, c * vec3<f32>(1.12, 0.95, 0.95), red_mask * 0.85);
    } else if (preset == 3) {
        // Tokyo Neon Cool: crisp cyan-blue shadows & clean magenta highlights
        let lum = luma_rec709(c);
        let shifted = vec3<f32>(c.r * 0.96 + 0.015, c.g * 1.02, c.b * 1.10);
        return mix(shifted, c * vec3<f32>(1.04, 0.98, 1.06), smoothstep(0.3, 0.9, lum));
    } else if (preset == 4) {
        // Bleach Bypass: desaturated metallic grit with crushed blacks
        let lum = luma_rec709(c);
        let desat = mix(vec3<f32>(lum), c, 0.42);
        return clamp((desat - 0.5) * 1.28 + 0.5, vec3<f32>(0.0), vec3<f32>(1.0));
    }
    return c;
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(input_tex);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }

    let coord = vec2<i32>(i32(gid.x), i32(gid.y));
    let uv = vec2<f32>(f32(gid.x) / f32(dims.x), f32(gid.y) / f32(dims.y));
    let src = textureLoad(input_tex, coord, 0);

    // Split wipe: left side preserves original grade for instant A/B inspection
    if (params.curve_b.z > 0.5 && uv.x < params.curve_b.y) {
        textureStore(output_tex, coord, src);
        return;
    }

    var col = srgb_to_linear(src.rgb);

    // 1. Exposure & White Balance (Temp / Tint)
    let exposure_mult = exp2(params.primary_a.x);
    col *= exposure_mult;
    let temp = params.primary_a.w;
    let tint = params.primary_b.x;
    col *= vec3<f32>(1.0 + temp * 0.18, 1.0 - tint * 0.14, 1.0 - temp * 0.18);

    // 2. Lift / Gamma / Gain (ASC-CDL / DaVinci style in linear domain)
    let lift_offset = params.lift.rgb + vec3<f32>(params.lift.w);
    let gain_mult = max(vec3<f32>(0.05), vec3<f32>(1.0) + params.gain.rgb + vec3<f32>(params.gain.w));
    let gamma_pow = max(vec3<f32>(0.2), vec3<f32>(1.0) / (vec3<f32>(1.0) + params.gamma.rgb + vec3<f32>(params.gamma.w)));

    col = max(col * gain_mult + lift_offset * 0.25, vec3<f32>(0.0));
    col = pow(col, gamma_pow);

    // 3. Shadows & Highlights recovery
    let lum_pre = luma_rec709(col);
    let shadow_weight = 1.0 - smoothstep(0.0, 0.45, lum_pre);
    let high_weight = smoothstep(0.55, 1.0, lum_pre);
    col *= 1.0 + params.primary_b.z * shadow_weight * 0.65 + params.primary_b.y * high_weight * 0.55;

    // 4. Contrast around 18% middle gray
    let pivot = 0.18;
    col = max(pivot * pow(max(col / pivot, vec3<f32>(0.0001)), vec3<f32>(params.primary_a.y)), vec3<f32>(0.0));

    // 5. Filmic curve + 5-point tone curve in display domain
    var graded = linear_to_srgb(mix(col, aces_filmic(col), 0.35));
    let l_disp = luma_rec709(graded);
    if (l_disp > 0.0001) {
        let target_l = apply_5point_curve(l_disp);
        graded *= (target_l / l_disp);
    }

    // 6. Saturation
    let l_sat = luma_rec709(graded);
    graded = mix(vec3<f32>(l_sat), graded, params.primary_a.z);

    // 7. Film LUT Emulation
    let lut_id = i32(round(params.curve_b.w));
    if (lut_id > 0 && params.primary_b.w > 0.001) {
        let lut_col = apply_film_lut(graded, lut_id);
        graded = mix(graded, lut_col, params.primary_b.w);
    }

    // 8. Optical Vignette
    let vig = params.effects.x;
    if (vig > 0.001) {
        let dist = distance(uv, vec2<f32>(0.5, 0.5)) * 1.4142;
        let atten = 1.0 - smoothstep(0.45, 1.2, dist) * vig * 0.72;
        graded *= atten;
    }

    textureStore(output_tex, coord, vec4<f32>(clamp(graded, vec3<f32>(0.0), vec3<f32>(1.0)), src.a));
}
