// AETHER Studio — Register-Based DAG WebGPU Shader
// Supports: 3D .cube LUT, 4 Mask Shapes, HSL Qualifier, 8-Band HSL Secondary, Film Grain & Halation.

struct NodeUniform {
    v0: vec4<f32>,  // exposure, contrast, saturation, temperature
    v1: vec4<f32>,  // tint, highlights, shadows, lut_intensity
    v2: vec4<f32>,  // lift.rgb, lift.master
    v3: vec4<f32>,  // gamma.rgb, gamma.master
    v4: vec4<f32>,  // gain.rgb, gain.master
    v5: vec4<f32>,  // curve c0, c1, c2, c3
    v6: vec4<f32>,  // curve c4, lut_preset_id, mix, vignette
    v7: vec4<f32>,  // mask_signed_feather, mask_x, mask_y, mask_radius_x
    v8: vec4<f32>,  // in_reg_a, in_reg_b, out_reg, enabled
    v9: vec4<f32>,  // mask_shape, mask_radius_y, mask_angle, is_selected
    v10: vec4<f32>, // qual_enabled, qual_hue_center, qual_hue_width, qual_sat_min
    v11: vec4<f32>, // qual_lum_min, qual_lum_max, qual_softness, qual_highlight
    v12: vec4<f32>, // hue_shift[0..3]
    v13: vec4<f32>, // hue_shift[4..7]
    v14: vec4<f32>, // hue_sat[0..3]
    v15: vec4<f32>, // hue_sat[4..7]
    v16: vec4<f32>, // hue_lum[0..3]
    v17: vec4<f32>, // hue_lum[4..7]
    v18: vec4<f32>, // film_grain, halation, clarity, sharpen
};

struct GradeSceneUniforms {
    global0: vec4<f32>, // split_pos, split_enabled, step_count, frame_seed
    global1: vec4<f32>, // out_reg_a, out_reg_b, lut_size, 0
    lut_domain_min: vec4<f32>,
    lut_domain_max: vec4<f32>,
    poly0: vec4<f32>,
    poly1: vec4<f32>,
    poly2: vec4<f32>,
    nodes: array<NodeUniform, 8>,
};

struct VertexOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@group(0) @binding(0) var frame_sampler: sampler;
@group(0) @binding(1) var frame_tex: texture_2d<f32>;
@group(0) @binding(2) var<uniform> scene: GradeSceneUniforms;
@group(0) @binding(3) var custom_lut_tex: texture_3d<f32>;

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

fn rgb_to_hsl(c: vec3<f32>) -> vec3<f32> {
    let max_c = max(c.r, max(c.g, c.b));
    let min_c = min(c.r, min(c.g, c.b));
    let l = (max_c + min_c) * 0.5;
    let d = max_c - min_c;
    if (d < 0.0001) {
        return vec3<f32>(0.0, 0.0, l);
    }
    let s = d / (1.0 - abs(2.0 * l - 1.0) + 0.0001);
    var h = 0.0;
    if (max_c == c.r) {
        h = ((c.g - c.b) / d) % 6.0;
    } else if (max_c == c.g) {
        h = (c.b - c.r) / d + 2.0;
    } else {
        h = (c.r - c.g) / d + 4.0;
    }
    return vec3<f32>(fract(h / 6.0), clamp(s, 0.0, 1.0), clamp(l, 0.0, 1.0));
}

fn hue_to_rgb(p: f32, q: f32, t_in: f32) -> f32 {
    var t = fract(t_in);
    if (t < 1.0 / 6.0) { return p + (q - p) * 6.0 * t; }
    if (t < 0.5) { return q; }
    if (t < 2.0 / 3.0) { return p + (q - p) * (2.0 / 3.0 - t) * 6.0; }
    return p;
}

fn hsl_to_rgb(hsl: vec3<f32>) -> vec3<f32> {
    let h = hsl.x;
    let s = hsl.y;
    let l = hsl.z;
    if (s < 0.0001) {
        return vec3<f32>(l);
    }
    let q = select(l + s - l * s, l * (1.0 + s), l < 0.5);
    let p = 2.0 * l - q;
    return clamp(vec3<f32>(
        hue_to_rgb(p, q, h + 1.0 / 3.0),
        hue_to_rgb(p, q, h),
        hue_to_rgb(p, q, h - 1.0 / 3.0)
    ), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn get_band_val(a: vec4<f32>, b: vec4<f32>, idx: i32) -> f32 {
    if (idx == 0) { return a.x; }
    if (idx == 1) { return a.y; }
    if (idx == 2) { return a.z; }
    if (idx == 3) { return a.w; }
    if (idx == 4) { return b.x; }
    if (idx == 5) { return b.y; }
    if (idx == 6) { return b.z; }
    return b.w;
}

fn apply_hsl_secondary(c: vec3<f32>, n: NodeUniform) -> vec3<f32> {
    let h_sum = dot(abs(n.v12), vec4<f32>(1.0)) + dot(abs(n.v13), vec4<f32>(1.0));
    let s_sum = dot(abs(n.v14 - vec4<f32>(1.0)), vec4<f32>(1.0)) + dot(abs(n.v15 - vec4<f32>(1.0)), vec4<f32>(1.0));
    let l_sum = dot(abs(n.v16), vec4<f32>(1.0)) + dot(abs(n.v17), vec4<f32>(1.0));
    if (h_sum + s_sum + l_sum < 0.002) {
        return c;
    }
    var hsl = rgb_to_hsl(c);
    let weight = smoothstep(0.0, 0.08, hsl.y);
    if (weight < 0.001) {
        return c;
    }
    let pos = hsl.x * 8.0;
    let i0 = i32(floor(pos)) % 8;
    let i1 = (i0 + 1) % 8;
    let t = smoothstep(0.0, 1.0, fract(pos));

    let d_hue = mix(get_band_val(n.v12, n.v13, i0), get_band_val(n.v12, n.v13, i1), t);
    let d_sat = mix(get_band_val(n.v14, n.v15, i0), get_band_val(n.v14, n.v15, i1), t);
    let d_lum = mix(get_band_val(n.v16, n.v17, i0), get_band_val(n.v16, n.v17, i1), t);

    hsl.x = fract(hsl.x + d_hue * weight);
    hsl.y = clamp(hsl.y * mix(1.0, d_sat, weight), 0.0, 1.0);
    hsl.z = clamp(hsl.z + d_lum * 0.45 * weight, 0.0, 1.0);
    return hsl_to_rgb(hsl);
}

fn hash12(p: vec2<f32>) -> f32 {
    var p3 = fract(vec3<f32>(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

fn apply_5point_curve(l: f32, n: NodeUniform) -> f32 {
    let x = clamp(l, 0.0, 1.0);
    let p0 = n.v5.x;
    let p1 = n.v5.y;
    let p2 = n.v5.z;
    let p3 = n.v5.w;
    let p4 = n.v6.x;

    if (x < 0.25) {
        return mix(p0, p1, x * 4.0);
    } else if (x < 0.5) {
        return mix(p1, p2, (x - 0.25) * 4.0);
    } else if (x < 0.75) {
        return mix(p2, p3, (x - 0.5) * 4.0);
    }
    return mix(p3, p4, (x - 0.75) * 4.0);
}

fn apply_film_lut(c: vec3<f32>, preset: i32) -> vec3<f32> {
    if (preset == 100) {
        let dom_span = max(scene.lut_domain_max.rgb - scene.lut_domain_min.rgb, vec3<f32>(0.001));
        let norm_c = clamp((c - scene.lut_domain_min.rgb) / dom_span, vec3<f32>(0.0), vec3<f32>(1.0));
        let sz = max(2.0, scene.global1.z);
        let lut_uv = (norm_c * (sz - 1.0) + 0.5) / sz;
        return textureSampleLevel(custom_lut_tex, frame_sampler, lut_uv, 0.0).rgb;
    }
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

fn dist_to_segment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let ab = b - a;
    let len2 = dot(ab, ab);
    if (len2 < 0.000001) {
        return distance(p, a);
    }
    let t = clamp(dot(p - a, ab) / len2, 0.0, 1.0);
    return distance(p, a + ab * t);
}

fn eval_polygon_mask(uv: vec2<f32>, feather: f32) -> f32 {
    var poly = array<vec2<f32>, 6>(
        scene.poly0.xy, scene.poly0.zw,
        scene.poly1.xy, scene.poly1.zw,
        scene.poly2.xy, scene.poly2.zw
    );
    var inside = false;
    var min_d = 10.0;
    for (var i = 0; i < 6; i = i + 1) {
        let j = (i + 5) % 6;
        let vi = poly[i];
        let vj = poly[j];
        let intersect = ((vi.y > uv.y) != (vj.y > uv.y)) &&
            (uv.x < (vj.x - vi.x) * (uv.y - vi.y) / ((vj.y - vi.y) + 0.00001) + vi.x);
        if (intersect) {
            inside = !inside;
        }
        min_d = min(min_d, dist_to_segment(uv, vi, vj));
    }
    let f = max(0.01, feather * 0.25);
    let edge_factor = smoothstep(0.0, f, min_d) * 0.5;
    return select(0.5 - edge_factor, 0.5 + edge_factor, inside);
}

fn eval_power_mask(uv: vec2<f32>, n: NodeUniform) -> f32 {
    let m_signed = n.v7.x;
    if (abs(m_signed) < 0.001) {
        return 1.0;
    }
    let feather = abs(m_signed);
    let shape = i32(round(n.v9.x));
    let ang = n.v9.z;
    let cos_a = cos(ang);
    let sin_a = sin(ang);

    var mask_val = 1.0;
    if (shape == 0) {
        let dx = (uv.x - n.v7.y) * 1.7777;
        let dy = uv.y - n.v7.z;
        let rx = dx * cos_a + dy * sin_a;
        let ry = -dx * sin_a + dy * cos_a;
        let ed = length(vec2<f32>(rx / max(0.02, n.v7.w), ry / max(0.02, n.v9.y)));
        let f = max(0.01, feather * 1.4);
        mask_val = 1.0 - smoothstep(1.0 - f * 0.5, 1.0 + f * 0.5, ed);
    } else if (shape == 1) {
        let dx = (uv.x - n.v7.y) * 1.7777;
        let dy = uv.y - n.v7.z;
        let rx = dx * cos_a + dy * sin_a;
        let ry = -dx * sin_a + dy * cos_a;
        let q = abs(vec2<f32>(rx, ry)) - vec2<f32>(max(0.02, n.v7.w), max(0.02, n.v9.y));
        let sd = length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0);
        let f = max(0.005, feather * 0.5);
        mask_val = 1.0 - smoothstep(-f, f, sd);
    } else if (shape == 2) {
        let proj = (uv.x - n.v7.y) * cos_a + (uv.y - n.v7.z) * sin_a;
        let f = max(0.02, feather);
        mask_val = smoothstep(-f, f, proj);
    } else {
        mask_val = eval_polygon_mask(uv, feather);
    }

    if (m_signed < 0.0) {
        mask_val = 1.0 - mask_val;
    }
    return clamp(mask_val, 0.0, 1.0);
}

fn eval_qualifier(src_srgb: vec3<f32>, n: NodeUniform) -> f32 {
    if (n.v10.x < 0.5) {
        return 1.0;
    }
    let hsl = rgb_to_hsl(src_srgb);
    let soft = max(0.005, n.v11.z);

    var hd = abs(hsl.x - n.v10.y);
    hd = min(hd, 1.0 - hd);
    let half_w = n.v10.z * 0.5;
    let h_mask = 1.0 - smoothstep(half_w, half_w + soft, hd);
    let s_mask = smoothstep(n.v10.w - soft, n.v10.w + soft, hsl.y);
    let l_mask = smoothstep(n.v11.x - soft, n.v11.x + soft, hsl.z) *
        (1.0 - smoothstep(n.v11.y - soft, n.v11.y + soft, hsl.z));

    return clamp(h_mask * s_mask * l_mask, 0.0, 1.0);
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

    // 8-band HSL Secondary Grading
    out_c = apply_hsl_secondary(out_c, n);

    let lut_id = i32(round(n.v6.y));
    if (lut_id > 0 && n.v1.w > 0.001) {
        out_c = mix(out_c, apply_film_lut(out_c, lut_id), n.v1.w);
    }

    // Real-time GPU Clarity & Contrast Adaptive Sharpening (CAS)
    let clar = n.v18.z;
    let sharp = n.v18.w;
    if (abs(clar) > 0.001 || sharp > 0.001) {
        let texel = vec2<f32>(1.0) / max(vec2<f32>(textureDimensions(frame_tex)), vec2<f32>(1.0));
        let l_center = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv, 0.0).rgb);

        if (sharp > 0.001) {
            let l_n = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(0.0, -texel.y), 0.0).rgb);
            let l_s = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(0.0, texel.y), 0.0).rgb);
            let l_w = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(-texel.x, 0.0), 0.0).rgb);
            let l_e = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(texel.x, 0.0), 0.0).rgb);
            let mn = min(l_center, min(min(l_n, l_s), min(l_w, l_e)));
            let mx = max(l_center, max(max(l_n, l_s), max(l_w, l_e)));
            let avg4 = 0.25 * (l_n + l_s + l_w + l_e);
            let noise_gate = smoothstep(0.015, 0.065, mx - mn);
            let anti_ring = clamp(min(mn, 1.0 - mx) * 2.0 + 0.08, 0.0, 1.0);
            let detail_delta = (l_center - avg4) * sharp * 2.2 * noise_gate * anti_ring;
            out_c = clamp(out_c + vec3<f32>(detail_delta), vec3<f32>(0.0), vec3<f32>(1.0));
        }

        if (abs(clar) > 0.001) {
            let wide = texel * 4.5;
            let b1 = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(wide.x, wide.y), 0.0).rgb);
            let b2 = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(-wide.x, wide.y), 0.0).rgb);
            let b3 = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(wide.x, -wide.y), 0.0).rgb);
            let b4 = luma_rec709(textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(-wide.x, -wide.y), 0.0).rgb);
            let l_blur = 0.25 * (b1 + b2 + b3 + b4);
            let mid_w = max(0.15, 1.0 - abs(l_center - 0.5) * 1.4);
            let clar_delta = (l_center - l_blur) * clar * 0.85 * mid_w;
            out_c = clamp(out_c + vec3<f32>(clar_delta), vec3<f32>(0.0), vec3<f32>(1.0));
        }
    }

    // Optical Halation (35mm crimson highlight bloom)
    let hal = n.v18.y;
    if (hal > 0.001) {
        let r_off = vec2<f32>(0.006, 0.010);
        let t1 = textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(r_off.x, 0.0), 0.0).rgb;
        let t2 = textureSampleLevel(frame_tex, frame_sampler, uv - vec2<f32>(r_off.x, 0.0), 0.0).rgb;
        let t3 = textureSampleLevel(frame_tex, frame_sampler, uv + vec2<f32>(0.0, r_off.y), 0.0).rgb;
        let t4 = textureSampleLevel(frame_tex, frame_sampler, uv - vec2<f32>(0.0, r_off.y), 0.0).rgb;
        let avg_l = luma_rec709((t1 + t2 + t3 + t4) * 0.25);
        let excess = max(0.0, avg_l - 0.70);
        out_c = clamp(out_c + vec3<f32>(1.0, 0.24, 0.07) * excess * hal * 1.4, vec3<f32>(0.0), vec3<f32>(1.0));
    }

    // Silver Halide Film Grain
    let gr = n.v18.x;
    if (gr > 0.001) {
        let seed_uv = uv * vec2<f32>(960.0, 540.0) + vec2<f32>(scene.global0.w * 13.7, scene.global0.w * 7.3);
        let noise = hash12(seed_uv) - 0.5;
        let mid_weight = 1.0 - abs(luma_rec709(out_c) - 0.5) * 1.4;
        out_c = clamp(out_c + vec3<f32>(noise * gr * 0.14 * max(0.2, mid_weight)), vec3<f32>(0.0), vec3<f32>(1.0));
    }

    let vig = n.v6.w;
    if (vig > 0.001) {
        let dist = distance(uv, vec2<f32>(0.5, 0.5)) * 1.4142;
        out_c *= 1.0 - smoothstep(0.45, 1.2, dist) * vig * 0.72;
    }

    let power_alpha = eval_power_mask(uv, n);
    let qual_alpha = eval_qualifier(src_srgb, n);
    let combined_matte = power_alpha * qual_alpha;

    if (n.v11.w > 0.5 && n.v9.w > 0.5) {
        let dimmed = vec3<f32>(luma_rec709(src_srgb) * 0.22);
        return clamp(mix(dimmed, out_c, combined_matte), vec3<f32>(0.0), vec3<f32>(1.0));
    }

    let final_alpha = clamp(n.v6.z * combined_matte, 0.0, 1.0);
    return clamp(mix(src_srgb, out_c, final_alpha), vec3<f32>(0.0), vec3<f32>(1.0));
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

    let tr_type = i32(round(scene.lut_domain_min.w));
    let tr_prog = clamp(scene.lut_domain_max.w, 0.0, 1.0);
    if (tr_type == 1 || tr_type == 2) {
        final_col *= smoothstep(0.0, 1.0, tr_prog);
    } else if (tr_type == 3) {
        final_col = mix(vec3<f32>(1.0), final_col, smoothstep(0.0, 1.0, tr_prog));
    }

    return vec4<f32>(final_col, src.a);
}
