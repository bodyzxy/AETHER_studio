// AETHER Studio — Frontend Real-Time WebGPU Shader (120fps Viewport Grading)

struct GradeUniforms {
    primary_a: vec4<f32>, // x: exposure, y: contrast, z: saturation, w: temperature
    primary_b: vec4<f32>, // x: tint, y: highlights, z: shadows, w: lut_intensity
    lift: vec4<f32>,
    gamma: vec4<f32>,
    gain: vec4<f32>,
    curve_a: vec4<f32>,
    curve_b: vec4<f32>,   // x: curve_white, y: split_pos, z: split_enabled, w: lut_preset_id
    effects: vec4<f32>,   // x: vignette, y: grain, z: width, w: height
};

struct VertexOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@group(0) @binding(0) var frame_sampler: sampler;
@group(0) @binding(1) var frame_tex: texture_2d<f32>;
@group(0) @binding(2) var<uniform> params: GradeUniforms;

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VertexOut {
    var pos = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 1.0, -1.0),
        vec2<f32>(-1.0,  1.0),
        vec2<f32>(-1.0,  1.0),
        vec2<f32>( 1.0, -1.0),
        vec2<f32>( 1.0,  1.0)
    );
    var uvs = array<vec2<f32>, 6>(
        vec2<f32>(0.0, 1.0),
        vec2<f32>(1.0, 1.0),
        vec2<f32>(0.0, 0.0),
        vec2<f32>(0.0, 0.0),
        vec2<f32>(1.0, 1.0),
        vec2<f32>(1.0, 0.0)
    );
    var out: VertexOut;
    out.pos = vec4<f32>(pos[vid], 0.0, 1.0);
    out.uv = uvs[vid];
    return out;
}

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

fn aces_filmic(x: vec3<f32>) -> vec3<f32> {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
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
        let lum = luma_rec709(c);
        let warm_high = vec3<f32>(c.r * 1.08, c.g * 1.01, c.b * 0.90);
        let cool_shad = vec3<f32>(c.r * 0.92, c.g * 1.01, c.b * 1.07);
        return mix(cool_shad, warm_high, smoothstep(0.15, 0.75, lum));
    } else if (preset == 2) {
        let lum = luma_rec709(c);
        let red_mask = clamp((c.r - max(c.g, c.b)) * 3.5, 0.0, 1.0);
        let mono = vec3<f32>(pow(lum, 0.95));
        return mix(mono, c * vec3<f32>(1.14, 0.95, 0.95), red_mask * 0.85);
    } else if (preset == 3) {
        let lum = luma_rec709(c);
        let shifted = vec3<f32>(c.r * 0.95 + 0.015, c.g * 1.02, c.b * 1.11);
        return mix(shifted, c * vec3<f32>(1.04, 0.98, 1.06), smoothstep(0.3, 0.9, lum));
    } else if (preset == 4) {
        let lum = luma_rec709(c);
        let desat = mix(vec3<f32>(lum), c, 0.42);
        return clamp((desat - 0.5) * 1.28 + 0.5, vec3<f32>(0.0), vec3<f32>(1.0));
    }
    return c;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
    let src = textureSample(frame_tex, frame_sampler, in.uv);

    if (params.curve_b.z > 0.5 && in.uv.x < params.curve_b.y) {
        return src;
    }

    var col = srgb_to_linear(src.rgb);
    col *= exp2(params.primary_a.x);
    col *= vec3<f32>(1.0 + params.primary_a.w * 0.18, 1.0 - params.primary_b.x * 0.14, 1.0 - params.primary_a.w * 0.18);

    let lift_offset = params.lift.rgb + vec3<f32>(params.lift.w);
    let gain_mult = max(vec3<f32>(0.05), vec3<f32>(1.0) + params.gain.rgb + vec3<f32>(params.gain.w));
    let gamma_pow = max(vec3<f32>(0.2), vec3<f32>(1.0) / (vec3<f32>(1.0) + params.gamma.rgb + vec3<f32>(params.gamma.w)));

    col = max(col * gain_mult + lift_offset * 0.25, vec3<f32>(0.0));
    col = pow(col, gamma_pow);

    let lum_pre = luma_rec709(col);
    let shadow_weight = 1.0 - smoothstep(0.0, 0.45, lum_pre);
    let high_weight = smoothstep(0.55, 1.0, lum_pre);
    col *= 1.0 + params.primary_b.z * shadow_weight * 0.65 + params.primary_b.y * high_weight * 0.55;

    let pivot = 0.18;
    col = max(pivot * pow(max(col / pivot, vec3<f32>(0.0001)), vec3<f32>(params.primary_a.y)), vec3<f32>(0.0));

    var graded = linear_to_srgb(mix(col, aces_filmic(col), 0.35));
    let l_disp = luma_rec709(graded);
    if (l_disp > 0.0001) {
        graded *= (apply_5point_curve(l_disp) / l_disp);
    }

    let l_sat = luma_rec709(graded);
    graded = mix(vec3<f32>(l_sat), graded, params.primary_a.z);

    let lut_id = i32(round(params.curve_b.w));
    if (lut_id > 0 && params.primary_b.w > 0.001) {
        graded = mix(graded, apply_film_lut(graded, lut_id), params.primary_b.w);
    }

    let vig = params.effects.x;
    if (vig > 0.001) {
        let dist = distance(in.uv, vec2<f32>(0.5, 0.5)) * 1.4142;
        graded *= 1.0 - smoothstep(0.45, 1.2, dist) * vig * 0.72;
    }

    return vec4<f32>(clamp(graded, vec3<f32>(0.0), vec3<f32>(1.0)), src.a);
}
