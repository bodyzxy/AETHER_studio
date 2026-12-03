# AETHER Studio

> **English** | [中文说明](#中文说明)

**AETHER Studio** is a next-generation, canvas-first video color grading and editing workstation styled in a **Cool Ice White, Brushed Silver Gray, and True Red** frosted liquid-glass aesthetic. Built on **Tauri 2.0, Rust (`wgpu`), WebGPU / WebGL2, React 19, and Motion**, it replaces cluttered multi-page editing silos with an ergonomic spatial floating HUD, real-time GPU shader grading, a Dify-style infinite node graph, and frame-accurate per-segment timeline editing.

---

## Key Features

### 1. Spatial Liquid-Glass Interface (Non-DaVinci Ergonomics)
- **Canvas-First Viewport**: Keeps the cinema viewport front and center with **Fullscreen playback**, interactive **A/B Split Wipe**, and a collapsible left Media Rail.
- **Per-Clip Workspace Persistence**: Switching between imported videos or images automatically preserves each clip's color nodes, masks, timeline cuts, and undo history.
- **Hardware-Inspired Controls**: Custom machined silver precision sliders (double-click to reset), spring-animated floating capsule dock, and smoked-crystal optical scopes.

### 2. Real-Time GPU Color Pipeline (WebGPU + WebGL2 + Rust `wgpu`)
- **Primary & Color Balance**: Exposure (EV), Contrast, Highlights, Shadows, Temperature, Tint, Saturation, **Eyedropper Auto White Balance**, and a unified Lift / Gamma / Gain Color Puck.
- **Interactive Curves & HSL Secondary**: 5-point draggable SVG spline tone curve + **8-band HSL secondary grading** (Red, Orange, Yellow, Green, Cyan, Blue, Purple, Magenta) for Hue Shift, Saturation, and Luminance.
- **3D LUT Import & Export**:
  - Import external **`.cube`** and **`.3dl`** 3D LUT files rendered via hardware-accelerated 3D textures (`texture_3d` / `sampler3D` trilinear filtering).
  - Includes 5 built-in film presets and exports `17×17×17` or `33×33×33` `.cube` LUT files.
- **Film Texture**: Real-time GPU **Silver Halide Film Grain** and **35mm Optical Halation** highlight bloom.

### 3. Power Window Masks & HSL Qualifier
- **4 Interactive On-Canvas Mask Shapes**: **Ellipse**, **Rectangle**, **Linear Gradient**, and **6-Vertex Freeform Polygon**. Drag center, width, height, rotation stem, or polygon vertices directly on the video frame (bi-directionally synced with precision sliders), with Feather and Invert controls.
- **HSL Color Qualifier**: Isolate skin tones, skies, or specific colors with Hue/Saturation/Luminance range sliders, **Eyedropper Color Pick**, and **Matte Highlight Preview**.

### 4. Dify-Style Infinite Node Graph Workspace
- **Docked Split-Screen Workflow**: Sits directly below the video viewport so every node change updates the live frame in real time.
- **Unbounded Pan & Zoom**: Pan infinitely in all directions and zoom with the mouse wheel; both **Start (`Source Input`)** and **End (`Final Output`)** endpoints are freely movable.
- **Effortless Drag-to-Wire & `+` Quick Insert**: Drag from any output port directly onto a target node to connect (auto-finishes on release), click `+` behind any node to insert downstream nodes, and build **1-to-N branches** or **multi-branch parallel merges** evaluated by a register-based GPU DAG solver.

### 5. Multi-Track Frame-Accurate Timeline & Multi-Format Export
- **Multi-Track NLE Layout (Protected Viewport)**: Supports **Main Video Track (`V1`)**, expandable **Overlay Video Tracks (`V2, V3...`)**, and **Audio Tracks (`A1, A2...`)** with per-track **Visibility (Eye)** and **Mute (Speaker)** toggles; the track body scrolls cleanly inside a fixed max-height container so adding tracks never squishes or distorts the center video monitor.
- **Trim, Speed, Fades, Keyframes & Transitions**: Auto-fits clip width with mouse-wheel frame-level zoom, `-1F` / `+1F` stepping, filmstrip thumbnails, **Edge-Drag Trim Handles**, **`0.25x – 4x` Speed**, **Audio Volume & Fade In / Fade Out envelopes**, **Keyframe Interpolation (`◆`)** for Exposure/Contrast/Saturation/Mask geometry, **Cut/Split**, **Per-Segment Grading**, **Cross Dissolve / Dip Black / Dip White Transitions**, **Detach Audio**, and global **Undo / Redo (`Ctrl+Z` / `Ctrl+Shift+Z`)**.
- **Optical Scopes**: Switchable **RGB Parade**, **Luma Waveform**, **RGB Histogram**, and **Vectorscope**.
- **Export Studio**: Native OS save dialog for **PNG / JPG / WebP** stills, **MP4 (H.264)** and **WebM (VP9 / VP8)** high-bitrate video (`15 / 35 / 50 Mbps`), **`.cube` 3D LUTs**, plus **MOV (ProRes 422 HQ), MKV (HEVC 10-bit), AVI, and GIF** when `ffmpeg` is available on `PATH`.

---

## Installation & Usage

### Option A: Install Prebuilt Windows Installer (`.exe`)
1. Go to the repository's **Releases** page (or **Actions** -> latest `Build Windows Installer (.exe)` workflow -> **Artifacts**).
2. Download `AETHER Studio_0.1.0_x64-setup.exe` and run the installer.
3. *(Optional)* To unlock **MOV (ProRes 422 HQ)**, **MKV (HEVC)**, **AVI**, and **GIF** export transcoding, install [FFmpeg](https://ffmpeg.org/) and ensure `ffmpeg` is in your system `PATH` (e.g., `winget install Gyan.FFmpeg`).

### Option B: Cloud Build via GitHub Actions
This repository includes [`.github/workflows/build.yml`](.github/workflows/build.yml).
- Push to `main`/`master` or run the workflow manually in the **Actions** tab to generate the `.exe` installer artifact automatically on `windows-latest`.
- Push a version tag (e.g., `git tag v0.1.0 && git push origin v0.1.0`) to automatically create a GitHub Release with the `.exe` installer attached.

### Option C: Build from Source (Local Development)

#### Prerequisites (Windows)
- **Node.js** 20+ / 22 LTS (`winget install OpenJS.NodeJS.LTS`)
- **Rust** stable toolchain (`winget install Rustlang.Rustup`)
- **Microsoft C++ Build Tools** (Desktop development with C++) & **WebView2** (preinstalled on Windows 10/11)

#### Commands
```bash
# 1. Install frontend dependencies
npm install

# 2. Run desktop app in development mode
npm run tauri dev

# 3. Build Windows NSIS installer (.exe)
npm run tauri build -- --bundles nsis
```
The built installer will be located at `src-tauri/target/release/bundle/nsis/`.

---

## Tech Stack
- **Desktop Shell & GPU Core**: Tauri 2.0, Rust, `wgpu` 24 (WGSL Compute Shaders), `rfd`
- **Real-Time Viewport Engine**: WebGPU (WGSL) with automatic WebGL2 (GLSL ES 3.00) fallback
- **Frontend UI & Animation**: React 19, TypeScript 5.7, Vite 6, Motion (`motion/react`), Lucide Icons

---
---

<a id="中文说明"></a>

# AETHER Studio（中文说明）

> [English](#aether-studio) | **中文说明**

**AETHER Studio** 是一款采用 **冷白 + 银灰 + 正红** 单色调液态玻璃风格的新一代视频调色与剪辑工作站。基于 **Tauri 2.0 + Rust (`wgpu`) + WebGPU / WebGL2 + React 19 + Motion** 构建，彻底摆脱传统软件多页面割裂与繁琐布局，提供以画布为中心的空间悬浮 HUD、实时 GPU 着色器调色、Dify 风格无限节点工作台以及支持分段独立调色的帧级剪辑轨道。

---

## 核心功能

### 1. 空间液态玻璃界面（告别传统繁琐布局）
- **画布优先监看**：主监视器支持 **全屏观看**、画面内拖拽 **A/B 对比分割线**，左侧素材库支持一键收起/展开。
- **多素材状态持久化**：在素材库多个视频/图片间切换时，自动保存并还原每个素材的调色节点、蒙版、剪辑分段与撤销历史，互不覆盖。
- **机械阻尼硬件控件**：定制磨砂铝制精密推杆（双击复位）、弹簧物理底部胶囊栏、熏黑水晶示波器。

### 2. 实时 GPU 色彩管线（WebGPU + WebGL2 + Rust `wgpu`）
- **一级平衡与色彩调节**：曝光、反差、高光、阴影、色温、色调、饱和度、**吸管一键校准白平衡**，以及 Lift / Gamma / Gain 统一银灰色彩推杆盘。
- **交互曲线与 HSL 二级调色**：5 点可拖拽 SVG 样条曲线 + **8 色区 HSL 二级分色**（红、橙、黄、绿、青、蓝、紫、洋红的色相偏移 / 饱和度 / 明度独立调节）。
- **外部 3D LUT 导入与导出**：
  - 支持导入本地 **`.cube`** 与 **`.3dl`** 3D LUT 文件，通过 GPU 硬件 3D 纹理（三线性插值）实时生效；
  - 内置 5 套胶片预设，并支持导出 `17×17×17` / `33×33×33` 标准 `.cube` 文件。
- **胶片质感**：内置 GPU **银盐胶片颗粒（Film Grain）** 与 **35mm 高光红晕（Halation）**。

### 3. 全套蒙版系统与 HSL 色彩抠像
- **4 种画布直调形状蒙版**：**椭圆**、**矩形**、**线性渐变**、**自由 6 顶点多边形**。直接在视频画面上拖动中心、拉伸宽/高、旋转角度或拖拽多边形顶点（数值与底部推杆双向实时同步），支持羽化与反转。
- **HSL 色彩抠像（Qualifier）**：支持**吸管取色**锁定肤色/天空/特定色彩，调节色相容差、饱和度与亮度范围，并支持**高光预览遮罩**。

### 4. Dify 风格无限节点工作台
- **非遮挡分屏式布局**：位于视频画布下方，调节任何节点或连线时上方画面实时反馈。
- **无限画布与可移动起止点**：支持任意方向无限平移与滚轮缩放，**`原片输入`** 与 **`成片输出`** 端点节点均可自由拖动。
- **拖拽拉线与 `+` 快捷插点**：按住任意输出端口 `●` 直接拉线至目标节点松手即连并自动结束连线；点击节点后方小 `+` 号弹出菜单即可在下游插入新节点；支持一对多分支、多路并行合流，以及严格的「原片 → 输出」DAG 图求值。

### 5. 多轨道帧级剪辑轨道与多格式导出
- **多轨道协同与画布高度保护**：支持 **主视频轨 (`V1`)**、可新建多个 **副视频轨 (`V2, V3...`)** 与 **独立音频轨 (`A1, A2...`)**，每条轨道均支持独立的 **显示/隐藏（眼睛）** 与 **静音（喇叭）** 开关；轨道区固定最大高度并支持内部滚动，叠加再多轨道也不会挤压或变形中间的视频监看区。
- **边缘修剪、倍速、淡入淡出、关键帧与转场**：自动铺满宽度 + 滚轮单帧缩放、`-1帧 / +1帧` 步进、胶片帧缩略图、**拖拽片段左右边缘裁剪起止点**、**`0.25x – 4x` 倍速**、**音量推杆与淡入淡出包络线**、**关键帧动画插值（`◆` 曝光/反差/饱和度/蒙版位置）**、**叠化/闪黑/闪白转场**、**分段独立调色**、**声音分离**以及全局 **撤销 / 重做（`Ctrl+Z` / `Ctrl+Shift+Z`）**。
- **全模式示波器**：支持切换 **RGB Parade**、**亮度波形图（Waveform）**、**RGB 直方图（Histogram）** 与 **矢量示波器（Vectorscope）**。
- **高画质多格式导出工作台**：调用 Windows 原生「另存为」对话框，支持导出 **PNG / JPG / WebP** 静帧、**MP4 (H.264) / WebM (VP9 / VP8)** 高码率视频（`15 / 35 / 50 Mbps`）、**`.cube` 3D LUT**；若本机已安装 `ffmpeg`，还可自动转码导出 **MOV (ProRes 422 HQ)、MKV (HEVC 10-bit)、AVI 与 GIF 动图**。

---

## 安装与构建方式

### 方式一：直接下载 Windows 安装包（推荐）
1. 前往仓库的 **Releases** 页面（或 **Actions** 页面最新一次 `Build Windows Installer (.exe)` 构建结果底部的 **Artifacts**）。
2. 下载 `AETHER Studio_0.1.0_x64-setup.exe` 并双击安装即可使用。
3. *（可选）* 如需解锁 **MOV (ProRes 422 HQ)**、**MKV (HEVC)**、**AVI** 与 **GIF** 导出转码，请安装 [FFmpeg](https://ffmpeg.org/) 并确保 `ffmpeg` 已加入系统环境变量 `PATH`（例如执行 `winget install Gyan.FFmpeg`）。

### 方式二：通过 GitHub Actions 云端自动打包
仓库已内置 [`.github/workflows/build.yml`](.github/workflows/build.yml)：
- 推送代码到 `main`/`master` 分支或在 **Actions** 页面手动点击 `Run workflow`，即可在云端 `windows-latest` 自动编译生成 `.exe` 安装包；
- 推送版本标签（如 `git tag v0.1.0 && git push origin v0.1.0`）会自动创建 GitHub Release 并附带 `.exe` 安装包下载。

### 方式三：本地从源码编译运行

#### 环境依赖（Windows）
- **Node.js** 20+ / 22 LTS（`winget install OpenJS.NodeJS.LTS`）
- **Rust** stable 工具链（`winget install Rustlang.Rustup`）
- **Visual Studio C++ Build Tools**（使用 C++ 的桌面开发）与 **WebView2**（Windows 10/11 系统自带）

#### 编译命令
```bash
# 1. 安装前端依赖
npm install

# 2. 启动桌面端开发调试模式
npm run tauri dev

# 3. 打包生成 Windows NSIS 安装包 (.exe)
npm run tauri build -- --bundles nsis
```
编译生成的安装包位于 `src-tauri/target/release/bundle/nsis/` 目录。

---

## 技术栈
- **桌面端内核与 GPU 计算**：Tauri 2.0、Rust、`wgpu` 24（WGSL Compute Shaders）、`rfd`
- **实时监看渲染引擎**：WebGPU（WGSL）+ WebGL2（GLSL ES 3.00）自动兼容降级
- **前端界面与交互动效**：React 19、TypeScript 5.7、Vite 6、Motion（`motion/react`）、Lucide Icons
