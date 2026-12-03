# AETHER Studio — 架构路线 A 技术设计文档

> **设计哲学**：彻底摆脱传统达芬奇（DaVinci Resolve）多页面割裂（Media / Cut / Color / Fusion / Deliver）与密集小图标堆砌的操作负担，采用 **Canvas-First 空间悬浮玻璃 HUD（Spatial Floating Glass HUD）** 布局，配合 **冷白 + 银灰 + 正红** 单色调液态玻璃（Liquid Glass）质感与 120fps 弹簧物理动效。

---

## 1. 为什么放弃达芬奇式布局？

| 传统达芬奇痛点 | AETHER 空间悬浮 HUD 解法 |
| :--- | :--- |
| 必须频繁在 `Media / Cut / Color / Deliver` 间切换页面 | **单一统一画布（Unified Canvas）**：素材、调色、示波器、导出全部围绕中心视频画面展开，零跳转成本 |
| 底部巨型四色轮+子标签永远挤占 45% 以上屏幕高度 | **按需浮层命令胶囊（Command Capsule Dock）**：默认仅保留居中悬浮玻璃胶囊栏，视频画面占 75%–85%；点击胶囊弹出对应紧凑面板，其余自动收起 |
| 密集 16px 小图标难以盲操与点击 | **大热区圆角透明玻璃胶囊按钮**：明确文字+极简图标，带指针高光追踪与物理弹性反馈 |
| 默认强制面对复杂的节点连线图（Node Graph） | **可视化调色图层栈（Visual Look Stack）**：输入 → 曝光平衡 → 色调 → 曲线 → 胶片 LUT 一目了然，支持一键展开高级流式节点视图 |

---

## 2. 架构路线 A 总览（Tauri 2.0 + Rust `wgpu` + WebGPU + React/Motion）

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                       Frontend Presentation Layer                       │
│  React 19 + TypeScript + Motion (Spring Physics) + View Transitions     │
│  ┌──────────────────────┐  ┌──────────────────────────────────────────┐ │
│  │ Theme 3 Liquid Glass │  │ WebGPU / WebGL2 Real-Time Preview Canvas │ │
│  │ (Cool White / Silver │  │ • 32-bit Float Grading WGSL Shader       │ │
│  │  / True Red Accents) │  │ • Interactive Red A/B Split Wipe         │ │
│  └──────────┬───────────┘  │ • Live RGB Parade & Vectorscope          │ │
│             │              └────────────────────┬─────────────────────┘ │
└─────────────┼───────────────────────────────────┼───────────────────────┘
              │ Tauri 2.0 IPC (Typed Commands & Shared ArrayBuffer / Frame)
┌─────────────▼───────────────────────────────────▼───────────────────────┐
│                         Rust Core Engine (src-tauri)                    │
│  ┌────────────────────────────────────────────────────────────────────┐ │
│  │ wgpu GPU Compute Pipeline (grade_compute.wgsl)                     │ │
│  │ • ACEScct / Linear RGB 32-bit Float Processing                     │ │
│  │ • Exposure, Contrast, Temp/Tint, Lift/Gamma/Gain, 5-Point Spline   │ │
│  │ • 3D Film LUT Trilinear Interpolation + Halation / Film Grain      │ │
│  │ • Zero-CPU-Readback Scope Compute (Parade / Vectorscope)           │ │
│  └────────────────────────────────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────────────────────────────────┐ │
│  │ Media I/O & Hardware Codec (FFmpeg / NVDEC / VideoToolbox / D3D11) │ │
│  │ • Hardware Frame Decode -> Zero-copy Texture Upload -> 4K/8K Export│ │
│  └────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. 核心模块说明

1. **Rust GPU 调色核心 (`src-tauri/src/color_pipeline.rs` & `shaders/grade_compute.wgsl`)**
   - 使用 `wgpu` 创建无头（Headless）计算管线，用于高精度离线/后台渲染导出（支持 10-bit/16-bit/ProRes/HEVC 导出管道）。
   - Uniform Buffer (`GradeParams`) 采用 16 字节对齐（`bytemuck::Pod`），实现前端调色参数到 GPU 显存的零开销同步。
2. **前端 WebGPU 实时预览引擎 (`src/engine/webgpuPipeline.ts` & `src/engine/shaders/colorGrade.wgsl`)**
   - 浏览器/WebView 侧直接运行 WGSL 着色器处理视频帧（`<video>` / `VideoFrame` via WebCodecs 或图片帧），保证拖动色轮或滑块时 **120fps 零卡顿**。
   - 内置 WebGL2 自动降级路径，确保在任意环境均可正常运行。
3. **液态玻璃动效系统 (`src/styles/tokens.css`, `src/styles/glass.css`, `src/components/*`)**
   - **Theme 3 色板**：冷冰白 `#EEF2F6` / 拉丝银灰 `#D6DEE7` / 晶透玻璃 `rgba(255,255,255,0.62)` + 锐利正红 `#E6192E`。
   - **Motion `layoutId` 共享元素变形**：激活态玻璃胶囊在切换工具时以弹性物理曲线平滑滑动形变。
   - **指针高光追踪**：每个玻璃按钮与卡片边缘随光标移动计算径向光斑位置。
