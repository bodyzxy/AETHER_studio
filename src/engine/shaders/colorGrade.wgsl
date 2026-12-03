// AETHER Studio — Register-Based DAG WebGPU Color Grading Shader
// Evaluates strictly connected Source -> Output graph paths with multi-branch parallel merges.

struct NodeUniform {
    v0: vec4<f32>, // exposure, contrast, saturation, temperature
    v1: vec4<f32>, // tint, highlights, shadows, lut_intensity
    v2: vec4<f32>, // lift.rgb, lift.master
    v3: vec4<f32>, // gamma.rgb, gamma.master
    v4: vec4<f32>, // gain.rgb, gain.master
    v5: vec4<f32>, // curve c0, c1, c2, c3
    v6: vec4<f32>, // curve c4, lut_preset_id, mix, vignette
    v7: vec4<f32>, // mask_signed_feather, mask_x, mask_y, mask_radius
    v8: vec4<f32>, // in_reg_a, in_reg_b, out_reg, enabled
};

struct GradeSceneUniforms {
    global0: vec4<f32>, // split_pos, split_enabled, step_count, grain
    global1: vec4<f32>, // out_reg_a, out_reg_b, 0, 0
    nodes: array<NodeUniform, 8>,
};

struct VertexOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@group(0) @binding(0) var frame_sampler: sampler;
@group(0) @binding(1) var frame_tex: texture_2d<f32>;
@group(0) @binding(2) var<uniform> scene: GradeSceneUniforms;

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VertexOut {
    var pos = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0, -1.0), vec2<f32>(-1.0,  1.0),
        vec2<f32>(-1.0,  1.0), vec2<f32>( 1.0, -1.0), vec2<f32>( 1.0,  1.0)
    );
    var uvs = array<vec2<f32>, 6>(
        vec2<f32>(0.0, 1.0), vec2<f32>(1.0, 1.0), vec2<f32>(0.0, 0.0),
        vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 1.0), vec2<f32>(1.0, 0.0)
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

fn apply_5point_curve(l: f32, n: NodeUniform) -> f32 {
    let x = clamp(l, 0.0, 1.0);
    let p0 = n.v5.x;
    let p1 = n.v5.y;
    let p2 = n.v5.z;
    let p3 = n.v5.w;
    let p4 = n.v6.x;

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
    let lum = luma_rec709(c);
    if (preset == 1) {
        let warm_high = vec3<f32>(c.r * 1.08, c.g * 1.01, c.b * 0.90);
        let cool_shad = vec3<f32>(c.r * 0.92, c.g * 1.01, c.b * 1.07);
        return mix(cool_shad, warm_high, smoothstep(0.15, 0.75, lum));
    } else if (preset == 2) {
        let red_mask = clamp((c.r - max(c.g, c.b)) * 3.5, 0.0, 1.0);
        let mono = vec3<f32>(pow(lum, 0.95));
        return mix(mono, c * vec3<f32>(1.14, 0.95, 0.95), red_mask * 0.85);
    } else if (preset == 3) {
        let shifted = vec3<f32>(c.r * 0.95 + 0.015, c.g * 1.02, c.b * 1.11);
        return mix(shifted, c * vec3<f32>(1.04, 0.98, 1.06), smoothstep(0.3, 0.9, lum));
    } else if (preset == 4) {
        let desat = mix(vec3<f32>(lum), c, 0.42);
        return clamp((desat - 0.5) * 1.28 + 0.5, vec3<f32>(0.0), vec3<f32>(1.0));
    }
    return c;
}

fn eval_node(src_srgb: vec3<f32>, uv: vec2<f32>, n: NodeUniform) -> vec3<f32> {
    var col = srgb_to_linear(src_srgb);
    col *= exp2(n.v0.x);
    col *= vec3<f32>(1.0 + n.v0.w * 0.18, 1.0 - n.v1.x * 0.14, 1.0 - n.v0.w * 0.18);

    let lift_offset = n.v2.rgb + vec3<f32>(n.v2.w);
    let gamma_pow = max(vec3<f32>(0.2), vec3<f32>(1.0) / (vec3<f32>(1.0) + n.v3.rgb + vec3<f32>(n.v3.w)));
    let gain_mult = max(vec3<f32>(0.05), vec3<f32>(1.0) + n.v4.rgb + vec3<f32>(n.v4.w));

    col = max(col * gain_mult + lift_offset * 0.25, vec3<f32>(0.0));
    col = pow(col, gamma_pow);

    let lp = luma_rec709(col);
    let shad_w = 1.0 - smoothstep(0.0, 0.45, lp);
    let high_w = smoothstep(0.55, 1.0, lp);
    col *= 1.0 + n.v1.z * shad_w * 0.65 + n.v1.y * high_w * 0.55;

    let pivot = 0.18;
    col = max(pivot * pow(max(col / pivot, vec3<f32>(0.0001)), vec3<f32>(n.v0.y)), vec3<f32>(0.0));

    var out_c = linear_to_srgb(col);
    let ld = luma_rec709(out_c);
    if (ld > 0.0001) {
        out_c *= (apply_5point_curve(ld, n) / ld);
    }

    let ls = luma_rec709(out_c);
    out_c = mix(vec3<f32>(ls), out_c, n.v0.z);

    let lut_id = i32(round(n.v6.y));
    if (lut_id > 0 && n.v1.w > 0.001) {
        out_c = mix(out_c, apply_film_lut(out_c, lut_id), n.v1.w);
    }

    let vig = n.v6.w;
    if (vig > 0.001) {
        let dist = distance(uv, vec2<f32>(0.5, 0.5)) * 1.4142;
        out_c *= 1.0 - smoothstep(0.45, 1.2, dist) * vig * 0.72;
    }

    var mask_alpha = n.v6.z;
    let m_signed = n.v7.x;
    if (abs(m_signed) > 0.001) {
        let feather = abs(m_signed);
        let d = distance(vec2<f32>((uv.x - n.v7.y) * 1.7777, uv.y - n.v7.z), vec2<f32>(0.0, 0.0));
        var inside = 1.0 - smoothstep(max(0.01, n.v7.w - feather * 0.5), n.v7.w + feather * 0.5, d);
        if (m_signed < 0.0) {
            inside = 1.0 - inside;
        }
        mask_alpha *= inside;
    }

    return clamp(mix(src_srgb, out_c, clamp(mask_alpha, 0.0, 1.0)), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
    let src = textureSample(frame_tex, frame_sampler, in.uv);

    if (scene.global0.y > 0.5 && in.uv.x < scene.global0.x) {
        return src;
    }

    var regs: array<vec3<f32>, 9>;
    regs[0] = src.rgb;

    let count = min(i32(round(scene.global0.z)), 8);
    for (var i = 0; i < count; i = i + 1) {
        let n = scene.nodes[i];
        let reg_a = clamp(i32(round(n.v8.x)), 0, 8);
        let reg_b = i32(round(n.v8.y));
        let out_reg = clamp(i32(round(n.v8.z)), 1, 8);
        let enabled = n.v8.w > 0.5;

        var base_col = regs[reg_a];
        if (reg_b >= 0 && reg_b <= 8) {
            base_col = mix(base_col, regs[reg_b], 0.5);
        }

        if (enabled) {
            regs[out_reg] = eval_node(base_col, in.uv, n);
        } else {
            regs[out_reg] = base_col;
        }
    }

    let out_a = clamp(i32(round(scene.global1.x)), 0, 8);
    let out_b = i32(round(scene.global1.y));
    var final_col = regs[out_a];
    if (out_b >= 0 && out_b <= 8) {
        final_col = mix(final_col, regs[out_b], 0.5);
    }

    return vec4<f32>(final_col, src.a);
}
